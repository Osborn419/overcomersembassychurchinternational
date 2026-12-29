/**
 * Administrator → Super Admin → public, proved against a real database.
 *
 * What is real here:
 *   • a real PostgreSQL (PGlite, embedded, on a throwaway directory) migrated
 *     with the application's own schema;
 *   • the real write path (`saveProgrammeRecord`, the function `saveEvent` calls
 *     when an administrator presses Save);
 *   • the real confirmation queue (`approveProgramme`, `rejectProgramme`, the
 *     functions the review page's buttons call);
 *   • the real read path (`getEvents()` → `mergeProgrammes()`), which is what the
 *     homepage band, /events, the calendar, the detail page, the sitemap and the
 *     assistant briefing all use;
 *   • the real assistant prompt builder (`buildSystemPrompt`).
 *
 * What is simulated (and why): the browser session. A CLI process has no request
 * cookies, so this script supplies the same actor record `getActor()` would build
 * from a session — id, role and the role's real permission list. Everything the
 * gate decides is decided here by the same functions the gate calls, which is why
 * the bypass attempts below are meaningful: they call those functions directly,
 * exactly as a crafted request would.
 *
 * Safety: refuses to run with DATABASE_URL / POSTGRES_URL set, with
 * DB_DRIVER=postgres, or with a production-looking data directory. It can only
 * write to an embedded PGlite directory it was given.
 *
 *   node --experimental-strip-types --no-warnings --import ./scripts/register.mjs \
 *     scripts/prove-programme-publishing.ts [--data-dir DIR] [--leave-published] [--seed-browser]
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Actor, RoleKey } from "@/lib/rbac";

type Check = { step: string; passed: boolean; detail: string };

const checks: Check[] = [];
let failures = 0;

function check(step: string, passed: boolean, detail: string): void {
  checks.push({ step, passed, detail });
  if (!passed) failures += 1;
  const label = passed ? "PASS" : "FAIL";
  console.log(`${label}  ${step} — ${detail}`);
  if (!passed) console.log(`::error title=programme confirmation proof::${step} — ${detail}`);
}

type Args = { dataDir: string | null; leavePublished: boolean; seedBrowser: boolean };

function parseArgs(argv: string[]): Args {
  let dataDir: string | null = null;
  let leavePublished = false;
  let seedBrowser = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--data-dir") {
      dataDir = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === "--leave-published") {
      leavePublished = true;
    } else if (arg === "--seed-browser") {
      seedBrowser = true;
    }
  }
  return { dataDir, leavePublished, seedBrowser };
}

const args = parseArgs(process.argv.slice(2));

/* ------------------------------------------------------------------ guards */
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

/**
 * A date that is in the future and not already taken by the church's confirmed
 * overlay, and that is the next programme on the site — so the homepage spotlight
 * is one of the places a published record must appear.
 */
const confirmedProgrammes = (await import("@/lib/confirmed-programmes")).CONFIRMED_PROGRAMMES;
const overlayDates = Array.from(new Set(confirmedProgrammes.map((entry) => entry.date))).sort();
const upcomingConfirmedProgrammes = confirmedProgrammes
  .filter((entry) => entry.date >= today)
  .sort((a, b) => a.date.localeCompare(b.date));
const duplicateOverlay = upcomingConfirmedProgrammes[0];
if (!duplicateOverlay) {
  throw new Error("The proof requires at least one upcoming confirmed programme.");
}
const earliestOverlay = overlayDates.find((date) => date > today);
let syntheticDate = addDays(today, 2);
if (overlayDates.includes(syntheticDate)) syntheticDate = addDays(today, 3);
if (earliestOverlay && syntheticDate >= earliestOverlay) {
  const before = addDays(earliestOverlay, -1);
  if (before > today) syntheticDate = before;
}

const runId = Date.now().toString(36);
const syntheticTitle = `Synthetic Integration Programme ${runId}`;
const syntheticStartsAt = `${syntheticDate}T16:00:00.000Z`;
const syntheticVenue = "Synthetic Hall, Accra";
// Use an actually upcoming confirmed programme for the duplicate-publication proof.
const overlayTitle = duplicateOverlay.title;
const overlayDate = duplicateOverlay.date;

async function main(): Promise<void> {
  const { migrateExplicitly } = await import("@/lib/db/migrate");
  const { q, queryOne } = await import("@/lib/db");
  const { getEvents } = await import("@/lib/content");
  const { saveProgrammeRecord } = await import("@/lib/admin/programmes");
  const {
    approveProgramme,
    countAwaitingConfirmation,
    listProgrammesAwaitingConfirmation,
    rejectProgramme,
  } = await import("@/lib/admin/approvals");
  const { permissionsForRole } = await import("@/lib/rbac");
  const { canManageEventMedia } = await import("@/lib/media/guard");
  const { replaceEventMedia, getEventMedia } = await import("@/lib/media/store");
  const {
    featuredProgramme,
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

  /* ------------------------------------------------------- clean the slate */
  const stale = await q<{ id: string }>(
    "SELECT id FROM events WHERE title LIKE 'Synthetic %'",
  );
  if (stale.length > 0) {
    await q("DELETE FROM event_media WHERE event_id = ANY($1::uuid[])", [stale.map((row) => row.id)]);
    await q("DELETE FROM events WHERE id = ANY($1::uuid[])", [stale.map((row) => row.id)]);
  }
  /* A previous run may have approved a same-title duplicate of the seeded
     31st Night (check 25). It shares the seeded record's date+title dedupe key
     and would shadow it in the merged list, so anything that is not the seeded
     row itself goes before the proof starts. */
  await q(
    `DELETE FROM event_media WHERE event_id IN (
       SELECT id FROM events
        WHERE slug <> '31st-night-service-2026-12-31'
          AND lower(title) = lower($1)
          AND (starts_at AT TIME ZONE 'Africa/Accra')::date = DATE '2026-12-31')`,
    [overlayTitle],
  );
  await q(
    `DELETE FROM events
      WHERE slug <> '31st-night-service-2026-12-31'
        AND lower(title) = lower($1)
        AND (starts_at AT TIME ZONE 'Africa/Accra')::date = DATE '2026-12-31'`,
    [overlayTitle],
  );
  const staleProfiles = await q<{ id: string }>(
    "SELECT id FROM profiles WHERE email LIKE 'synthetic.%' OR email LIKE 'browser.%'",
  );
  if (staleProfiles.length > 0) {
    const ids = staleProfiles.map((row) => row.id);
    await q("DELETE FROM activity_log WHERE actor_id = ANY($1::uuid[])", [ids]);
    await q("DELETE FROM sessions WHERE profile_id = ANY($1::uuid[])", [ids]);
    await q("DELETE FROM profiles WHERE id = ANY($1::uuid[])", [ids]);
  }
  if (stale.length > 0 || staleProfiles.length > 0) {
    console.log(
      `Cleared ${stale.length} programme(s) and ${staleProfiles.length} synthetic account(s) from an earlier run.`,
    );
  }

  /* ---------------------------------------------------------- the people */
  async function makeActor(role: RoleKey, label: string, emailPrefix: string): Promise<Actor> {
    const email = `${emailPrefix}.${runId}@example.invalid`;
    const rows = await q<{ id: string }>(
      `INSERT INTO profiles (email, password_hash, full_name, role, mfa_enabled, status)
       VALUES ($1, 'not-a-real-hash', $2, $3, $4, 'active') RETURNING id`,
      [email, label, role, role === "super_admin"],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error(`Could not create the synthetic ${role} record.`);
    return {
      id,
      email,
      fullName: label,
      role,
      status: "active",
      branchId: null,
      leaderboardConsent: false,
      // A Super Admin must have two-step verification to act at all, so the
      // synthetic one does — exactly as a real one would have to.
      mfaEnabled: role === "super_admin",
      mustChangePassword: false,
      permissions: permissionsForRole(role),
    };
  }

  const superAdmin = await makeActor("super_admin", "Synthetic Super Admin", "synthetic.super");
  const eventsAdmin = await makeActor("events_admin", "Synthetic Events Admin", "synthetic.events");
  const pastor = await makeActor("pastoral_team", "Synthetic Pastor", "synthetic.pastor");

  /** Everything the public can see, read exactly as the pages read it. */
  const surfaces = async () => {
    const events = await getEvents();
    const list = mergeProgrammes({ events });
    const prompt = buildSystemPrompt(list);
    return {
      events,
      list,
      prompt,
      titles: list.map((entry) => entry.title),
      onDate: (title: string) => programmesOnDate(list, syntheticDate).filter((entry) => entry.title === title),
      months: monthsWithProgrammes(list, today),
      paths: programmePaths(list),
    };
  };

  /** True when the call was refused with a 403 rather than quietly succeeding. */
  async function refused(run: () => Promise<unknown>): Promise<boolean> {
    try {
      await run();
      return false;
    } catch (error) {
      return (error as { status?: number }).status === 403;
    }
  }

  /* ============================================================ PART 1 ==== */
  /* The Super Admin publishes directly — the earlier proof, still true.       */

  const draft = await saveProgrammeRecord(superAdmin, {
    title: syntheticTitle,
    summary: "A synthetic programme used to verify that publishing works end to end.",
    description: "Created by scripts/prove-programme-publishing.ts against a throwaway database.",
    category: "service",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
  });

  const draftRow = await queryOne<{
    is_published: boolean;
    content_status: string;
    approval_status: string;
    slug: string;
  }>("SELECT is_published, content_status, approval_status, slug FROM events WHERE id = $1", [draft.id]);
  check(
    "1. a Super Admin's unsaved programme is a private draft",
    draftRow?.is_published === false &&
      draftRow?.content_status === "placeholder" &&
      draftRow?.approval_status === "draft",
    `is_published=${draftRow?.is_published} content_status=${draftRow?.content_status} approval=${draftRow?.approval_status}`,
  );

  const afterDraft = await surfaces();
  check(
    "2. a draft is invisible on every public surface",
    !findProgramme(afterDraft.list, draftRow?.slug ?? "") &&
      programmesOnDate(afterDraft.list, syntheticDate).length === 0 &&
      !afterDraft.paths.includes(`/events/${draftRow?.slug}`) &&
      !afterDraft.prompt.includes(syntheticTitle),
    `list=${afterDraft.titles.length} day=${programmesOnDate(afterDraft.list, syntheticDate).length} sitemap=${afterDraft.paths.length}`,
  );

  const published = await saveProgrammeRecord(superAdmin, {
    id: draft.id,
    title: syntheticTitle,
    summary: "A synthetic programme used to verify that publishing works end to end.",
    description: null,
    category: "service",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: true,
  });
  const publishedRow = await queryOne<{
    is_published: boolean;
    content_status: string;
    approval_status: string;
    published_by: string | null;
    published_at: string | null;
  }>(
    "SELECT is_published, content_status, approval_status, published_by, published_at FROM events WHERE id = $1",
    [published.id],
  );
  check(
    "3. publishing as the Super Admin approves, verifies and records who published",
    publishedRow?.is_published === true &&
      publishedRow?.content_status === "verified" &&
      publishedRow?.approval_status === "approved" &&
      publishedRow?.published_by === superAdmin.id &&
      Boolean(publishedRow?.published_at),
    `approval=${publishedRow?.approval_status} published_by=${publishedRow?.published_by === superAdmin.id ? "super admin" : publishedRow?.published_by}`,
  );

  const afterPublish = await surfaces();
  const detail = findProgramme(afterPublish.list, draftRow?.slug ?? "");
  check(
    "4. it appears exactly once, on every surface, with the same details",
    afterPublish.titles.filter((title) => title === syntheticTitle).length === 1 &&
      afterPublish.onDate(syntheticTitle).length === 1 &&
      afterPublish.paths.filter((path) => path === `/events/${draftRow?.slug}`).length === 1 &&
      afterPublish.prompt.includes(syntheticTitle) &&
      detail?.venue === syntheticVenue &&
      detail?.timeNote === "16:00, Ghana time.",
    `list=1 day=1 sitemap=1 · "${detail?.title}" ${detail?.date} ${detail?.timeNote}`,
  );

  await saveProgrammeRecord(superAdmin, {
    id: published.id,
    title: syntheticTitle,
    summary: "A synthetic programme used to verify that publishing works end to end.",
    description: null,
    category: "service",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
  });
  const afterWithdraw = await surfaces();
  check(
    "5. withdrawing it removes it from every surface",
    !findProgramme(afterWithdraw.list, draftRow?.slug ?? "") &&
      programmesOnDate(afterWithdraw.list, syntheticDate).length === 0 &&
      !afterWithdraw.prompt.includes(syntheticTitle),
    `list=${afterWithdraw.titles.filter((title) => title === syntheticTitle).length} day=${programmesOnDate(afterWithdraw.list, syntheticDate).length}`,
  );

  /* ============================================================ PART 2 ==== */
  /* An events administrator prepares and submits; only the Super Admin can    */
  /* publish.                                                                   */

  const submissionTitle = `Synthetic Submitted Programme ${runId}`;
  const submission = await saveProgrammeRecord(eventsAdmin, {
    title: submissionTitle,
    summary: "Prepared by an events administrator and submitted for confirmation.",
    description: "This must stay private until the Super Admin approves it.",
    category: "programme",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
    submit: true,
  });
  const submittedRow = await queryOne<{
    is_published: boolean;
    content_status: string;
    approval_status: string;
    submitted_by: string | null;
    submitted_at: string | null;
    slug: string;
  }>(
    "SELECT is_published, content_status, approval_status, submitted_by, submitted_at, slug FROM events WHERE id = $1",
    [submission.id],
  );
  check(
    "6. an events administrator's submission is queued, not published",
    submittedRow?.approval_status === "pending" &&
      submittedRow?.is_published === false &&
      submittedRow?.content_status === "placeholder" &&
      submittedRow?.submitted_by === eventsAdmin.id &&
      Boolean(submittedRow?.submitted_at),
    `approval=${submittedRow?.approval_status} is_published=${submittedRow?.is_published} submitted_by=${submittedRow?.submitted_by === eventsAdmin.id ? "events admin" : submittedRow?.submitted_by}`,
  );

  const afterSubmit = await surfaces();
  check(
    "7. a pending programme is invisible on every public surface",
    !findProgramme(afterSubmit.list, submittedRow?.slug ?? "") &&
      programmesOnDate(afterSubmit.list, syntheticDate).length === 0 &&
      !afterSubmit.paths.includes(`/events/${submittedRow?.slug}`) &&
      !afterSubmit.prompt.includes(submissionTitle),
    `list=${afterSubmit.titles.filter((title) => title === submissionTitle).length} sitemap=${afterSubmit.paths.includes(`/events/${submittedRow?.slug}`)}`,
  );

  const queue = await listProgrammesAwaitingConfirmation();
  const queued = queue.find((item) => item.id === submission.id);
  check(
    "8. it is in the Super Admin's queue, with who submitted it",
    queue.length === 1 &&
      queued?.submittedByName === "Synthetic Events Admin" &&
      queued?.title === submissionTitle &&
      (await countAwaitingConfirmation()) === 1,
    `queue=${queue.length} submitter=${queued?.submittedByName}`,
  );

  /* ---------------------------------------------------- bypass attempts */
  const bypassPublish = await refused(() =>
    saveProgrammeRecord(eventsAdmin, {
      id: submission.id,
      title: submissionTitle,
      summary: "Attempting to publish without approval.",
      description: null,
      category: "programme",
      startsAt: syntheticStartsAt,
      endsAt: null,
      venue: syntheticVenue,
      requiresRegistration: false,
      capacity: null,
      publish: true,
    }),
  );
  const afterBypass = await queryOne<{
    is_published: boolean;
    approval_status: string;
    summary: string | null;
  }>("SELECT is_published, approval_status, summary FROM events WHERE id = $1", [submission.id]);
  check(
    "9. a direct 'publish' request from an events administrator is refused and changes nothing",
    bypassPublish &&
      afterBypass?.is_published === false &&
      afterBypass?.approval_status === "pending" &&
      afterBypass?.summary !== "Attempting to publish without approval.",
    `refused=${bypassPublish} still_pending=${afterBypass?.approval_status === "pending"}`,
  );

  const selfApprove = await refused(() => approveProgramme(eventsAdmin, submission.id));
  const selfReject = await refused(() => rejectProgramme(eventsAdmin, submission.id, "self-review"));
  const stillPending = await queryOne<{ approval_status: string }>(
    "SELECT approval_status FROM events WHERE id = $1",
    [submission.id],
  );
  check(
    "10. an events administrator cannot approve or reject, even their own submission",
    selfApprove && selfReject && stillPending?.approval_status === "pending",
    `approve_refused=${selfApprove} reject_refused=${selfReject} status=${stillPending?.approval_status}`,
  );

  const approveResult = await approveProgramme(superAdmin, submission.id);
  const approvedRow = await queryOne<{
    is_published: boolean;
    content_status: string;
    approval_status: string;
    reviewed_by: string | null;
    reviewed_at: string | null;
    published_by: string | null;
    submitted_by: string | null;
  }>(
    `SELECT is_published, content_status, approval_status, reviewed_by, reviewed_at, published_by, submitted_by
       FROM events WHERE id = $1`,
    [submission.id],
  );
  check(
    "11. the Super Admin's approval publishes it and records the whole chain",
    approveResult.ok &&
      approvedRow?.is_published === true &&
      approvedRow?.content_status === "verified" &&
      approvedRow?.approval_status === "approved" &&
      approvedRow?.reviewed_by === superAdmin.id &&
      Boolean(approvedRow?.reviewed_at) &&
      approvedRow?.published_by === superAdmin.id &&
      approvedRow?.submitted_by === eventsAdmin.id,
    `approved=${approveResult.ok} submitted_by=${approvedRow?.submitted_by === eventsAdmin.id ? "events admin" : "?"} published_by=${approvedRow?.published_by === superAdmin.id ? "super admin" : "?"}`,
  );

  const afterApproval = await surfaces();
  const approvedDetail = findProgramme(afterApproval.list, submittedRow?.slug ?? "");
  check(
    "12. the approved programme is public exactly once, with the submitted details",
    afterApproval.titles.filter((title) => title === submissionTitle).length === 1 &&
      afterApproval.onDate(submissionTitle).length === 1 &&
      afterApproval.paths.includes(`/events/${submittedRow?.slug}`) &&
      afterApproval.prompt.includes(submissionTitle) &&
      approvedDetail?.date === syntheticDate &&
      approvedDetail?.venue === syntheticVenue,
    `list=1 day=1 sitemap=yes · "${approvedDetail?.title}" ${approvedDetail?.date} ${approvedDetail?.timeNote}`,
  );

  const audit = await q<{ action: string; actor_id: string | null; count: string }>(
    `SELECT action, actor_id, COUNT(*)::text AS count
       FROM activity_log WHERE entity_id = $1 GROUP BY action, actor_id ORDER BY action`,
    [submission.id],
  );
  const submittedAudit = audit.find((row) => row.action === "event.submit" && row.actor_id === eventsAdmin.id);
  const approvedAudit = audit.find((row) => row.action === "event.approve" && row.actor_id === superAdmin.id);
  check(
    "13. the audit trail names who submitted and who approved",
    Boolean(submittedAudit) && Boolean(approvedAudit),
    audit.map((row) => `${row.action}(${row.actor_id === eventsAdmin.id ? "events" : row.actor_id === superAdmin.id ? "super" : "other"})`).join(", "),
  );

  /* ============================================================ PART 3 ==== */
  /* Rejection.                                                                 */

  const rejectTitle = `Synthetic Rejected Programme ${runId}`;
  const toReject = await saveProgrammeRecord(eventsAdmin, {
    title: rejectTitle,
    summary: "A submission that the Super Admin will reject.",
    description: null,
    category: "programme",
    startsAt: addDays(syntheticDate, 1) + "T10:00:00.000Z",
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
    submit: true,
  });
  const rejectResult = await rejectProgramme(superAdmin, toReject.id, "The guest minister is not confirmed.");
  const rejectedRow = await queryOne<{
    is_published: boolean;
    approval_status: string;
    review_note: string | null;
    reviewed_by: string | null;
  }>(
    "SELECT is_published, approval_status, review_note, reviewed_by FROM events WHERE id = $1",
    [toReject.id],
  );
  const afterReject = await surfaces();
  check(
    "14. a rejected submission stays private, with the reason kept",
    rejectResult.ok &&
      rejectedRow?.approval_status === "rejected" &&
      rejectedRow?.is_published === false &&
      rejectedRow?.review_note === "The guest minister is not confirmed." &&
      rejectedRow?.reviewed_by === superAdmin.id &&
      !afterReject.titles.includes(rejectTitle),
    `status=${rejectedRow?.approval_status} note="${rejectedRow?.review_note}" public=${afterReject.titles.includes(rejectTitle)}`,
  );

  const resubmitted = await saveProgrammeRecord(eventsAdmin, {
    id: toReject.id,
    title: rejectTitle,
    summary: "A corrected submission, sent back to the queue.",
    description: null,
    category: "programme",
    startsAt: addDays(syntheticDate, 1) + "T10:00:00.000Z",
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
    submit: true,
  });
  check(
    "15. a rejected programme can be corrected and re-queued",
    resubmitted.approvalStatus === "pending" &&
      (await queryOne<{ approval_status: string }>(
        "SELECT approval_status FROM events WHERE id = $1",
        [toReject.id],
      ))?.approval_status === "pending",
    `status=${resubmitted.approvalStatus}`,
  );

  /* ============================================================ PART 4 ==== */
  /* A change to a published programme is a review, not a silent edit.         */

  const newVenue = "Synthetic Fellowship Hall, Accra";
  const edited = await saveProgrammeRecord(eventsAdmin, {
    id: submission.id,
    title: submissionTitle,
    summary: "Prepared by an events administrator and submitted for confirmation.",
    description: null,
    category: "programme",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: newVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
  });
  const afterEdit = await surfaces();
  const editedRow = await queryOne<{ is_published: boolean; approval_status: string }>(
    "SELECT is_published, approval_status FROM events WHERE id = $1",
    [submission.id],
  );
  check(
    "16. an events administrator's edit to a published programme is withdrawn and queued",
    edited.approvalStatus === "pending" &&
      editedRow?.is_published === false &&
      findProgramme(afterEdit.list, submittedRow?.slug ?? "") === null &&
      !afterEdit.titles.includes(submissionTitle),
    `status=${edited.approvalStatus} public=${afterEdit.titles.includes(submissionTitle)}`,
  );

  const reApproved = await approveProgramme(superAdmin, submission.id);
  const afterReApproval = await surfaces();
  const reApprovedDetail = findProgramme(afterReApproval.list, submittedRow?.slug ?? "");
  check(
    "17. once approved, the change is public — one programme, new venue, no duplicate",
    reApproved.ok &&
      afterReApproval.titles.filter((title) => title === submissionTitle).length === 1 &&
      reApprovedDetail?.venue === newVenue &&
      afterReApproval.paths.filter((path) => path === `/events/${submittedRow?.slug}`).length === 1,
    `venue="${reApprovedDetail?.venue}" copies=${afterReApproval.titles.filter((title) => title === submissionTitle).length}`,
  );

  /* ============================================================ PART 5 ==== */
  /* Media, and the permission that governs it.                                */

  const mediaAllowedForEvents = canManageEventMedia(eventsAdmin);
  const mediaAllowedForPastor = canManageEventMedia(pastor);
  const mediaAllowedForSuper = canManageEventMedia(superAdmin);
  check(
    "18. programme media is its own permission, not 'is the Super Admin'",
    mediaAllowedForEvents && mediaAllowedForSuper && !mediaAllowedForPastor,
    `events_admin=${mediaAllowedForEvents} media_checked_super=${mediaAllowedForSuper} pastoral_team=${mediaAllowedForPastor}`,
  );

  const posterAsset = await q<{ id: string }>(
    `INSERT INTO media_assets (filename, mime_type, kind, byte_size, checksum, bytes, uploaded_by)
     VALUES ('synthetic-banner.png', 'image/png', 'image', $2, 'synthetic', $1, $3) RETURNING id`,
    [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 8, eventsAdmin.id],
  );
  const photoAsset = await q<{ id: string }>(
    `INSERT INTO media_assets (filename, mime_type, kind, byte_size, checksum, bytes, uploaded_by)
     VALUES ('synthetic-photo.png', 'image/png', 'image', $2, 'synthetic', $1, $3) RETURNING id`,
    [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 8, eventsAdmin.id],
  );
  const posterId = posterAsset[0]?.id ?? "";
  const photoId = photoAsset[0]?.id ?? "";

  await replaceEventMedia(submission.id, {
    posterAssetId: posterId,
    photoAssetIds: [photoId],
    videoAssetId: null,
    videoUrl: "https://www.youtube.com/watch?v=synthetic",
  });
  const media = (await getEventMedia([submission.id])).get(submission.id);
  check(
    "19. the banner, photograph and video link are attached and read back",
    media?.poster?.assetId === posterId &&
      media?.photos.length === 1 &&
      media.photos[0]?.assetId === photoId &&
      media?.video?.external === true,
    `poster=${Boolean(media?.poster)} photos=${media?.photos.length} video=${media?.video?.external ? "link" : "none"}`,
  );

  /* Editing another field must not disturb the media. */
  await saveProgrammeRecord(superAdmin, {
    id: submission.id,
    title: submissionTitle,
    summary: "Prepared by an events administrator and submitted for confirmation.",
    description: "A longer description added while editing, with the media left alone.",
    category: "programme",
    startsAt: syntheticStartsAt,
    endsAt: null,
    venue: newVenue,
    requiresRegistration: false,
    capacity: null,
    publish: true,
  });
  const mediaAfterEdit = (await getEventMedia([submission.id])).get(submission.id);
  check(
    "20. editing other programme information leaves the media untouched",
    mediaAfterEdit?.poster?.assetId === posterId && mediaAfterEdit?.photos[0]?.assetId === photoId,
    `poster=${mediaAfterEdit?.poster?.assetId === posterId} photo=${mediaAfterEdit?.photos[0]?.assetId === photoId}`,
  );

  /* ============================================================ PART 6 ==== */
  /* The church's confirmed 31st Night is an editable published record.       */
  /* Migration 015 seeds it as a published event; the confirmed overlay is    */
  /* the no-database fallback only and must never add a second entry.         */

  const seededProgramme = confirmedProgrammes.find(
    (entry) => entry.slug === "31st-night-service-2026-12-31",
  );
  if (!seededProgramme) {
    throw new Error(
      "The proof expects the confirmed 31st Night Service (slug 31st-night-service-2026-12-31) in the overlay.",
    );
  }
  const seededRow = await queryOne<{
    id: string;
    slug: string;
    title: string;
    summary: string | null;
    description: string | null;
    category: string;
    starts_at: string;
    ends_at: string;
    venue: string | null;
    requires_registration: boolean;
    capacity: number | null;
    is_published: boolean;
    content_status: string;
    approval_status: string;
    is_featured: boolean;
    promotion_starts_at: string | null;
    promotion_ends_at: string | null;
    promotion_headline: string | null;
  }>(
    `SELECT id, slug, title, summary, description, category, starts_at, ends_at, venue,
            requires_registration, capacity, is_published, content_status, approval_status,
            is_featured, promotion_starts_at, promotion_ends_at, promotion_headline
       FROM events WHERE slug = $1`,
    [seededProgramme.slug],
  );
  const seededStartMs = seededRow ? new Date(seededRow.starts_at).getTime() : NaN;
  const seededEndMs = seededRow ? new Date(seededRow.ends_at).getTime() : NaN;
  check(
    "21. the 31st Night Service is a published event record with its confirmed times",
    Boolean(seededRow) &&
      seededRow?.is_published === true &&
      seededRow?.content_status === "verified" &&
      seededRow?.approval_status === "approved" &&
      seededRow?.is_featured === true &&
      seededStartMs === Date.parse("2026-12-31T19:20:00.000Z") &&
      seededEndMs === Date.parse("2027-01-01T00:00:00.000Z"),
    seededRow
      ? `slug=${seededRow.slug} published=${seededRow.is_published} status=${seededRow.content_status}/${seededRow.approval_status} ` +
          `${new Date(seededStartMs).toISOString()} → ${new Date(seededEndMs).toISOString()} featured=${seededRow.is_featured}`
      : "no events row carries the seeded slug — migration 015 has not published it",
  );

  const seededSurfaces = await surfaces();
  const seededEntries = seededSurfaces.list.filter((entry) => entry.slug === seededProgramme.slug);
  const seededDetail = findProgramme(seededSurfaces.list, seededProgramme.slug);
  check(
    "22. it is public exactly once, as the published record — the overlay adds no duplicate",
    seededEntries.length === 1 &&
      seededEntries[0]?.source === "published" &&
      seededSurfaces.list.filter(
        (entry) => entry.source === "confirmed" && entry.slug === seededProgramme.slug,
      ).length === 0 &&
      seededDetail?.date === "2026-12-31" &&
      (seededDetail?.timeNote.includes("19:20") ?? false) &&
      seededSurfaces.paths.filter((path) => path === `/events/${seededProgramme.slug}`).length === 1 &&
      seededSurfaces.prompt.includes(seededProgramme.title),
    `entries=${seededEntries.length} source=${seededEntries[0]?.source ?? "none"} ` +
      `date=${seededDetail?.date} time="${seededDetail?.timeNote}" sitemap=${seededSurfaces.paths.includes(`/events/${seededProgramme.slug}`)}`,
  );

  /* An administrator's edit to the seeded record must reach the public site
     through the same read path the homepage, /events and the detail page use —
     then the church's own words are put back exactly as they were found. */
  const editedTitle = `Synthetic Edited 31st Night ${runId}`;
  const editedHeadline = `Synthetic promotion headline ${runId}`;
  const editedSummary = `Synthetic edited summary ${runId}`;
  const editedDescription = `Synthetic edited description ${runId}`;
  const editedVenue = "Synthetic Edited Venue, Accra";
  let editVisible = false;
  let restoredVisible = false;
  if (seededRow) {
    const originalInput = {
      id: seededRow.id,
      title: seededRow.title,
      summary: seededRow.summary ?? "",
      description: seededRow.description,
      category: seededRow.category,
      startsAt: new Date(seededRow.starts_at).toISOString(),
      endsAt: new Date(seededRow.ends_at).toISOString(),
      venue: seededRow.venue,
      requiresRegistration: seededRow.requires_registration,
      capacity: seededRow.capacity,
      isFeatured: seededRow.is_featured,
      promotionStartsAt: seededRow.promotion_starts_at,
      promotionEndsAt: seededRow.promotion_ends_at,
      promotionHeadline: seededRow.promotion_headline,
      publish: true,
    };
    await saveProgrammeRecord(superAdmin, {
      ...originalInput,
      title: editedTitle,
      summary: editedSummary,
      description: editedDescription,
      venue: editedVenue,
      promotionHeadline: editedHeadline,
    });
    const editedSurfaces = await surfaces();
    const editedDetail = findProgramme(editedSurfaces.list, seededProgramme.slug);
    const editedRecord = editedSurfaces.events.find((event) => event.id === seededRow.id);
    editVisible =
      editedSurfaces.list.filter((entry) => entry.slug === seededProgramme.slug).length === 1 &&
      editedDetail?.title === editedTitle &&
      editedDetail?.note === editedSummary &&
      editedDetail?.venue === editedVenue &&
      editedDetail?.promotionHeadline === editedHeadline &&
      editedRecord?.slug === seededProgramme.slug &&
      editedRecord?.description === editedDescription;

    await saveProgrammeRecord(superAdmin, originalInput);
    const restoredDetail = findProgramme((await surfaces()).list, seededProgramme.slug);
    restoredVisible =
      restoredDetail?.title === seededRow.title &&
      restoredDetail?.venue === seededRow.venue &&
      restoredDetail?.promotionHeadline === seededRow.promotion_headline &&
      restoredDetail?.note === (seededRow.summary ?? "");
  }
  check(
    "23. editing its headline, summary, description and venue in the admin changes the public programme — and back",
    editVisible && restoredVisible,
    `edited_visible=${editVisible} restored_visible=${restoredVisible} (slug unchanged throughout)`,
  );

  const intactSurfaces = await surfaces();
  const publishedSlugs = new Set(intactSurfaces.events.map((event) => event.slug));
  const upcomingConfirmed = confirmedProgrammes.filter((entry) => entry.date >= today);
  const eachProgrammeOnce = upcomingConfirmed.every(
    (entry) => intactSurfaces.list.filter((programme) => programme.slug === entry.slug).length === 1,
  );
  const rightSource = upcomingConfirmed.every((entry) => {
    const found = intactSurfaces.list.find((programme) => programme.slug === entry.slug);
    return publishedSlugs.has(entry.slug) ? found?.source === "published" : found?.source === "confirmed";
  });
  const intactSlugs = intactSurfaces.list.map((entry) => entry.slug);
  check(
    "24. every upcoming confirmed programme is intact exactly once, from its right source; nothing duplicated",
    eachProgrammeOnce && rightSource && new Set(intactSlugs).size === intactSlugs.length,
    `upcoming_confirmed=${upcomingConfirmed.length} entries=${intactSurfaces.list.length} ` +
      `unique=${new Set(intactSlugs).size} overlay_only=${upcomingConfirmed.filter((e) => !publishedSlugs.has(e.slug)).length}`,
  );

  const duplicateOfOverlay = await saveProgrammeRecord(eventsAdmin, {
    title: overlayTitle,
    summary: "A duplicate of a programme the church already confirmed.",
    description: null,
    category: "service",
    startsAt: `${overlayDate}T16:00:00.000Z`,
    endsAt: null,
    venue: syntheticVenue,
    requiresRegistration: false,
    capacity: null,
    publish: false,
    submit: true,
  });
  await approveProgramme(superAdmin, duplicateOfOverlay.id);
  const afterDuplicate = await surfaces();
  check(
    "25. approving a duplicate of a confirmed programme adds no second entry",
    afterDuplicate.list.filter((entry) => entry.date === overlayDate).length === 1,
    `${afterDuplicate.list.filter((entry) => entry.date === overlayDate).length} entry on ${overlayDate}`,
  );

  /* ============================================================ PART 7 ==== */
  /* Teardown, or the seeded state the browser proof needs.                    */

  async function removeSynthetic(): Promise<number> {
    const rows = await q<{ id: string }>("SELECT id FROM events WHERE title LIKE 'Synthetic %'");
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await q("DELETE FROM event_media WHERE event_id = ANY($1::uuid[])", [ids]);
      await q("DELETE FROM events WHERE id = ANY($1::uuid[])", [ids]);
    }
    return ids.length;
  }

  if (args.seedBrowser) {
    /*
     * The browser proof needs accounts to sign in as and a clean site to work on:
     * no synthetic programmes, no queue. It creates its own programme through the
     * editor, so leaving one behind would make its assertions ambiguous.
     */
    const removed = await removeSynthetic();
    await q("DELETE FROM event_media WHERE event_id = $1", [duplicateOfOverlay.id]);
    await q("DELETE FROM events WHERE id = $1", [duplicateOfOverlay.id]);
    const queueNow = await countAwaitingConfirmation();
    check(
      "26. the browser seed starts from an empty queue and no synthetic programmes",
      queueNow === 0,
      `${removed} programme(s) removed, ${queueNow} pending`,
    );

    console.log("");
    console.log("Browser seed ready.");
    console.log(`BROWSER_EVENTS_ADMIN_EMAIL=${eventsAdmin.email}`);
    console.log(`BROWSER_SUPER_ADMIN_EMAIL=${superAdmin.email}`);
    console.log(`BROWSER_PASTOR_EMAIL=${pastor.email}`);
    console.log(`BROWSER_PROGRAMME_DATE=${syntheticDate}`);
    console.log(`BROWSER_PROGRAMME_DATE_LONG=${programmeDateLongFor(syntheticDate)}`);
    console.log(`BROWSER_TIME_NOTE=16:00, Ghana time.`);
    console.log(`BROWSER_CONFIRMED_PROGRAMME_TITLES=${JSON.stringify(upcomingConfirmedProgrammes.map((entry) => entry.title))}`);
    console.log("");
  } else if (args.leavePublished) {
    await q("DELETE FROM event_media WHERE event_id = $1", [duplicateOfOverlay.id]);
    await q("DELETE FROM events WHERE id = $1", [duplicateOfOverlay.id]);
    const publicSlug = submittedRow?.slug ?? "";
    const publicList = mergeProgrammes({ events: await getEvents() });
    const isPublic = findProgramme(publicList, publicSlug) !== null;
    /* The homepage leads with the soonest featured programme (the seeded
       31st Night), so "is next" means the featured pick, not mere listing. */
    const isNext = featuredProgramme(publicList)?.slug === publicSlug;
    console.log("");
    console.log(`--leave-published: “${submissionTitle}” is published for screenshots`);
    console.log(`PROGRAMME_SLUG=${publicSlug}`);
    console.log(`PROGRAMME_TITLE=${submissionTitle}`);
    console.log(`PROGRAMME_VENUE=${newVenue}`);
    console.log(`PROGRAMME_DATE=${syntheticDate}`);
    console.log(`PROGRAMME_DATE_LONG=${programmeDateLongFor(syntheticDate)}`);
    console.log(`PROGRAMME_TIME_NOTE=16:00, Ghana time.`);
    console.log(`PROGRAMME_IS_PUBLIC=${isPublic ? "1" : "0"}`);
    console.log(`PROGRAMME_IS_NEXT=${isNext ? "1" : "0"}`);
    console.log("");
  } else {
    const keptIds = [submission.id, duplicateOfOverlay.id, toReject.id, published.id];
    await q("DELETE FROM event_media WHERE event_id = ANY($1::uuid[])", [keptIds]);
    await q("DELETE FROM events WHERE id = ANY($1::uuid[])", [keptIds]);
    await q("DELETE FROM media_assets WHERE id = ANY($1::uuid[])", [[posterId, photoId]]);
    const actorIds = [superAdmin.id, eventsAdmin.id, pastor.id];
    await q("DELETE FROM activity_log WHERE actor_id = ANY($1::uuid[])", [actorIds]);
    await q("DELETE FROM profiles WHERE id = ANY($1::uuid[])", [actorIds]);
    const remaining = await q<{ id: string }>("SELECT id FROM events WHERE title LIKE 'Synthetic %'");
    check(
      "26. every synthetic record was removed afterwards",
      remaining.length === 0,
      `${remaining.length} synthetic rows left`,
    );
  }

  console.log("");
  console.log("Step                                                                    | Result");
  console.log("------------------------------------------------------------------------+-------");
  for (const entry of checks) {
    console.log(`${entry.step.padEnd(72)}| ${entry.passed ? "PASS" : "FAIL"}`);
  }
  console.log("");
  console.log(`${checks.length - failures}/${checks.length} checks passed`);

  if (process.env.GITHUB_ACTIONS) {
    const lines = [
      `${checks.length - failures}/${checks.length} checks passed against ${dataDir}`,
      "",
      ...checks.map((entry) => `${entry.passed ? "PASS" : "FAIL"} ${entry.step} (${entry.detail})`),
    ];
    console.log(`::notice title=Programme confirmation, against a real database::${lines.join("%0A")}`);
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
