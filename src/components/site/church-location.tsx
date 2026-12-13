import {
  DIRECTIONS_URL,
  MAPS_EMBED_URL,
  MAPS_NAME_SEARCH_URL,
  MAPS_PLACE_URL,
  SUNDAY_VENUE,
  SUNDAY_VENUE_FULL,
} from "@/lib/confirmed-programmes";

/**
 * Where the church actually is.
 *
 * The church supplied a Plus Code, `JWPW+398`, with its locality. That is a precise
 * address — roughly a 14 m square — so this component treats it as the answer rather
 * than as something to be confirmed later.
 *
 * Three separate affordances, because they fail differently:
 *   • **Directions** routes from wherever the visitor is. This is what someone
 *     travelling actually wants.
 *   • **Open in Maps** drops a pin on the compound. No route, no origin.
 *   • **Copy the code** for anyone who would rather paste it into their own app,
 *     including people who are not using Google Maps.
 *
 * The embedded map is decorative and lazy: it is behind a click, so it never costs a
 * visitor a megabyte of tiles to read four lines of text, and a blocked or failed
 * embed cannot leave an empty grey rectangle on the page.
 */
export function ChurchLocation({
  showMap = true,
  compact = false,
}: {
  /** Set false where the surrounding page already carries a map. */
  showMap?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "" : "rounded-[18px] border border-rule bg-surface p-6 sm:p-7"}>
      <p className="eyebrow text-[color:var(--t-accent)]">Find the Embassy</p>

      <address className="mt-3 not-italic">
        <p className="font-display text-[1.15rem] leading-snug text-fg">
          {SUNDAY_VENUE.plusCode}
        </p>
        <p className="mt-1 text-[13.5px] leading-relaxed text-fg-soft">
          Sakumono, {SUNDAY_VENUE.region}
        </p>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Plus Code <span className="font-mono text-[11.5px]">{SUNDAY_VENUE.fullPlusCode}</span> —
          paste it into Google Maps, or any map app that reads Plus Codes.
        </p>
      </address>

      <div className="mt-5 flex flex-wrap gap-2.5">
        <a
          href={DIRECTIONS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full bg-[color:var(--t-accent)] px-4 py-2.5 text-[12.5px] font-semibold text-[color:var(--t-accent-fg)] transition-opacity hover:opacity-90"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M12 2 4 21l8-4 8 4-8-19Z" strokeLinejoin="round" />
          </svg>
          Get directions
        </a>
        <a
          href={MAPS_PLACE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full border border-rule px-4 py-2.5 text-[12.5px] font-semibold text-fg transition-colors hover:border-[color:var(--t-accent)]/50"
        >
          Open in Google Maps
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M7 17 17 7M9 7h8v8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </div>

      <p className="mt-3 text-[12px] leading-relaxed text-muted">
        If your map app cannot read a Plus Code,{" "}
        <a
          href={MAPS_NAME_SEARCH_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="link-underline text-fg-soft"
        >
          search the church by name
        </a>{" "}
        — Overcomers Embassy Church International, Sakumono, Tema, Ghana.
      </p>

      {showMap && (
        <details className="group mt-5 rounded-[14px] border border-rule bg-subtle">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[12.5px] font-semibold text-fg-soft [&::-webkit-details-marker]:hidden">
            Show the map
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="shrink-0 transition-transform group-open:rotate-180"
              aria-hidden
            >
              <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>
          {/* Nothing is fetched until the visitor opens this, so a failed or blocked
              embed can never leave an empty frame in the middle of the page. */}
          <div className="overflow-hidden rounded-b-[14px] border-t border-rule">
            <iframe
              title={`Map showing ${SUNDAY_VENUE_FULL}`}
              src={MAPS_EMBED_URL}
              width="100%"
              height="320"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              className="block w-full border-0"
            />
          </div>
        </details>
      )}
    </div>
  );
}
