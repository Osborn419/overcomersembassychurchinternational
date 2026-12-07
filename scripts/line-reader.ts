/**
 * Minimal line reader for the interactive scripts.
 *
 * It serves both an interactive terminal and piped input. Completed lines are
 * queued, because a pipe delivers every line in a single chunk. Characters are
 * echoed while typing a visible answer and hidden for a password.
 *
 * TWO WINDOWS BUGS, BOTH IN THE `raw mode` SEAM
 * ---------------------------------------------
 * Hiding a password is the only reason raw mode is needed: raw input is what
 * stops the console echoing each character as it is typed.
 *
 * 1. ENTER IS NOT `\n` IN RAW MODE.
 *    A Unix terminal delivers `\n` (LF), a Windows console in raw mode
 *    delivers `\r` (CR), and piped input written on Windows normally carries
 *    `\r\n`. The first version completed a line only on `\n` and discarded
 *    `\r`, so on Windows the password was typed, Enter was pressed, and the
 *    only character Enter produced was thrown away.
 *
 *    Accepting both naively has its own failure: `\r\n` would finish two
 *    lines, queueing a blank one that the next prompt silently consumes. So a
 *    CR completes the line and an immediately following LF is swallowed. The
 *    "just saw a CR" flag lives outside the loop because a terminal or a pipe
 *    can split `\r\n` across two reads.
 *
 * 2. THE MODE MUST BE SET BEFORE ANYTHING READS.
 *    The second version still hung at the same prompt, and this was why: it
 *    enabled raw mode inside the *third* prompt - after two prompts had already
 *    been answered on the same live stream. On Windows, libuv reads a console
 *    in line mode with a blocking `ReadConsoleW()` on a thread-pool thread.
 *    `uv_tty_set_mode()` - what `setRawMode()` calls - stops and restarts
 *    reading when the handle is reading, but it cannot cancel a `ReadConsoleW()`
 *    that is already blocked. The orphaned line-mode read keeps consuming
 *    console input: every keystroke at the password prompt is taken by a read
 *    whose completion the library no longer expects, so no `data` event is
 *    ever emitted and the prompt waits forever. Nothing in this file is ever
 *    paused, and the same sequence works on Unix, which is why the isolated
 *    reader test passed and the real run did not.
 *
 *    So raw mode is entered once, on the first prompt, *before* the stream is
 *    resumed and before the `data` listener is attached - when no read is
 *    pending - and is restored only by `cleanup()`. This is the same order
 *    Node's own `readline` uses, and it is why `readline` works on Windows.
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
  /** Ctrl-C. Defaults to writing a newline, restoring the terminal, exiting 1. */
  onInterrupt?: () => void;
}

export interface LineReader {
  readLine: (label: string, hidden?: boolean) => Promise<string>;
  cleanup: () => void;
}

export function createLineReader({ input, output, onInterrupt }: LineReaderOptions): LineReader {
  const lineChars: string[] = [];
  const completedLines: string[] = [];
  let waiting: { resolve: (line: string) => void; hidden: boolean } | null = null;
  let rawModeSet = false;
  let started = false;
  /** The previous character was a CR, so an immediately following LF is its pair. */
  let justSawCarriageReturn = false;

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

  function handleChunk(chunk: string) {
    for (const ch of chunk) {
      if (ch === "\u0003") {
        // Leave the cursor on a fresh line, then let the caller decide.
        output.write("\n");
        if (onInterrupt) onInterrupt();
        else interrupt();
        return;
      }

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

      if (ch === "\u007f" || ch === "\b") {
        if (lineChars.length > 0) {
          lineChars.pop();
          if (waiting && !waiting.hidden) output.write("\b \b");
        }
        continue;
      }

      lineChars.push(ch);
      if (waiting && !waiting.hidden) output.write(ch);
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

  function cleanup() {
    if (rawModeSet) input.setRawMode?.(false);
    rawModeSet = false;
    input.pause();
  }

  function interrupt(): never {
    cleanup();
    process.exit(1);
  }

  return { readLine, cleanup };
}
