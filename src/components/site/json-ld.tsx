/**
 * Renders one or more JSON-LD blocks.
 *
 * Every object passed here is developer-authored and built from the church's
 * own supplied values — never from request input — so serialising it with
 * `dangerouslySetInnerHTML` is safe and keeps the script out of the React
 * reconciler. Rendering it as a component means the root layout and the pages
 * cannot drift apart in how the block is emitted. A `null` entry — a node the
 * page has no verified data for — is silently skipped.
 */
export function JsonLd({
  data,
}: {
  data:
    | Record<string, unknown>
    | null
    | readonly (Record<string, unknown> | null)[];
}) {
  const list = Array.isArray(data) ? data : [data];
  return (
    <>
      {list.filter((item): item is Record<string, unknown> => item !== null).map((item, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
        />
      ))}
    </>
  );
}
