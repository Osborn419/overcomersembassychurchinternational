/**
 * Minimal line reader for the interactive scripts.
 *
 * It serves both an interactive terminal and piped input. Completed lines are
 * queued, because a pipe delivers every line in a single chunk. Characters are
 * echoed while typing a visible answer and hidden for a password.
 *
 * WHY RAW MODE, AND WHY FOR EVERY PROMPT
 * --------------------------------------
 * Raw mode is the only way to stop the console echoing a password as it is
 * typed. Once every prompt runs in raw mode, the terminal does no line editing
 * for us either, so this file owns all of it: echo, backspace, Enter, Ctrl+C,
 * escape sequences and exit cleanup.
 *
 * THE TWO WINDOWS INPUT BUGS
 * --------------------------
 * 1. ENTER IS NOT `\n` IN RAW MODE. (Reproduced and fixed; verified by test.)
 *    A Unix terminal delivers `\n` (LF), a Windows console in raw mode delivers
 *    `\r` (CR), and piped input written on Windows normally carries `\r\n`. The
 *    first version completed a line only on `\n` and discarded `\r`, so on
 *    Windows the password was typed, Enter was pressed, and the only character
 *    Enter produced was thrown away.
 *
 *    Accepting both naively has its own failure: `\r\n` would finish two lines,
 *    queueing a blank one that the next prompt silently consumes. So a CR
 *    completes the line and an immediately following LF is swallowed. The "just
 *    saw a CR" flag lives outside the loop because a terminal or a pipe can
 *    split `\r\n` across two reads.
 *
 * 2. THE MODE IS NOW SET BEFORE ANYTHING READS.
 *    Originally raw mode was enabled inside the *third* prompt, after two
 *    prompts had been answered on the same live stdin; the real run still hung
 *    at the password prompt. The change below - set the mode once, on the first
 *    prompt, before the stream is resumed and before the `data` listener is
 *    attached - is deliberately the order Node's own `readline` uses.
 *
 *    CONFIRMED vs HYPOTHESIS, stated plainly because it matters:
 *      CONFIRMED (libuv, deps/uv/src/win/tty.c): a console in line mode is read
 *      with a blocking `ReadConsoleW()` on a thread-pool thread, and
 *      `uv_tty_set_mode()` - what `setRawMode()` calls - stops and restarts
 *      reading when the handle is reading. A blocked `ReadConsoleW()` cannot be
 *      cancelled by that call.
 *      HYPOTHESIS (not yet reproduced on a real PowerShell console): in the
 *      failing run the orphaned line-mode read kept consuming the keystrokes,
 *      so no `data` event was emitted and the prompt never resolved.
 *    Consistent with every observed fact - the first two prompts worked, the
 *    hidden one did not, and an isolated reader test with a console double
 *    passed - but a console double cannot exhibit the OS behaviour, so it is
 *    not proof. Until someone runs the old code on a real PowerShell console
 *    and watches for the missing `data` event, treat the mechanism as the best
 *    explanation, not as a reproduced fact.
 *
 * What the current order guarantees regardless of that hypothesis: the terminal
 * mode is changed exactly once, before any read is pending, and the console is
 * never switched between modes mid-session.
 *
 * RESTORING THE CONSOLE: WHAT IS AND IS NOT COVERED
 * -------------------------------------------------
 * Once the console is in raw mode, echo is off, so leaving it there makes the
 * operator's PowerShell window look dead. Three mechanisms restore it, and they
 * do not cover the same ground:
 *
 *   normal JavaScript exit            'exit' hook (the process ends normally,
 *                                     after the event loop drains)
 *   explicit process.exit()           'exit' hook; the refusal path in
 *                                     create-owner.ts also calls cleanup() first
 *   uncaught exception / rejection     'exit' hook (Node terminates through
 *                                     process.exit after printing the stack)
 *   Ctrl+C while in raw mode           handled here: the byte \u0003 arrives as
 *                                     input, so the console is restored before
 *                                     the interrupt handler runs or exit(1)
 *
 *   SIGTERM / SIGINT with no listener  NOT covered. Verified: a process killed
 *                                     by SIGTERM exits 143 and by SIGINT 130
 *                                     without running 'exit' listeners.
 *   external or forced termination     NOT covered, and not coverable. A forced
 *                                     kill (taskkill /f, TerminateProcess,
 *                                     SIGKILL), closing the console window, a
 *                                     host crash or a power loss runs no
 *                                     JavaScript at all. The console may stay in
 *                                     raw mode; a new terminal window, or
 *                                     `reset` in the same one, clears it.
 *
 * Nothing here claims protection against termination Node.js cannot intercept.
 */

export interface LineReaderInput {
  isTTY?: boolean;
  /** Present on a TTY; whether raw input is actually active afterwards. */
  readonly isRaw?: boolean;
  setRawMode?: (mode: boolean) => unknown;
  setEncoding: (encoding: BufferEncoding) => unknown;
  resume: () => unknown;
  pause: () => unknown;
  on: (event: "data", listener: (chunk: string) => void) => unknown;
  listenerCount: (event: string) => number;
}

export interface LineReaderOutput {
  write: (chunk: string) => unknown;
}

export interface LineReaderOptions {
  input: LineReaderInput;
  output: LineReaderOutput;
  /**
   * Ctrl-C. The terminal is restored *before* this runs, so a handler that only
   * reports the interrupt cannot leave the console in raw mode.
   */
  onInterrupt?: () => void;
  /**
   * Where to register the restore-on-exit hook - `process` in production.
   * Injected so the guarantee is testable. It covers exits Node can intercept
   * (normal completion, `process.exit()`, an uncaught exception); it does not,
   * and cannot, cover a forced kill or a closed console window. See the header.
   */
  processEvents?: { once: (event: string, listener: () => void) => unknown };
}

export interface LineReader {
  readLine: (label: string, hidden?: boolean) => Promise<string>;
  cleanup: () => void;
}

const ESCAPE = "\u001b";
/** A sequence longer than this is garbage; stop swallowing input. */
const MAX_SEQUENCE_LENGTH = 32;

export function createLineReader({
  input,
  output,
  onInterrupt,
  processEvents,
}: LineReaderOptions): LineReader {
  const lineChars: string[] = [];
  const completedLines: string[] = [];
  let waiting: { resolve: (line: string) => void; hidden: boolean } | null = null;
  let rawModeSet = false;
  let started = false;
  /** The previous character was a CR, so an immediately following LF is its pair. */
  let justSawCarriageReturn = false;
  /** Escape-sequence state, kept across chunks: a sequence can be split. */
  let escapeState: "none" | "esc" | "sequence" = "none";
  let sequenceLength = 0;

  /**
   * One-time setup, done before the first prompt is written: set the terminal
   * mode while nothing is reading, then start the stream. Never repeated - a
   * second mode change would be the mid-session switch described above.
   */
  function begin() {
    if (started) return;
    started = true;

    if (input.isTTY && !rawModeSet) {
      input.setRawMode?.(true);
      rawModeSet = true;
      // Belt and braces for the exit paths that do not come back through
      // `cleanup()`: normal completion, an explicit `process.exit()` elsewhere,
      // and an uncaught exception or rejection - all of which run 'exit'
      // listeners. A forced kill or a closed console window runs no JavaScript,
      // so nothing here can restore the console for those.
      processEvents?.once("exit", cleanup);
    }
    input.setEncoding("utf8");
    if (input.listenerCount("data") === 0) input.on("data", handleChunk);
    input.resume();
  }

  function finishLine(hidden: boolean) {
    const line = lineChars.join("");
    lineChars.length = 0;
    if (waiting && waiting.hidden === hidden) {
      const { resolve } = waiting;
      waiting = null;
      if (hidden) output.write("\n");
      resolve(line);
    } else {
      completedLines.push(line);
    }
  }

  /**
   * True while a hidden answer is being typed. Echo and backspace are suppressed
   * for it - and only for it. Echo is tied to an active prompt rather than to
   * "no hidden prompt is waiting", because text typed ahead of the password
   * prompt must stay hidden too.
   */
  function echoAllowed(): boolean {
    return waiting !== null && !waiting.hidden;
  }

  function handleChunk(chunk: string) {
    for (const ch of chunk) {
      /* -------------------------------------------------- escape sequences */
      if (escapeState !== "none") {
        sequenceLength += 1;
        if (escapeState === "esc") {
          // ESC [ (CSI) and ESC O (SS3) begin a sequence; any other byte ends a
          // two-byte sequence such as Alt+key.
          if (ch === "[" || ch === "O") {
            escapeState = "sequence";
            sequenceLength = 0;
            continue;
          }
          escapeState = "none";
          continue;
        }
        // Inside a sequence: parameters and intermediates are 0x20-0x3f, the
        // last byte is 0x40-0x7e.
        if (ch >= "@" && ch <= "~") escapeState = "none";
        if (sequenceLength > MAX_SEQUENCE_LENGTH) escapeState = "none";
        continue;
      }

      if (ch === ESCAPE) {
        escapeState = "esc";
        sequenceLength = 0;
        continue;
      }

      /* --------------------------------------------------------- Ctrl-C */
      if (ch === "\u0003") {
        // Leave the cursor on a fresh line, and restore the terminal *before*
        // handing over: the console must not outlive this process in raw mode.
        output.write("\n");
        cleanup();
        if (onInterrupt) onInterrupt();
        else process.exit(1);
        return;
      }

      /* ---------------------------------------------------------- Enter */
      if (ch === "\r") {
        // Windows Enter, in raw mode and in piped CRLF input alike.
        finishLine(waiting?.hidden ?? false);
        justSawCarriageReturn = true;
        continue;
      }

      if (ch === "\n") {
        // The LF of a CRLF pair: the CR already completed the line.
        if (justSawCarriageReturn) {
          justSawCarriageReturn = false;
          continue;
        }
        finishLine(waiting?.hidden ?? false);
        continue;
      }

      justSawCarriageReturn = false;

      /* ------------------------------------------------------- Backspace */
      if (ch === "\u007f" || ch === "\b") {
        // Never below the start of the line: there is nothing to erase, and the
        // prompt text itself must never be eaten.
        if (lineChars.length > 0) {
          lineChars.pop();
          if (echoAllowed()) output.write("\b \b");
        }
        continue;
      }

      /* ---------------------------------------------- other control bytes */
      if (ch.charCodeAt(0) < 0x20) {
        // Ctrl+D, Ctrl+A, Tab and friends have no meaning in a name, an email
        // address or a password, and must never be stored silently - an
        // invisible byte in a password is a wrong password nobody can see.
        continue;
      }

      lineChars.push(ch);
      if (echoAllowed()) output.write(ch);
    }
  }

  async function readLine(label: string, hidden = false): Promise<string> {
    begin();
    output.write(label);

    // A line may already be buffered from a pipe.
    if (completedLines.length > 0) return completedLines.shift() as string;

    return new Promise<string>((resolve) => {
      waiting = { resolve, hidden };
    });
  }

  /** Restore the terminal. Idempotent, and safe from an exit handler. */
  function cleanup() {
    if (rawModeSet) input.setRawMode?.(false);
    rawModeSet = false;
    input.pause();
  }

  return { readLine, cleanup };
}
