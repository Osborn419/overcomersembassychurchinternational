/**
 * Minimal line reader for the interactive scripts.
 *
 * `readline` and raw-mode reading cannot share one stdin, so this reader serves
 * both an interactive terminal and piped input. Completed lines are queued,
 * because a pipe delivers every line in a single chunk. Characters are echoed
 * while typing a visible answer and hidden for a password.
 *
 * THE WINDOWS ENTER BUG
 * ---------------------
 * Enter is not one character sequence:
 *
 *   • a Unix terminal delivers `\n` (LF);
 *   • a Windows console in raw mode delivers `\r` (CR) - and raw mode is
 *     required for the hidden password prompt, because it is the only way to
 *     stop the terminal echoing the characters as they are typed;
 *   • input piped from a file written on Windows normally carries `\r\n`.
 *
 * The first version completed a line only on `\n` and discarded `\r`. On Windows
 * the password prompt therefore never completed: the operator typed the
 * password, pressed Enter, and nothing happened, because the only character
 * Enter produced was thrown away.
 *
 * Accepting `\n` *as well* without care has its own failure: `\r\n` would finish
 * two lines, queueing a blank one that the next prompt silently consumes - an
 * empty email address, or a password that is empty instead of the one typed.
 *
 * So a CR completes the line, and an LF that immediately follows a CR is
 * swallowed. The "just saw a CR" flag lives outside the loop because a terminal
 * or a pipe can split `\r\n` across two reads.
 */

export interface LineReaderInput {
  isTTY?: boolean;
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
  /** The previous character was a CR, so an immediately following LF is its pair. */
  let justSawCarriageReturn = false;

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
    output.write(label);
    if (input.isTTY && hidden && !rawModeSet) {
      input.setRawMode?.(true);
      rawModeSet = true;
    }
    input.setEncoding("utf8");
    input.resume();
    if (input.listenerCount("data") === 0) input.on("data", handleChunk);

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
