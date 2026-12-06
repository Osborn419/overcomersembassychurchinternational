/**
 * Minimal module hooks so CLI scripts can import the app's TypeScript sources
 * with the same `@/` alias and extensionless imports Next.js understands.
 */
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";

const ROOT = process.cwd();

function withExtension(url) {
  if (/\.[a-z]+$/i.test(url)) return url;
  for (const suffix of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    if (existsSync(new URL(url + suffix).pathname)) return url + suffix;
  }
  return url;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const url = pathToFileURL(`${ROOT}/src/${specifier.slice(2)}`).href;
    return { url: withExtension(url), shortCircuit: true };
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !/\.[a-z]+$/i.test(specifier)
  ) {
    const resolved = new URL(specifier, context.parentURL).href;
    return { url: withExtension(resolved), shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
