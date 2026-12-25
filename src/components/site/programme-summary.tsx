import { Fragment } from "react";

type ProgrammeSummaryProps = {
  text: string | null | undefined;
  title?: string;
  tone?: "default" | "compact" | "hero";
};

function normalise(value: string): string {
  return value
    .replace(/\*\*|__|[*_`]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

function isRepeatedTime(line: string): boolean {
  const plain = line.replace(/[*_`]/g, "").replace(/^[^a-z]*/i, "");
  return /^time\s*:/i.test(plain);
}

function inlineText(value: string, keyPrefix: string, strongClass: string) {
  const parts = value.split(/(\*\*[^*]+?\*\*|\*[^*]+?\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={keyPrefix + index} className={strongClass}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      return <em key={keyPrefix + index}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

/**
 * Display event copy written in the church's simple Markdown style.
 * Formatting is rendered as real typography; no HTML from the content is trusted.
 * The structured time is shown separately. Venue copy is retained because it may
 * include a fuller address than the short venue field in the event record.
 */
export function ProgrammeSummary({ text, title, tone = "default" }: ProgrammeSummaryProps) {
  const value = text?.replace(/\r\n?/g, "\n").trim();
  if (!value) return null;

  const titleKey = title ? normalise(title) : "";
  const blocks = value
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !isRepeatedTime(line));
      if (titleKey && lines.length > 0 && normalise(lines[0]) === titleKey) lines.shift();
      return lines;
    })
    .filter((lines) => lines.length > 0);

  if (blocks.length === 0) return null;

  const textTone =
    tone === "hero" ? "text-band-muted" : tone === "compact" ? "text-muted" : "text-fg-soft";
  const strongTone = tone === "hero" ? "text-band-fg" : "text-fg";

  return (
    <div className={`space-y-3 text-[13.5px] leading-[1.75] ${textTone}`} data-testid="programme-summary">
      {blocks.map((lines, blockIndex) => (
        <p key={blockIndex}>
          {lines.map((line, lineIndex) => (
            <Fragment key={blockIndex + "-" + lineIndex}>
              {inlineText(line, blockIndex + "-" + lineIndex + "-", strongTone)}
              {lineIndex < lines.length - 1 && <br />}
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}