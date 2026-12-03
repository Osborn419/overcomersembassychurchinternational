/** Content block model for admin-editable pages. */
export type Block =
  | { type: "p"; text: string }
  | { type: "h2"; text: string }
  | { type: "h3"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "quote"; text: string; source?: string }
  | { type: "note"; text: string };

export function parseBlocks(value: unknown): Block[] {
  if (Array.isArray(value)) return value as Block[];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as Block[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Convert plain markdown-ish teaching text into safe renderable blocks. */
export function markdownToBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  const paragraphs = body.split(/\n{2,}/);
  for (const raw of paragraphs) {
    const chunk = raw.trim();
    if (!chunk) continue;
    if (chunk.startsWith("## ")) {
      blocks.push({ type: "h2", text: chunk.slice(3).trim() });
      continue;
    }
    if (chunk.startsWith("### ")) {
      blocks.push({ type: "h3", text: chunk.slice(4).trim() });
      continue;
    }
    if (/^([-*]|\d+\.)\s/m.test(chunk)) {
      const items = chunk
        .split("\n")
        .map((line) => line.replace(/^\s*([-*]|\d+\.)\s+/, "").trim())
        .filter(Boolean);
      blocks.push({ type: "ul", items });
      continue;
    }
    if (chunk.startsWith("> ")) {
      blocks.push({ type: "quote", text: chunk.replace(/^>\s?/gm, "").trim() });
      continue;
    }
    blocks.push({ type: "p", text: chunk.replace(/\n/g, " ") });
  }
  return blocks;
}
