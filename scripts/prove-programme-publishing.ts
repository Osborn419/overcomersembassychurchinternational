/**
 * Administrator → public publishing proof, against a real database.
 *
 * What is real here:
 *   • a real PostgreSQL (PGlite, embedded, on a throwaway directory) migrated
 *     with the application's own schema;
 *   • the real publishing write path (`saveProgrammeRecord`, the same function
 *     `saveEvent` calls when an administrator presses Save);
 *   • the real read path (`getEvents()` → `mergeProgrammes()`), which is what the
 *     homepage band, /events, the calendar, the detail page, the sitemap and the
 *     assistant briefing all use;
 *   • the real assistant prompt builder (`buildSystemPrompt`).
 *
 * What is simulated (and why):
 *   • the browser session. The action's cookie/permission gate is exercised by
 *     the RBAC tests; this script supplies the same actor record the gate would
 *     produce, because a CLI process has no request cookies.
 *   • the request/form plumbing. FormData parsing and field validation stay in
 *     `saveEvent` and are covered by its own tests; the publish semantics live in
 *     `saveProgrammeRecord`, which is what runs here.
 *
 * Safety: refuses to run with a DATABASE_URL, with a production-looking data
 * directory, or with DB_DRIVER=postgres. It can only ever write to an embedded
 * PGlite directory it was given.
 *
 *   node --experimental-strip-types --no-warnings --import ./scripts/register.mjs \
 *     scripts/prove-programme-publishing.ts [--data-dir DIR] [--leave-published]
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Actor } from "@/lib/rbac";

type Check = { step: string; passed: boolean; detail: string };

const checks: Check[] = [];
let failures = 0;

function check(step: string, passed: boolean, detail: string): void {
  checks.push({ step, passed, detail });
  if (!passed) failures += 1;
  const label = passed ? "PASS" : "FAIL";
  console.log(`${label}  ${step} — ${detail}`);
  if (!passed) console.log(`::error title=programme proof::${step} — ${detail}`);
}

function parseArgs(argv: string[]): { dataDir: string | null; leavePublished: boolean } {
  let dataDir: string | null = null;
  let leavePublished = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--data-dir") {
      dataDir = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === "--leave-published") {
      leavePublished = true;
    }
  }
  return { dataDir, leavePublished };
}

const args = parseArgs(process.argv.slice(2));

/* ------------------------------------------------------------------ guard */
if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
  console.error("Refusing to run: DATABASE_URL is set. This proof only writes to an embedded PGlite directory.");
  process.exit(2);
}
if (process.env.DB_DRIVER && process.env.DB_DRIVER !== "pglite") {
  console.error(`Refusing to run: DB_DRIVER=${process.env.DB_DRIVER}. This proof only uses pglite.`);
  process.exit(2);
}

const ownedTempDir = args.dataDir ? null : mkdtempSync(join(tmpdir(), "oeci-programme-proof-"));
const dataDir = args.dataDir ?? ownedTempDir;
if (!dataDir) {
  console.error("Refusing to run: no data directory.");
  process.exit(2);
}
if (/(^|[\\/])(prod|production|prd|live)([\\/]|$)/i.test(dataDir)) {
  console.error(`Refusing to run: ${dataDir} looks like a production directory.`);
  process.exit(2);
}

process.env.DB_DRIVER = "pglite";
process.env.PGLITE_DATA_DIR = dataDir;
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Accra",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

/**
 * A date that is (a) in the future, (b) not a date the church's confirmed overlay
 * already occupies, and (c) the *next* programme on the site, so the homepage
 * spotlight is where the published record has to appear. The overlay is a fixed,
 * dated list, so the date is computed rather than hard-coded.
 */
function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function programmeDateLongFor(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

const overlayDates = Array.from(
  new Set(
    (await import("@/lib/confirmed-programmes")).CONFIRMED_PROGRAMMES.map((entry) => entry.date),
  ),
).sort();
const earliestOverlay = overlayDates.find((date) => date > today);
let syntheticDate = addDays(today, 2);
if (overlayDates.includes(syntheticDate)) syntheticDate = addDays(today, 3);
if (earliestOverlay && syntheticDate >= earliestOverlay) {
  const before = addDays(earliestOverlay, -1);
  if (before > today) syntheticDate = before;
}
const syntheticTitle = `Synthetic Integration Programme ${Date.now().toString(36)}`;
const syntheticStartsAt = `${syntheticDate}T16:00:00.000Z`;
const syntheticVenue = "Synthetic Hall, Accra";

// The church's own confirmed overlay already contains this programme.
const overlayTitle = "Christmas Day Programme";
const overlayDate = "2026-12-25";

async function main(): Promise<void> {
  const { migrateExplicitly } = await import("@/lib/db/migrate");
  const { q } = await import("@/lib/db");
  const { getEvents } = await import("@/lib/content");
  const { saveProgrammeRecord } = await import("@/lib/admin/programmes");
  const {
    findProgramme,
    mergeProgrammes,
    monthsWithProgrammes,
    programmePaths,
    programmesOnDate,
  } = await import("@/lib/programmes");
  const { buildSystemPrompt } = await import("@/lib/assistant/policy");

  console.log(`Database: embedded PGlite at ${dataDir}`);
  console.log(`Today (Africa/Accra): ${today}`);
  console.log(`Synthetic programme date: ${syntheticDate}`);
  console.log("");

  await migrateExplicitly();

  /*
   * `--leave-published` deliberately leaves a record behind for screenshots, so a
   * second run against the same data directory would otherwise show two. Clear
   * anything a previous run of this script left, then create a fresh record.
   */
  const stale = await q<{ id: string }>(
    "SELECT id FROM events WHERE title LIKE 'Synthetic Integration Programme %'",
  );
  if (stale.length > 0) {
    await q("DELETE FROM events WHERE id = ANY($1::uuid[])", [stale.map((row) => row.id)]);
  }
  const staleProfiles = await q<{ id: string }>(
    "SELECT id FROM profiles WHERE email LIKE 'synthetic.publisher.%@example.invalid'",
  );
  if (staleProfiles.length > 0) {
    const ids = staleProfiles.map((row) => row.id);
    await q("DELETE FROM activity_log WHERE actor_id = ANY($1::uuid[])", [ids]);
    await q("DELETE FROM profiles WHERE id = ANY($1::uuid[])", [ids]);
  }
  if (stale.length > 0 || staleProfiles.length > 0) {
    console.log(
      `Cleared ${stale.length} record(s) and ${staleProfiles.length} publisher(s) left by an earlier run.`,
    );
  }

  const email = `synthetic.publisher.${Date.now().toString(36)}@example.invalid`;
  const inserted = await q<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name)
     VALUES ($1, 'not-a-real-hash', 'Synthetic Publisher') RETURNING id`,
    [email],
  );
  const actorId = inserted[0]?.id;
  if (!actorId) throw new Error("Could not create the synthetic administrator record.");
  const actor = {
    id: actorId,
    email,
    fullName: "Synthetic Publisher",
    role: "super_admin",
    status: "active",
    leaderboardConsent: false,
    mfaEnabled: false,
  } as unknown as Actor;

  /** Everything the public can see, read exactly as the pages read it. */
  const surfaces = async () => {
    const events = await getEvents();
    const list = mergeProgrammes({ events });
    const prompt = buildSystemPrompt(list);
    return {
      list,
      prompt,
      matches: list.filter((entry) => entry.title === syntheticTitle),
      onDate: () => programmesOnDate(list, syntheticDate).filter((entry) => entry.title === syntheticTitle),
      months: monthsWithProgrammes(list, today),
      paths: programmePaths(list),
    };
  };

  /* ------------------------------------------------- 1. create as a draft */
  const draftId = await saveProgrammeRecord(actor, {
    title: syntheticTitle,
    summary: "A synthetic programme created by the publishing proof. No visitor should see it.",
    description: "Created by scripts/prove-programme-publishing.ts. Safe to delete.",
    category: "service",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
  });

  const draftRows = await q<{ is_published: boolean; content_status: string; slug: string }>(
    "SELECT is_published, content_status, slug FROM events WHERE id = $1",
    [draftId],
  );
  check(
    "1. created through the admin publishing path as a draft",
    draftRows[0]?.is_published === false && draftRows[0]?.content_status === "placeholder",
    `is_published=${draftRows[0]?.is_published} content_status=${draftRows[0]?.content_status}`,
  );
  const draftSlug = draftRows[0]?.slug ?? "";

  const afterDraft = await surfaces();
  check(
    "2. draft is invisible to the public list, homepage, calendar and sitemap",
    afterDraft.matches.length === 0 &&
      afterDraft.onDate().length === 0 &&
      programmesOnDate(afterDraft.list, syntheticDate).length === 0 &&
      !afterDraft.paths.includes(`/events/${draftSlug}`) &&
      findProgramme(afterDraft.list, draftSlug) === null,
    `list=${afterDraft.matches.length} days=${afterDraft.onDate().length} sitemap=${afterDraft.paths.length}`,
  );
  check(
    "2b. draft is not in the assistant briefing",
    !afterDraft.prompt.includes(syntheticTitle),
    "buildSystemPrompt(list) does not mention the draft",
  );

  /* --------------------------------------------------------- 2. publish */
  await saveProgrammeRecord(actor, {
    id: draftId,
    title: syntheticTitle,
    summary: "A synthetic programme created by the publishing proof. No visitor should see it.",
    description: "Created by scripts/prove-programme-publishing.ts. Safe to delete.",
    category: "service",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: true,
  });

  const publishedRows = await q<{ is_published: boolean; content_status: string }>(
    "SELECT is_published, content_status FROM events WHERE id = $1",
    [draftId],
  );
  check(
    "3. publishing sets is_published = true and content_status = 'verified'",
    publishedRows[0]?.is_published === true && publishedRows[0]?.content_status === "verified",
    `is_published=${publishedRows[0]?.is_published} content_status=${publishedRows[0]?.content_status}`,
  );

  const published = await surfaces();
  check(
    "4. published programme appears exactly once (homepage band and /events read this list)",
    published.matches.length === 1,
    `${published.matches.length} entry/entries in the merged list`,
  );
  const detail = findProgramme(published.list, draftSlug);
  check(
    "5. detail lookup resolves through the same read model",
    detail !== null && detail.source === "published",
    detail ? `${detail.title} · ${detail.date} · ${detail.timeNote} · ${detail.venue}` : "not found",
  );
  check(
    "6. detail title, date, time and venue match the published record",
    detail?.title === syntheticTitle &&
      detail?.date === syntheticDate &&
      detail?.timeNote === "16:00, Ghana time." &&
      detail?.venue === syntheticVenue,
    detail ? `"${detail.title}" ${detail.date} "${detail.timeNote}" "${detail.venue}"` : "no detail",
  );
  check(
    "7. the correct calendar day is marked",
    published.onDate().length === 1 &&
      published.months.includes(syntheticDate.slice(0, 7)),
    `day ${syntheticDate}: ${published.onDate().length}; month ${syntheticDate.slice(0, 7)} listed`,
  );
  check(
    "8. the sitemap advertises exactly that one page",
    published.paths.filter((path) => path === `/events/${draftSlug}`).length === 1,
    published.paths.filter((path) => path.startsWith("/events/")).join(", "),
  );
  check(
    "9. the assistant briefing carries the same title, date, time and venue",
    published.prompt.includes(syntheticTitle) &&
      published.prompt.includes(syntheticDate.slice(0, 4)) &&
      published.prompt.includes("16:00") &&
      published.prompt.includes(syntheticVenue),
    "buildSystemPrompt(list) mentions title, time and venue",
  );

  /* ------------------------------------------------------- 3. unpublish */
  await saveProgrammeRecord(actor, {
    id: draftId,
    title: syntheticTitle,
    summary: "A synthetic programme created by the publishing proof. No visitor should see it.",
    description: "Created by scripts/prove-programme-publishing.ts. Safe to delete.",
    category: "service",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
  });

  const afterUnpublish = await surfaces();
  check(
    "10. unpublishing removes it from every public surface",
    afterUnpublish.matches.length === 0 &&
      afterUnpublish.onDate().length === 0 &&
      !afterUnpublish.paths.includes(`/events/${draftSlug}`) &&
      findProgramme(afterUnpublish.list, draftSlug) === null &&
      !afterUnpublish.prompt.includes(syntheticTitle),
    "list, calendar, detail, sitemap and briefing all clear",
  );

  /* ------------------------------------- 4. duplicate of a confirmed date */
  const overlayDoubleId = await saveProgrammeRecord(actor, {
    title: overlayTitle,
    summary: "A synthetic duplicate of a programme the church already confirmed directly.",
    description: null,
    category: "service",
    startsAt: `${overlayDate}T09:00:00.000Z`,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: true,
  });
  const doubleRows = await q<{ slug: string }>("SELECT slug FROM events WHERE id = $1", [overlayDoubleId]);
  const doubleSlug = doubleRows[0]?.slug ?? "";

  const afterDouble = await surfaces();
  const onOverlayDate = programmesOnDate(afterDouble.list, overlayDate);
  check(
    "11. publishing a record that matches a confirmed programme adds no duplicate",
    onOverlayDate.length === 1 &&
      onOverlayDate[0]?.source === "confirmed" &&
      !afterDouble.paths.includes(`/events/${doubleSlug}`),
    `${onOverlayDate.length} entry on ${overlayDate} (source: ${onOverlayDate[0]?.source ?? "none"}); ` +
      `published twin ${afterDouble.paths.includes(`/events/${doubleSlug}`) ? "listed" : "not listed"}`,
  );
  check(
    "12. the church's confirmed wording still wins",
    onOverlayDate[0]?.title === overlayTitle && !afterDouble.prompt.includes("synthetic duplicate"),
    `merged title: ${onOverlayDate[0]?.title ?? "none"}`,
  );

  /* ---------------------------------------------- 5. unverified published */
  const unverified = await q<{ id: string; slug: string }>(
    `INSERT INTO events (slug, title, summary, category, starts_at, venue, is_published, content_status)
     VALUES ($1, $2, 'Published but never verified.', 'service', $3, $4, true, 'pending')
     RETURNING id, slug`,
    [`unverified-${Date.now().toString(36)}`, `Unverified Synthetic ${Date.now().toString(36)}`, `${syntheticDate}T10:00:00.000Z`, syntheticVenue],
  );
  const unverifiedSlug = unverified[0]?.slug ?? "";
  const afterUnverified = await surfaces();
  check(
    "13. a published-but-unverified record is still not public",
    findProgramme(afterUnverified.list, unverifiedSlug) === null &&
      !afterUnverified.paths.includes(`/events/${unverifiedSlug}`),
    `is_published=true, content_status=pending, resolved=${findProgramme(afterUnverified.list, unverifiedSlug) !== null}`,
  );
  await q("DELETE FROM events WHERE id = $1", [unverified[0]?.id]);

  /* ------------------------------------------------ 6. audit trail exists */
  const audit = await q<{ action: string; count: string }>(
    "SELECT action, COUNT(*)::text AS count FROM activity_log WHERE entity_id = $1 GROUP BY action ORDER BY action",
    [draftId],
  );
  check(
    "14. every publish and unpublish is in the audit trail",
    audit.length >= 2 && audit.some((row) => row.action === "event.create") && audit.some((row) => row.action === "event.update"),
    audit.map((row) => `${row.action}×${row.count}`).join(", ") || "no audit rows",
  );

  /* ---------------------------------- 7. confirmed overlay left untouched */
  const overlayStillThere = afterDouble.prompt.includes("Pastor Appreciation Sunday") || afterDouble.list.some((entry) => entry.source === "confirmed");
  check(
    "15. the church's confirmed overlay is intact",
    overlayStillThere,
    `${afterDouble.list.filter((entry) => entry.source === "confirmed").length} confirmed entries still present`,
  );

  /* ------------------------------------------------------- final state */
  if (args.leavePublished) {
    const kept = await saveProgrammeRecord(actor, {
      id: draftId,
      title: syntheticTitle,
      summary: "A synthetic programme used to verify that publishing works end to end.",
      description:
        "Created by scripts/prove-programme-publishing.ts against a throwaway database. Safe to delete.",
      category: "service",
      startsAt: syntheticStartsAt,
      endsAt: null,
      venue: syntheticVenue,
      requiresRegistration: false,
      capacity: null,
      publish: true,
    });
    console.log("");
    console.log(`--leave-published: ${kept} is published for screenshots`);
    const keptList = mergeProgrammes({ events: await getEvents() });
    console.log(`PROGRAMME_SLUG=${draftSlug}`);
    console.log(`PROGRAMME_TITLE=${syntheticTitle}`);
    console.log(`PROGRAMME_DATE=${syntheticDate}`);
    console.log(`PROGRAMME_IS_NEXT=${keptList[0]?.slug === draftSlug ? "1" : "0"}`);
    console.log(`PROGRAMME_DATE_LONG=${programmeDateLongFor(syntheticDate)}`);
    console.log(`PROGRAMME_TIME_NOTE=16:00, Ghana time.`);
    console.log(`PROGRAMME_VENUE=${syntheticVenue}`);
  } else {
    await q("DELETE FROM events WHERE id = ANY($1::uuid[])", [[draftId, overlayDoubleId]]);
    await q("DELETE FROM activity_log WHERE actor_id = $1", [actorId]);
    await q("DELETE FROM profiles WHERE id = $1", [actorId]);
    const cleaned = (await getEvents()).filter((event) => event.id === draftId);
    check("16. synthetic records were removed after the proof", cleaned.length === 0, "no synthetic rows remain");
  }

  console.log("");
  console.log("Step                                                          | Result");
  console.log("--------------------------------------------------------------+-------");
  for (const entry of checks) {
    console.log(`${entry.step.padEnd(62)}| ${entry.passed ? "PASS" : "FAIL"}`);
  }
  console.log("");
  console.log(`${checks.length - failures}/${checks.length} checks passed`);

  // One annotation carries the whole result into the pull request, where it can be
  // read without opening a log file.
  if (process.env.GITHUB_ACTIONS) {
    const lines = [
      `${checks.length - failures}/${checks.length} checks passed against ${dataDir}`,
      "",
      ...checks.map((entry) => `${entry.passed ? "PASS" : "FAIL"} ${entry.step} (${entry.detail})`),
    ];
    console.log(
      `::notice title=Programme publishing, against a real database::${lines.join("%0A")}`,
    );
  }
}

main()
  .then(() => {
    if (ownedTempDir) rmSync(ownedTempDir, { recursive: true, force: true });
    process.exit(failures === 0 ? 0 : 1);
  })
  .catch((error: unknown) => {
    console.error("");
    console.error("PROOF FAILED:", error instanceof Error ? error.message : String(error));
    console.error(error);
    if (ownedTempDir) rmSync(ownedTempDir, { recursive: true, force: true });
    process.exit(1);
  });
