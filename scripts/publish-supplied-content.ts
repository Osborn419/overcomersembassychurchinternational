/**
 * Publish the content the church has supplied, in the demo database only.
 *
 * Scope, deliberately narrow:
 *   • the three supplied sermon summaries, published exactly as supplied;
 *   • the three confirmed December programmes, created as real event records so
 *     they are reachable as pages rather than only as a read-only overlay.
 *
 * Publication is authorised. This script does not decide *whether* supplied
 * content may appear — it makes the supplied content reachable, and it never
 * rewrites the church's own text.
 *
 * The 6 December Pastor Appreciation Sunday was **withdrawn by the church** and is
 * deliberately absent from this list. It is not merely unpublished: no row for it
 * is inserted or updated, and a stale row is deleted (see DELETE_RETIRED below), so
 * running this script can never bring the withdrawn date back.
 *
 * Programme times follow the confirmed Sunday service, 08:20–10:30. The 31st Night
 * Service is the exception: the church has confirmed its date and venue but NOT its
 * start time or programme, so those fields stay NULL rather than inheriting the
 * morning service by assumption.
 *
 * It does NOT touch: member records, prayer requests, admin notes, the demo
 * Academy lessons (which remain sample material and are labelled as such), the
 * placeholder draft event, or anything with no supplied text.
 *
 * Every statement is idempotent, so running it twice changes nothing. It takes a
 * backup before writing.
 *
 * Safety — why this cannot reach a production database:
 *
 *   1. It imports `@electric-sql/pglite` and `node:fs`, nothing else. There is no
 *      `pg`/`Pool` import, no `DATABASE_URL` read and no `new PGlite({ connectionString })`
 *      form. PGlite is embedded Postgres: its API takes a *directory*, so there is no
 *      host, port, user or password that a wrong environment variable could redirect.
 *   2. `assertSafePgliteTarget()` proves the target positively: it must be a local
 *      filesystem directory that already exists and looks like a data directory, with
 *      no production path segment and **no live Postgres server running on it**.
 *   3. After connecting, `assertEmbeddedSession()` asks the session itself. If
 *      `inet_server_addr()` is not NULL, something answered over a network and the
 *      script refuses to write.
 *
 * Together these mean protection does not depend on a directory name resembling
 * "prod"; that old substring test was both too loose and too strict.
 *
 *   node --experimental-strip-types --import ./scripts/register.mjs \
 *        scripts/publish-supplied-content.ts
 */
import { PGlite } from "@electric-sql/pglite";
import { cpSync, existsSync } from "node:fs";
import {
  assertEmbeddedSession,
  assertSafePgliteTarget,
  EMBEDDED_PROOF_SQL,
} from "../src/lib/db/pglite-target";

// Every refusal happens before anything is opened, copied or written.
const target = assertSafePgliteTarget(process.env.PGLITE_DATA_DIR);
const dir = target.path;
console.log(`target verified: embedded PGlite directory ${dir}`);

const backup = `${dir}-backup-before-publish`;
if (!existsSync(backup)) {
  cpSync(dir, backup, { recursive: true });
  console.log(`backup written to ${backup}`);
}

const db = new PGlite(dir);

// Runtime proof, before the first write: an embedded session has no server address.
const proof = await db.query<{ embedded: boolean; version: string }>(EMBEDDED_PROOF_SQL);
assertEmbeddedSession(proof.rows[0], dir);
console.log(`session verified: embedded (Postgres ${proof.rows[0].version})`);

/** The summaries are the church's own text; only the publication flag changes. */
const SERMON_SLUGS = [
  "prosperity-prayer-service-2026-12-02",
  "education-and-three-levels-of-prosperity-2026-11-29",
  "remembering-god-as-prosperity-grows-2026-11-25",
];

/**
 * The church's confirmed venue, with the locality.
 *
 * A 6-character Plus Code cannot be resolved without its locality, so every
 * programme carries the full "JWPW+398, Sakumono, …" string rather than a bare code.
 */
const VENUE = "JWPW+398, Sakumono, Greater Accra Region, Ghana";

/**
 * Confirmed Sunday service hours, used for programmes that run during it.
 * These must match `service_times` and the public overlay in `confirmed-programmes.ts`.
 */
const SUNDAY_START = "08:20";
const SUNDAY_END = "10:30";

const EVENTS = [
  {
    slug: "pastor-appreciation-sunday-2026-12-13",
    title: "Pastor Appreciation Sunday",
    summary: "A Sunday set aside to honour the Head Pastor and the pastoral team.",
    startsAt: `2026-12-13T${SUNDAY_START}:00+00:00`,
    endsAt: `2026-12-13T${SUNDAY_END}:00+00:00`,
    venue: VENUE,
  },
  {
    slug: "christmas-day-programme-2026-12-25",
    title: "Christmas Day Programme",
    summary: "The church gathers on Christmas morning to celebrate the birth of Christ.",
    startsAt: `2026-12-25T${SUNDAY_START}:00+00:00`,
    endsAt: `2026-12-25T${SUNDAY_END}:00+00:00`,
    venue: VENUE,
  },
  {
    slug: "31st-night-service-2026-12-31",
    title: "31st Night Service",
    summary: "The church's watch-night service to close the year.",
    // Date and venue are confirmed. Start time and programme are NOT, so they stay
    // NULL — the page says the details are to be announced rather than assuming the
    // morning service hours.
    startsAt: null as string | null,
    endsAt: null as string | null,
    venue: VENUE,
  },
];

/**
 * Programmes the church has withdrawn. Deleted outright, so a previous run of this
 * script cannot leave them reachable or let a re-run republish them.
 */
const DELETE_RETIRED = ["pastor-appreciation-sunday-2026-12-06"];

async function main() {
  console.log("\n=== SERMONS ===");
  for (const slug of SERMON_SLUGS) {
    const before = await db.query<{ is_published: boolean; title: string; len: number }>(
      `SELECT is_published, title, COALESCE(length(summary),0) AS len FROM sermons WHERE slug = $1`,
      [slug],
    );
    if (!before.rows.length) {
      console.log(`  MISSING  ${slug}`);
      continue;
    }
    const row = before.rows[0];
    await db.query(`UPDATE sermons SET is_published = true WHERE slug = $1`, [slug]);
    console.log(`  published "${row.title}" (${row.len}ch, was ${row.is_published})`);
  }

  console.log("\n=== RETIRED PROGRAMMES ===");
  for (const slug of DELETE_RETIRED) {
    const gone = await db.query<{ id: string }>(`DELETE FROM events WHERE slug = $1 RETURNING id`, [slug]);
    console.log(gone.rows.length ? `  deleted  ${slug}` : `  absent   ${slug} (already gone)`);
  }

  console.log("\n=== EVENTS ===");
  for (const event of EVENTS) {
    const existing = await db.query<{ id: string }>(`SELECT id FROM events WHERE slug = $1`, [event.slug]);
    if (existing.rows.length) {
      await db.query(
        `UPDATE events
            SET title = $2, summary = $3, starts_at = $4::timestamptz, ends_at = $5::timestamptz,
                venue = $6, is_published = true, content_status = 'verified', category = 'programme'
          WHERE slug = $1`,
        [event.slug, event.title, event.summary, event.startsAt, event.endsAt, event.venue],
      );
      console.log(`  updated  ${event.slug}`);
    } else {
      await db.query(
        `INSERT INTO events
           (slug, title, summary, category, starts_at, ends_at, timezone, venue,
            requires_registration, is_published, content_status)
         VALUES ($1, $2, $3, 'programme', $4::timestamptz, $5::timestamptz, 'Africa/Accra', $6,
                 false, true, 'verified')`,
        [event.slug, event.title, event.summary, event.startsAt, event.endsAt, event.venue],
      );
      console.log(`  inserted ${event.slug}`);
    }
  }

  console.log("\n=== VERIFY ===");
  const s = await db.query<{ n: number }>(`SELECT count(*) AS n FROM sermons WHERE is_published = true`);
  const e = await db.query<{ n: number }>(`SELECT count(*) AS n FROM events WHERE is_published = true`);
  console.log(`  published sermons: ${s.rows[0].n}`);
  console.log(`  published events : ${e.rows[0].n}`);

  const stillDraft = await db.query<{ slug: string }>(
    `SELECT slug FROM events WHERE is_published = false`,
  );
  console.log(`  left unpublished : ${stillDraft.rows.map((r) => r.slug).join(", ") || "(none)"}`);

  // Prove the corrections, rather than trusting that the writes landed.
  const retired = await db.query<{ n: number }>(
    `SELECT count(*) AS n FROM events WHERE slug = ANY($1)`,
    [DELETE_RETIRED],
  );
  const noVenue = await db.query<{ slug: string }>(
    `SELECT slug FROM events WHERE is_published = true AND category = 'programme' AND venue IS NULL`,
  );
  console.log(`  withdrawn rows remaining : ${retired.rows[0].n} (must be 0)`);
  console.log(`  published programmes without a venue : ${noVenue.rows.map((r) => r.slug).join(", ") || "(none)"}`);

  await db.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
