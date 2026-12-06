import type { Block } from "@/lib/blocks";

/** Renders content blocks. Text is rendered as text nodes — never as HTML. */
export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="prose-sacred">
      {blocks.map((block, index) => {
        switch (block.type) {
          case "h2":
            return <h2 key={index}>{block.text}</h2>;
          case "h3":
            return <h3 key={index}>{block.text}</h3>;
          case "ul":
            return (
              <ul key={index}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{item}</li>
                ))}
              </ul>
            );
          case "quote":
            return (
              <blockquote key={index}>
                {block.text}
                {block.source && (
                  <footer className="mt-2 font-sans text-xs uppercase tracking-[0.16em] text-muted not-italic">
                    {block.source}
                  </footer>
                )}
              </blockquote>
            );
          case "note":
            return (
              <div
                key={index}
                className="my-6 rounded-xl border border-dashed border-[color-mix(in oklab,var(--color-gold) 55%,var(--t-surface))] bg-[color-mix(in oklab,var(--color-gold) 8%,var(--t-surface))] p-4 text-[13.5px] leading-relaxed text-muted"
              >
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
                  Note
                </p>
                {block.text}
              </div>
            );
          default:
            return <p key={index}>{block.text}</p>;
        }
      })}
    </div>
  );
}
