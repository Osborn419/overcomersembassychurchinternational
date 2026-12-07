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
  private readonly listeners: Array<(chunk: string) => void> = [];

  setRawMode(mode: boolean) {
    this.rawMode = mode;
    return this;
  }

  setEncoding(encoding: BufferEncoding) {
    this.encoding = encoding;
    return this;
  }

  resume() {
    this.resumed = true;
    return this;
  }

  pause() {
    this.paused = true;
    return this;
  }

  on(event: "data", listener: (chunk: string) => void) {
    if (event === "data") this.listeners.push(listener);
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

function harness(onInterrupt?: () => void) {
  const input = new FakeTerminal();
  let written = "";
  const output = {
    write(chunk: string) {
      written += chunk;
      return true;
    },
  };
  const reader = createLineReader({ input, output, onInterrupt });
  return { input, reader, written: () => written };
}

/** Let queued promise callbacks run, so "still pending" can be asserted. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/* ------------------------------------------------------- the Windows failure */

test("Windows Enter (CR) completes the hidden password prompt", { timeout: 5_000 }, async () => {
  const { input, reader, written } = harness();

  const pending = reader.readLine("Choose a password (not echoed): ", true);
  assert.equal(input.rawMode, true, "hidden input must put the terminal in raw mode");

  input.type("CorrectHorse\r");

  assert.equal(await pending, "CorrectHorse");
  // The label, and one newline written when the hidden line finished - no echo.
  assert.equal(written(), "Choose a password (not echoed): \n");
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

test("Unix LF still completes a line", { timeout: 5_000 }, async () => {
  const { input, reader } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("Pastor Name\n");
  assert.equal(await pending, "Pastor Name");
});

/* ------------------------------------------------- behaviour that must survive */

test("a visible answer is echoed and backspace is applied", { timeout: 5_000 }, async () => {
  const { input, reader, written } = harness();

  const pending = reader.readLine("Full name: ");
  input.type("abc\x7f\r");

  assert.equal(await pending, "ab");
  assert.equal(written(), "Full name: abc\b \b");
});

test("Ctrl-C interrupts without answering the prompt", { timeout: 5_000 }, async () => {
  let interrupted = 0;
  const { input, reader, written } = harness(() => {
    interrupted += 1;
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
  assert.doesNotMatch(source, /setRawMode/, "raw mode must be handled in one place only");
  assert.doesNotMatch(source, /ch === "\\n"/, "Enter handling must live in line-reader.ts");
});
