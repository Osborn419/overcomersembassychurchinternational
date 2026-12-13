/**
 * Enter handling in the interactive prompt used by `scripts/create-owner.ts`.
 *
 * THE BUG
 * -------
 * The hidden password prompt needs raw mode, because that is the only way to
 * stop the terminal echoing each character as it is typed. In raw mode Enter
 * does not arrive as `\n`:
 *
 *   • Windows console: `\r` (CR);
 *   • Unix terminal:    `\n` (LF);
 *   • piped Windows text: `\r\n`.
 *
 * The first reader completed a line only on `\n` and discarded `\r`, so on
 * Windows the password prompt never completed - the operator typed the
 * password, pressed Enter, and the prompt sat there.
 *
 * Naively accepting both characters has its own failure mode, which these tests
 * also pin down: a CRLF pair would complete two lines, queueing a blank line
 * that the NEXT prompt consumes - an empty email address, or an empty password
 * where the typed one was expected.
 *
 * The reader is driven here exactly as a terminal drives it: through `data`
 * events on stdin, with the chunks a real terminal or pipe produces. No
 * terminal, no database, and no owner account are involved.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLineReader, type LineReaderInput } from "../../scripts/line-reader";

/** A stand-in for `process.stdin` that records what was asked of it. */
class FakeTerminal implements LineReaderInput {
  isTTY = true;
  rawMode: boolean | null = null;
  encoding: BufferEncoding | null = null;
  resumed = false;
  paused = false;
  /** Ordered log, so "the mode was set before anything read" can be asserted. */
  readonly events: string[] = [];
  private readonly listeners: Array<(chunk: string) => void> = [];

  setRawMode(mode: boolean) {
    this.rawMode = mode;
    this.events.push(mode ? "setRawMode(true)" : "setRawMode(false)");
    return this;
  }

  setEncoding(encoding: BufferEncoding) {
    this.encoding = encoding;
    return this;
  }

  resume() {
    this.resumed = true;
    this.events.push("resume");
    return this;
  }

  pause() {
    this.paused = true;
    this.events.push("pause");
    return this;
  }

  on(event: "data", listener: (chunk: string) => void) {
    if (event === "data") {
      this.listeners.push(listener);
      this.events.push("on(data)");
    }
    return this;
  }

  listenerCount(event: string) {
    return event === "data" ? this.listeners.length : 0;
  }

  /** Deliver a chunk the way a terminal or a pipe would. */
  type(chunk: string) {
    for (const listener of [...this.listeners]) listener(chunk);
  }
}

/** An emitter standing in for `process`, so exit restoration can be tested. */
function fakeProcessEvents() {
  const listeners: Array<() => void> = [];
  return {
    once(event: string, listener: () => void) {
      if (event === "exit") listeners.push(listener);
      return this;
    },
    registered: () => listeners.length,
    fire: () => listeners.forEach((listener) => listener()),
  };
}

function harness(
  options: { onInterrupt?: () => void; processEvents?: { once: (e: string, l: () => void) => unknown } } = {},
) {
  const input = new FakeTerminal();
  let written = "";
  const output = {
    write(chunk: string) {
      written += chunk;
      return true;
    },
  };
  const reader = createLineReader({ input, output, ...options });
  return { input, reader, written: () => written };
}

/** Let queued promise callbacks run, so "still pending" can be asserted. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/* ------------------------------------------------------- the Windows failure */

test("Windows Enter (CR) completes the hidden password prompt", { timeout: 5_000 }, async () => {
  const { input, reader, written } = harness();

  const pending = reader.readLine("Choose a password (not echoed): ", true);
  assert.equal(input.rawMode, true, "the terminal must be in raw mode for the hidden prompt");

  input.type("CorrectHorse\r");

  assert.equal(await pending, "CorrectHorse");
  // The label, and one newline written when the hidden line finished - no echo.
  assert.equal(written(), "Choose a password (not echoed): \n");
});

test("raw mode is entered once, before the first prompt reads anything", { timeout: 5_000 }, async () => {
  /*
   * The second Windows failure: raw mode used to be enabled inside the third
   * prompt, while two line-mode reads had already run on the same live stream.
   * On Windows that leaves an orphaned ReadConsoleW() holding the console, and
   * nothing typed at the prompt is ever delivered. The fix is an ordering: set
   * the mode when nothing is reading, then start the stream - once.
   */
  const { input, reader } = harness();

  const first = reader.readLine("Full name: ");
  const events = [...input.events];
  assert.deepEqual(
    events,
    ["setRawMode(true)", "on(data)", "resume"],
    "the terminal mode must be set before the stream is read, not during a prompt",
  );

  input.type("Pastor Name\r");
  assert.equal(await first, "Pastor Name");

  const second = reader.readLine("Email: ");
  input.type("pastor@example.org\r");
  assert.equal(await second, "pastor@example.org");

  const third = reader.readLine("Password: ", true);
  input.type("CorrectHorse\r");
  assert.equal(await third, "CorrectHorse");

  const modeChanges = input.events.filter((event) => event.startsWith("setRawMode"));
  assert.deepEqual(
    modeChanges,
    ["setRawMode(true)"],
    "the mode must not be toggled between prompts",
  );

  reader.cleanup();
  assert.deepEqual(input.events.filter((event) => event.startsWith("setRawMode")).at(-1), "setRawMode(false)");
});

test("the hidden password is never echoed", { timeout: 5_000 }, async () => {
  const { input, reader, written } = harness();

  const pending = reader.readLine("pw: ", true);
  for (const character of "hunter2") input.type(character);
  assert.equal(written(), "pw: ", "typed characters must not be echoed");

  input.type("\r");
  assert.equal(await pending, "hunter2");
  assert.equal(written(), "pw: \n");
});

test("a CRLF pair completes one line, not two", { timeout: 5_000 }, async () => {
  /*
   * The failure that "just accept \\r as well" invites: the LF half would
   * complete a second, empty line, and the next prompt would read that blank
   * string instead of what the operator types.
   */
  const { input, reader } = harness();

  const first = reader.readLine("Full name: ");
  input.type("Pastor Name\r\n");
  assert.equal(await first, "Pastor Name");

  let resolved = false;
  const second = reader.readLine("Email: ").then((value) => {
    resolved = true;
    return value;
  });

  await settle();
  assert.equal(resolved, false, "the LF after a CR must not queue a blank line");

  input.type("pastor@example.org\n");
  assert.equal(await second, "pastor@example.org");
});

test("a CRLF split across two chunks is still one line", { timeout: 5_000 }, async () => {
  const { input, reader } = harness();

  const first = reader.readLine("Full name: ");
  input.type("Pastor Name\r");
  assert.equal(await first, "Pastor Name");

  let resolved = false;
  const second = reader.readLine("Email: ").then((value) => {
    resolved = true;
    return value;
  });

  input.type("\n"); // the LF arrives in a later read
  await settle();
  assert.equal(resolved, false, "a late LF must be treated as the CR's pair");
});

test("piped CRLF input fills consecutive prompts without a blank line", { timeout: 5_000 }, async () => {
  /*
   * A pipe delivers every line in one chunk. The reader queues the completed
   * lines; a stray blank line from each CRLF would shift every answer by one.
   */
  const { input, reader } = harness();

  const name = reader.readLine("Full name: ");
  input.type("Pastor Name\r\npastor@example.org\r\nCorrectHorse\r\n");

  assert.equal(await name, "Pastor Name");
  assert.equal(await reader.readLine("Email: "), "pastor@example.org");
  assert.equal(await reader.readLine("Password: ", true), "CorrectHorse");

  let extra = false;
  void reader.readLine("Confirm: ").then(() => {
    extra = true;
  });
  await settle();
  assert.equal(extra, false, "three CRLF lines must queue exactly three answers");
});

test("piped input never asks the terminal for raw mode", { timeout: 5_000 }, async () => {
  /*
   * A pipe is not a TTY: there is no echo to suppress and no mode to set. The
   * lines must still be read, which is how `npm run owner:create` is driven in
   * test harnesses and CI.
   */
  const input = new FakeTerminal();
  input.isTTY = false;
  let written = "";
  const reader = createLineReader({ input, output: { write: (c: string) => ((written += c), true) } });

  const first = reader.readLine("Full name: ");
  input.type("Pastor Name\r\npastor@example.org\r\n");
  assert.equal(await first, "Pastor Name");
  assert.equal(await reader.readLine("Email: "), "pastor@example.org");

  assert.deepEqual(input.events, ["on(data)", "resume"], "no mode change for a pipe");
  assert.equal(input.rawMode, null);
});

test("Unix LF still completes a line", { timeout: 5_000 }, async () => {
  const { input, reader } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("Pastor Name\n");
  assert.equal(await pending, "Pastor Name");
});

/* ------------------------------------------------- raw-mode line editing */

test("arrow keys and other escape sequences never reach the answer", { timeout: 5_000 }, async () => {
  /*
   * In raw mode the terminal does no editing for us. An arrow key arrives as
   * ESC [ D and used to be stored and echoed as three ordinary characters, so
   * an operator who pressed Left while editing their email address got
   * `[D` inside it. Pressing it while typing a password appended invisible
   * bytes and produced a password nobody could see or reproduce.
   */
  const { input, reader, written } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("Pastor Na");
  input.type("\u001b[D"); // Left
  input.type("\u001b[1;5C"); // Ctrl+Right
  input.type("me\r");

  assert.equal(await pending, "Pastor Name");
  assert.doesNotMatch(written(), /\u001b|\[/, "no escape bytes may be echoed");
});

test("a bracketed paste arrives without its delimiters", { timeout: 5_000 }, async () => {
  const { input, reader } = harness();

  const pending = reader.readLine("Church email address: ");
  input.type("\u001b[200~pastor@example.org\u001b[201~\r");

  assert.equal(await pending, "pastor@example.org");
});

test("control characters are never stored in an answer", { timeout: 5_000 }, async () => {
  /*
   * Ctrl+D, Ctrl+A and Tab have no meaning in a name or a password. Silently
   * storing one makes the password wrong in a way nobody can see.
   */
  const { input, reader, written } = harness();

  const pending = reader.readLine("Password: ", true);
  input.type("Secret12");
  input.type("\u0004"); // Ctrl+D
  input.type("\u0001"); // Ctrl+A
  input.type("\t"); // Tab
  input.type("34\r");

  assert.equal(await pending, "Secret1234");
  assert.equal(written(), "Password: \n");
});

test("backspace works from both DEL and Ctrl+H", { timeout: 5_000 }, async () => {
  const { input, reader, written } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("abc\u007f"); // DEL, what a Windows console sends
  input.type("d\u0008"); // Ctrl+H, the other spelling
  input.type("e\r");

  assert.equal(await pending, "abe");
  assert.equal(written(), "Full name: abc\b \bd\b \be");
});

test("backspace at the start of a line erases nothing", { timeout: 5_000 }, async () => {
  const { input, reader, written } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("\u007f\u007f\u0008"); // nothing typed yet
  input.type("abc\r");

  assert.equal(await pending, "abc");
  assert.equal(written(), "Full name: abc", "the prompt text must never be erased");
});

test("editing a password writes nothing at all", { timeout: 5_000 }, async () => {
  const { input, reader, written } = harness();

  const pending = reader.readLine("Password: ", true);
  input.type("abc");
  input.type("\u007f\u007f"); // backspace must not reveal the length
  input.type("x\u001b[D"); // nor may an arrow
  input.type("y\r");

  assert.equal(await pending, "axy");
  assert.equal(written(), "Password: \n", "not one keystroke may be shown");
});

test("characters outside ASCII survive intact and are echoed", { timeout: 5_000 }, async () => {
  /*
   * A church in Accra has names with accents in them. The stream is decoded as
   * UTF-8, and echo must not mangle a multi-byte character.
   */
  const { input, reader, written } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("Nana Adjoa Béa\r");

  assert.equal(await pending, "Nana Adjoa Béa");
  assert.equal(written(), "Full name: Nana Adjoa Béa");

  const hidden = reader.readLine("Password: ", true);
  input.type("Pässwörd123\r");
  assert.equal(await hidden, "Pässwörd123");
  assert.doesNotMatch(written(), /Pässwörd123/, "still hidden, whatever the alphabet");
});

test("a malformed escape sequence cannot swallow the rest of the line", { timeout: 5_000 }, async () => {
  const { input, reader } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("\u001b[" + "1".repeat(40) + "abc\r");

  const value = await pending;
  assert.ok(value.endsWith("abc"), `input must not be swallowed forever, got ${JSON.stringify(value)}`);
});

/* ------------------------------------------------- behaviour that must survive */

test("a visible answer is echoed and backspace is applied", { timeout: 5_000 }, async () => {
  const { input, reader, written } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("abc\x7f\r");

  assert.equal(await pending, "ab");
  assert.equal(written(), "Full name: abc\b \b");
});

test("Ctrl-C restores the terminal, then interrupts, without answering", { timeout: 5_000 }, async () => {
  let interrupted = 0;
  let rawModeInsideHandler: boolean | null | undefined;
  const { input, reader, written } = harness({
    onInterrupt: () => {
      interrupted += 1;
      rawModeInsideHandler = input.rawMode;
    },
  });

  let answered = false;
  void reader.readLine("Password: ", true).then(() => {
    answered = true;
  });

  input.type("\u0003");
  await settle();

  assert.equal(interrupted, 1, "the interrupt handler must run");
  assert.equal(answered, false, "an interrupted prompt must not resolve");
  assert.equal(written().endsWith("\n"), true);
  assert.equal(
    rawModeInsideHandler,
    false,
    "the console must be restored before the handler runs, so a handler that only reports cannot leave it raw",
  );
});

test("the terminal is restored when the process exits by another path", { timeout: 5_000 }, async () => {
  /*
   * Ctrl-C is not the only way out: normal completion, an explicit
   * `process.exit()` elsewhere and an uncaught exception all bypass `cleanup()`
   * and all run 'exit' listeners. This is the widest guarantee Node offers - a
   * forced kill or a closed console window runs no JavaScript and is not, and
   * cannot be, covered here.
   */
  const processEvents = fakeProcessEvents();
  const { input, reader } = harness({ processEvents });

  void reader.readLine("Full name: ");
  assert.equal(input.rawMode, true);
  assert.equal(processEvents.registered(), 1, "exactly one exit hook");

  processEvents.fire(); // what Node does on any exit path
  assert.equal(input.rawMode, false, "the hook must restore the terminal");
  assert.equal(input.paused, true);
});

test("no exit hook is registered when input is not a terminal", { timeout: 5_000 }, async () => {
  const processEvents = fakeProcessEvents();
  const input = new FakeTerminal();
  input.isTTY = false;
  const reader = createLineReader({ input, output: { write: () => true }, processEvents });

  void reader.readLine("Full name: ");
  assert.equal(processEvents.registered(), 0, "a pipe has no mode to restore");
});

test("cleanup restores the terminal and is safe to repeat", () => {
  const { input, reader } = harness();

  void reader.readLine("Password: ", true);
  assert.equal(input.rawMode, true);

  reader.cleanup();
  assert.equal(input.rawMode, false, "cleanup must leave raw mode");
  assert.equal(input.paused, true);

  reader.cleanup();
  assert.equal(input.rawMode, false);
});

/* --------------------------------------------------- no second implementation */

test("create-owner.ts uses this reader rather than its own Enter handling", () => {
  /*
   * The bug lived in a private copy of this logic inside create-owner.ts. If a
   * copy reappears, the Windows behaviour above stops covering the real prompt.
   */
  const source = readFileSync("scripts/create-owner.ts", "utf8");

  assert.match(source, /from "\.\/line-reader"/, "create-owner.ts must import the reader");
  assert.match(source, /from "\.\/owner-prompt"/, "create-owner.ts must use the tested prompt flow");
  assert.doesNotMatch(source, /setRawMode/, "raw mode must be handled in one place only");
  assert.doesNotMatch(source, /ch === "\\n"/, "Enter handling must live in line-reader.ts");
});
