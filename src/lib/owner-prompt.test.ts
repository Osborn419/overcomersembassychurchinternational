/**
 * The actual owner password prompt flow, driven end to end without a terminal
 * and without a database.
 *
 * WHY THIS EXISTS
 * ---------------
 * The isolated reader test passed while the real run still hung at
 * "Choose a password (not echoed):". The difference was not the Enter handling
 * but everything around it: three prompts on one live stream, the terminal mode
 * set halfway through, and the hidden/visible echo differing per prompt.
 *
 * So these tests run the REAL `promptForOwner` against the REAL
 * `createLineReader`, with a console double that feeds the chunks a Windows
 * console produces (`\r\n` while the terminal is line-buffered, a bare `\r` in
 * raw mode), and assert on prompts, echo, ordering, refusals and answers.
 *
 * `scripts/owner-prompt.ts` imports no database module, so no connection can be
 * opened by running this file - and no owner can be created.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLineReader, type LineReaderInput } from "../../scripts/line-reader";
import {
  OwnerPromptRefusal,
  promptForOwner,
  type PromptOptions,
  type ReadLine,
} from "../../scripts/owner-prompt";
import { DEMO_PASSWORD_REFUSAL } from "./security/demo-password";

/** A console double that records the order of terminal operations. */
class FakeConsole implements LineReaderInput {
  isTTY = true;
  rawMode: boolean | null = null;
  readonly events: string[] = [];
  private readonly listeners: Array<(chunk: string) => void> = [];

  setRawMode(mode: boolean) {
    this.rawMode = mode;
    this.events.push(mode ? "setRawMode(true)" : "setRawMode(false)");
    return this;
  }

  setEncoding() {
    return this;
  }

  resume() {
    this.events.push("resume");
    return this;
  }

  pause() {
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

  /** Deliver a chunk exactly as the console would. */
  type(chunk: string) {
    for (const listener of [...this.listeners]) listener(chunk);
  }
}

function startFlow(
  options?: PromptOptions,
  readerOptions: { onInterrupt?: () => void } = {},
) {
  const input = new FakeConsole();
  let text = "";
  const output = {
    write(chunk: string) {
      text += chunk;
      return true;
    },
  };
  const reader = createLineReader({ input, output, ...readerOptions });
  const readLine: ReadLine = reader.readLine;
  const answers = promptForOwner(readLine, options);

  /** Wait until a prompt has been written, so answers arrive in order. */
  async function waitFor(fragment: string): Promise<void> {
    for (let attempt = 0; attempt < 500; attempt += 1) {
      if (text.includes(fragment)) return;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    assert.fail(`prompt never appeared: ${fragment}\n--- output so far ---\n${text}`);
  }

  return { input, reader, answers, waitFor, written: () => text };
}

/* ------------------------------------------------------------- happy path */

test("the four prompts run in order and accept Windows Enter at each", { timeout: 5_000 }, async () => {
  const { input, answers, waitFor, written } = startFlow();

  await waitFor("Head Pastor's full name: ");
  input.type("Pastor Name\r\n"); // line-buffered console: CRLF

  await waitFor("Church email address: ");
  input.type("Pastor@Example.org\r\n");

  await waitFor("Choose a password (not echoed): ");
  input.type("Corr3ctHorse\r"); // raw mode: Enter is a bare CR

  await waitFor("Type CREATE: ");
  input.type("CREATE\r\n");

  assert.deepEqual(await answers, {
    fullName: "Pastor Name",
    email: "pastor@example.org", // normalised
    password: "Corr3ctHorse",
  });

  assert.match(
    written(),
    /Create the protected owner for pastor@example\.org\?/,
    "the confirmation must name the address that will be created",
  );
});

test("the password never appears on screen, the other answers do", { timeout: 5_000 }, async () => {
  const { input, answers, waitFor, written } = startFlow();

  await waitFor("Head Pastor's full name: ");
  input.type("Pastor Name\r\n");
  assert.match(written(), /Pastor Name/, "a visible answer is echoed by the reader");

  await waitFor("Church email address: ");
  input.type("pastor@example.org\r\n");

  await waitFor("Choose a password (not echoed): ");
  input.type("Corr3ctHorse\r");
  await waitFor("Type CREATE: ");

  assert.doesNotMatch(written(), /Corr3ctHorse/, "the password must never reach the screen");

  input.type("CREATE\r\n");
  await answers;
});

test("the terminal is already in raw mode when the password prompt appears", { timeout: 5_000 }, async () => {
  /*
   * The regression that caused the second hang: the mode used to be switched at
   * this prompt, on a stream two prompts had already read from. It must be set
   * once, before the first prompt, and never toggled afterwards.
   */
  const { input, answers, waitFor } = startFlow();

  await waitFor("Head Pastor's full name: ");
  assert.equal(input.rawMode, true, "raw mode must be on before the first prompt");

  input.type("Pastor Name\r\n");
  await waitFor("Church email address: ");
  input.type("pastor@example.org\r\n");

  await waitFor("Choose a password (not echoed): ");
  assert.equal(input.rawMode, true, "and still on - not enabled here");
  assert.deepEqual(
    input.events.filter((event) => event.startsWith("setRawMode")),
    ["setRawMode(true)"],
    "the mode must not change between prompts",
  );

  input.type("Corr3ctHorse\r");
  await waitFor("Type CREATE: ");
  input.type("CREATE\r\n");
  await answers;
});

test("all four answers can arrive in one chunk, as a pipe delivers them", { timeout: 5_000 }, async () => {
  const { input, answers, waitFor } = startFlow();

  await waitFor("Head Pastor's full name: ");
  input.type("Pastor Name\r\npastor@example.org\r\nCorr3ctHorse\r\nCREATE\r\n");

  // A stray blank line from any CRLF would shift the answers and fail here.
  assert.deepEqual(await answers, {
    fullName: "Pastor Name",
    email: "pastor@example.org",
    password: "Corr3ctHorse",
  });
});

/* --------------------------------------------------------------- refusals */

async function refusal(
  options: PromptOptions | undefined,
  feed: (flow: ReturnType<typeof startFlow>) => Promise<void>,
): Promise<OwnerPromptRefusal> {
  const flow = startFlow(options);
  await feed(flow);
  const error = await flow.answers.then(
    () => assert.fail("the flow accepted input it should have refused"),
    (reason: unknown) => reason,
  );
  assert.ok(error instanceof OwnerPromptRefusal, `expected a refusal, got ${String(error)}`);
  return error;
}

test("a full name shorter than three characters is refused", { timeout: 5_000 }, async () => {
  const error = await refusal(undefined, async (flow) => {
    await flow.waitFor("Head Pastor's full name: ");
    flow.input.type("Ab\r\n");
  });

  assert.equal(error.message, "A full name is required.");
});

test("an invalid email address is refused before the password is asked for", { timeout: 5_000 }, async () => {
  const error = await refusal(undefined, async (flow) => {
    await flow.waitFor("Head Pastor's full name: ");
    flow.input.type("Pastor Name\r\n");
    await flow.waitFor("Church email address: ");
    flow.input.type("not-an-email\r\n");
  });

  assert.equal(error.message, "That does not look like a valid email address.");
});

test("a demo password is refused through the same flow", { timeout: 5_000 }, async () => {
  const error = await refusal({ isDemoPassword: () => true }, async (flow) => {
    await flow.waitFor("Head Pastor's full name: ");
    flow.input.type("Pastor Name\r\n");
    await flow.waitFor("Church email address: ");
    flow.input.type("pastor@example.org\r\n");
    await flow.waitFor("Choose a password (not echoed): ");
    flow.input.type("PublishedDemoValue1\r");
  });

  assert.equal(error.message, DEMO_PASSWORD_REFUSAL);
});

test("a password that fails the policy is refused, with the reasons", { timeout: 5_000 }, async () => {
  const error = await refusal(undefined, async (flow) => {
    await flow.waitFor("Head Pastor's full name: ");
    flow.input.type("Pastor Name\r\n");
    await flow.waitFor("Church email address: ");
    flow.input.type("pastor@example.org\r\n");
    await flow.waitFor("Choose a password (not echoed): ");
    flow.input.type("short1\r");
  });

  assert.match(error.message, /^Password rejected: /);
  assert.match(error.message, /at least 10 characters/);
});

test("a confirmation that is not CREATE is refused", { timeout: 5_000 }, async () => {
  const error = await refusal(undefined, async (flow) => {
    await flow.waitFor("Head Pastor's full name: ");
    flow.input.type("Pastor Name\r\n");
    await flow.waitFor("Church email address: ");
    flow.input.type("pastor@example.org\r\n");
    await flow.waitFor("Choose a password (not echoed): ");
    flow.input.type("Corr3ctHorse\r");
    await flow.waitFor("Type CREATE: ");
    flow.input.type("yes\r\n");
  });

  assert.equal(error.message, "Confirmation did not match. Nothing was written.");
});

test("an arrow key at the password prompt leaves the password untouched", { timeout: 5_000 }, async () => {
  /*
   * Flow-level version of the raw-mode editing bug: pressing Left while typing
   * the password used to append ESC [ D to it, invisibly.
   */
  const { input, answers, waitFor, written } = startFlow();

  await waitFor("Head Pastor's full name: ");
  input.type("Pastor Name\r\n");
  await waitFor("Church email address: ");
  input.type("pastor@example.org\r\n");
  await waitFor("Choose a password (not echoed): ");
  input.type("Corr3ct");
  input.type("\u001b[D"); // Left
  input.type("Horse\r");
  await waitFor("Type CREATE: ");
  input.type("CREATE\r\n");

  assert.equal((await answers).password, "Corr3ctHorse");
  assert.doesNotMatch(written(), /Corr3ctHorse/);
});

test("a pasted email address is accepted without paste delimiters", { timeout: 5_000 }, async () => {
  const { input, answers, waitFor } = startFlow();

  await waitFor("Head Pastor's full name: ");
  input.type("Pastor Name\r\n");
  await waitFor("Church email address: ");
  input.type("\u001b[200~pastor@example.org\u001b[201~\r\n");
  await waitFor("Choose a password (not echoed): ");
  input.type("Corr3ctHorse\r");
  await waitFor("Type CREATE: ");
  input.type("CREATE\r\n");

  assert.equal((await answers).email, "pastor@example.org");
});

test("a name with accents is echoed and returned unchanged", { timeout: 5_000 }, async () => {
  const { input, answers, waitFor, written } = startFlow();

  await waitFor("Head Pastor's full name: ");
  input.type("Nana Adjoa Béa\r\n");
  await waitFor("Church email address: ");
  input.type("pastor@example.org\r\n");
  await waitFor("Choose a password (not echoed): ");
  input.type("Corr3ctHorse\r");
  await waitFor("Type CREATE: ");
  input.type("CREATE\r\n");

  assert.equal((await answers).fullName, "Nana Adjoa Béa");
  assert.match(written(), /Nana Adjoa Béa/);
});

test("Ctrl-C at the password prompt restores the terminal and writes nothing", { timeout: 5_000 }, async () => {
  let interrupted = 0;
  let rawModeInsideHandler: boolean | null | undefined;
  const flow = startFlow(undefined, {
    onInterrupt: () => {
      interrupted += 1;
      rawModeInsideHandler = flow.input.rawMode;
    },
  });
  const { input, answers, waitFor } = flow;

  await waitFor("Head Pastor's full name: ");
  input.type("Pastor Name\r\n");
  await waitFor("Church email address: ");
  input.type("pastor@example.org\r\n");
  await waitFor("Choose a password (not echoed): ");

  let settled = false;
  void answers.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );

  input.type("\u0003");
  await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(interrupted, 1);
  assert.equal(rawModeInsideHandler, false, "the console must be restored before the handler runs");
  assert.equal(settled, false, "an interrupted flow must not resolve or refuse");
  assert.equal(input.rawMode, false);
});

test("the flow itself never changes the terminal mode", { timeout: 5_000 }, async () => {
  /*
   * Restoring the console belongs to `create-owner.ts` (`fail()` and the
   * `finally`), which is where the exit paths are. The flow must not toggle the
   * mode behind its back - that is the mid-session switch this whole change is
   * about.
   */
  const { input, answers, waitFor } = startFlow();

  await waitFor("Head Pastor's full name: ");
  input.type("Pastor Name\r\n");
  await waitFor("Church email address: ");
  input.type("pastor@example.org\r\n");
  await waitFor("Choose a password (not echoed): ");
  input.type("Corr3ctHorse\r");
  await waitFor("Type CREATE: ");
  input.type("CREATE\r\n");
  await answers;

  assert.deepEqual(
    input.events.filter((event) => event.startsWith("setRawMode")),
    ["setRawMode(true)"],
    "one mode change, at the start, and none after it",
  );
});

/* ---------------------------------------------------------- the boundary */

test("the prompt flow cannot reach a database", () => {
  /*
   * By construction: no database work happens until `promptForOwner` returns.
   * Pinned here so a future edit cannot quietly import the database layer into
   * the interactive path - a refused answer must never open a connection.
   */
  const source = readFileSync("scripts/owner-prompt.ts", "utf8");

  assert.doesNotMatch(source, /from "\.\.\/src\/lib\/db/, "no database imports");
  assert.doesNotMatch(source, /\bgetDriver\b|\bqueryOne\b|\bq\(/, "no query helpers");
});

test("create-owner.ts restores the terminal on every exit path Node can intercept", () => {
  /*
   * Behaviour is covered by the reader tests; this pins the wiring, because the
   * reader cannot register the process hook itself.
   */
  const source = readFileSync("scripts/create-owner.ts", "utf8");

  assert.match(source, /processEvents:\s*process/, "an exit hook must be registered");
  assert.match(
    source,
    /function fail\([\s\S]{0,200}cleanup\(\)/,
    "a refusal must restore the terminal before exiting",
  );
  assert.match(source, /finally\s*\{[\s\S]{0,80}cleanup\(\)/, "so must a thrown error");
});
