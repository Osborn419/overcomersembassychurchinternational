/**
 * Minimal module hooks so CLI scripts can import the app's TypeScript sources
 * with the same `@/` alias and extensionless imports Next.js understands.
 *
 * WHY THE FILESYSTEM CHECKS USE `fileURLToPath`, NOT `URL.pathname`
 * ---------------------------------------------------------------
 * The first version probed candidates with `existsSync(new URL(url + suffix).pathname)`.
 * A URL pathname is not a filesystem path, and on Windows the two disagree in a
 * way that silently breaks every extensionless import:
 *
 *   file:///D:/repo/src/lib/db   ->   pathname  /D:/repo/src/lib/db
 *
 * The leading slash makes that a *rooted* path on the current drive, so it names
 * `D:\D:\repo\...` and no candidate ever matches. The loader then returned the
 * extensionless URL unchanged, Node tried to read `D:\repo\src\lib\db` as a
 * module, and `readFile` reported
 *
 *   Error: EISDIR: illegal operation on a directory, read
 *
 * That is exactly how read-only production verification failed at phase 5:
 * `scripts/verify-connection-identity.ts` imports `../src/lib/db`, a directory
 * containing `index.ts`.
 *
 * `URL.pathname` is also percent-encoded, so a repository under a path with a
 * space (`C:\Users\First Last\...`, or `/home/me/my repo/...` on Linux) failed
 * the same way on every platform.
 *
 * Two rules follow, and both are load-bearing:
 *   1. Convert to a path with `fileURLToPath()` before touching the filesystem,
 *      and convert back with `pathToFileURL()`; never concatenate onto a URL.
 *   2. Only return a URL that names an existing *file*. Use `statSync().isFile()`
 *      rather than `existsSync()` - a directory exists too, and handing a
 *      directory back to Node is the EISDIR above. If nothing matches, defer to
 *      `nextResolve` so Node reports ERR_MODULE_NOT_FOUND naming the specifier.
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { statSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

/** Suffixes tried for an extensionless import, in Next.js' order. */
const SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];

/** Has a file extension already, so it is not ours to rewrite. */
const HAS_EXTENSION = /\.[a-z]+$/i;

function isFile(fsPath) {
  try {
    return statSync(fsPath).isFile();
  } catch {
    return false;
  }
}

/**
 * The file URL of the real file behind an extensionless URL, or null when there
 * is none. Every filesystem operation uses a decoded path.
 */
function resolveExtensionless(fileUrl) {
  let fsPath;
  try {
    fsPath = fileURLToPath(fileUrl);
  } catch {
    // Not a file: URL (a `node:` builtin, a bare package name): not ours.
    return null;
  }

  for (const suffix of SUFFIXES) {
    const candidate = fsPath + suffix;
    if (isFile(candidate)) return pathToFileURL(candidate).href;
  }
  return null;
}

/** The file URL of `specifier` resolved against the importing module, or null. */
function resolveRelative(specifier, parentURL) {
  if (!parentURL) return null;
  let parentPath;
  try {
    parentPath = fileURLToPath(parentURL);
  } catch {
    return null;
  }
  // Path arithmetic, not URL arithmetic: no percent-encoding, no fragment or
  // query interpretation of characters that are legal in a filename.
  return pathToFileURL(path.resolve(path.dirname(parentPath), specifier)).href;
}

export async function resolve(specifier, context, nextResolve) {
  if (HAS_EXTENSION.test(specifier)) {
    // Node's TypeScript stripping intentionally does not parse JSX/TSX yet.
    // Next handles TSX in the application; the test loader must resolve real
    // component files too, not only extensionless TypeScript imports.
    if (/\.tsx$/i.test(specifier)) {
      let url;
      if (specifier.startsWith("@/")) {
        url = pathToFileURL(path.join(ROOT, "src", specifier.slice(2))).href;
      } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
        url = resolveRelative(specifier, context.parentURL);
      }
      if (url && isFile(fileURLToPath(url))) {
        return { url, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  }
  if (true) {
    let url = null;

    if (specifier.startsWith("@/")) {
      const fsPath = path.join(ROOT, "src", specifier.slice(2));
      url = pathToFileURL(fsPath).href;
    } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
      url = resolveRelative(specifier, context.parentURL);
    }

    if (url) {
      const resolved = resolveExtensionless(url);
      if (resolved) return { url: resolved, shortCircuit: true };
    }
  }

  return nextResolve(specifier, context);
}
