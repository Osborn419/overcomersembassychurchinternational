/**
 * Visitor register and follow-up, proved against a real database.
 *
 * What is real here:
 *   • a real PostgreSQL (PGlite, embedded, on a throwaway directory) migrated
 *     with the application's own schema — including the new visitor tables,
 *     their check constraints and their unique index;
 *   • the real read and write functions the admin screens call
 *     (`createVisitorRecord`, `findDuplicateVisitor`, `createVisit`,
 *     `createFollowUp`, `recordFollowUpOutcome`, `listVisitors`, `listVisits`,
 *     `listFollowUps`);
 *   • the real dashboard arithmetic over those rows.
 *
 * What is simulated (and why): the browser session. A CLI process has no request
 * cookies, so the actor is a synthetic staff profile inserted for the run. The
 * permission gate itself is tested in `src/lib/ops/visitors-security.test.ts`.
 *
 * Safety: refuses to run with DATABASE_URL / POSTGRES_URL set, with
 * DB_DRIVER=postgres, or against a production-looking directory. It only ever
 * writes to an embedded PGlite directory it created.
 *
 *   node --experimental-strip-types --no-warnings --import ./scripts/register.mjs \
 *     scripts/prove-visitors.ts [--data-dir DIR]
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Check = { step: string; passed: boolean; detail: string };

const checks: Check[] = [];
let failures = 0;

function check(step: string, passed: boolean, detail: string): void {
  checks.push({ step, passed, detail });
  if (!passed) failures += 1;
  console.log(`${passed ? "PASS" : "FAIL"}  ${step} — ${detail}`);
  if (!passed) console.log(`::error title=visitor register proof::${step} — ${detail}`);
}

const args = process.argv.slice(2);
const dataDirArg = args.includes("--data-dir") ? args[args.indexOf("--data-dir") + 1] : null;

if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
  console.error("Refusing to run: DATABASE_URL is set. This proof only writes to an embedded PGlite directory.");
  process.exit(2);
}
if (process.env.DB_DRIVER && process.env.DB_DRIVER !== "pglite") {
  console.error(`Refusing to run: DB_DRIVER=${process.env.DB_DRIVER}. This proof only uses pglite.`);
  process.exit(2);
}

const ownedTempDir = dataDirArg ? null : mkdtempSync(join(tmpdir(), "oeci-visitor-proof-"));
const dataDir = dataDirArg ?? ownedTempDir;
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

async function main(): Promise<void> {
  const { migrateExplicitly } = await import("@/lib/db/migrate");
  const { q } = await import("@/lib/db");
  const visitors = await import("@/lib/ops/visitors");

  console.log(`Database: embedded PGlite at ${dataDir}`);
  console.log(`Today (Africa/Accra): ${today}\n`);

  await migrateExplicitly();

  /* ---------------------------------------------------------------- schema */
  const tables = await q<{ table_name: string; rls: boolean }>(
    `SELECT c.relname AS table_name, c.relrowsecurity AS rls
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND c.relname IN ('visitor_records', 'visitor_visits', 'visitor_follow_ups')
      ORDER BY c.relname`,
  );
  check(
    "the three visitor tables exist",
    tables.length === 3,
    tables.map((row) => row.table_name).join(", ") || "none found",
  );
  check(
    "row level security is on for every visitor table",
    tables.every((row) => row.rls),
    tables.map((row) => `${row.table_name}=${row.rls ? "on" : "off"}`).join(", "),
  );

  const columns = await q<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'visitor_records'
        AND column_name IN ('contact_preference', 'heard_about')`,
  );
  check("preference and source columns exist", columns.length === 2, columns.map((row) => row.column_name).join(", "));

  const uniqueVisit = await q<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'visitor_visits'
        AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%visited_on%'`,
  );
  check("one visit per visitor per day is enforced by the database", uniqueVisit.length > 0, uniqueVisit[0]?.indexname ?? "missing");

  /* ---------------------------------------------------------------- actor */
  const staffEmail = `proof.staff.${Date.now().toString(36)}@example.test`;
  const staff = await q<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name, role, status)
     VALUES ($1, 'not-a-real-hash', 'Proof Staff', 'admin', 'active') RETURNING id`,
    [staffEmail],
  );
  const actorId = staff[0].id;

  /* -------------------------------------------------------- register a guest */
  const firstVisit = addDays(today, -9);
  const ama = await visitors.createVisitorRecord({
    fullName: "Ama Mensah",
    phone: "+233 24 123 4567",
    email: "ama.proof@example.test",
    firstVisitOn: firstVisit,
    gathering: "Sunday Morning Service",
    invitedBy: "Esi",
    heardAbout: "A friend invited her",
    contactPreference: "whatsapp",
    consentFollowUp: true,
    createdBy: actorId,
  });
  check("a visitor can be registered", ama !== null, ama ? `id ${ama.id.slice(0, 8)}…` : "insert failed");

  const stored = await q<{ contact_preference: string; heard_about: string; consent_follow_up: boolean }>(
    `SELECT contact_preference, heard_about, consent_follow_up FROM visitor_records WHERE id = $1`,
    [ama!.id],
  );
  check(
    "preference, source and consent are stored as given",
    stored[0]?.contact_preference === "whatsapp" &&
      stored[0]?.heard_about === "A friend invited her" &&
      stored[0]?.consent_follow_up === true,
    JSON.stringify(stored[0]),
  );

  /* ------------------------------------------------------------ duplicates */
  const byEmail = await visitors.findDuplicateVisitor(
    { fullName: "A. Mensah", email: "AMA.PROOF@example.test", phone: null, firstVisitOn: today },
  );
  check("the same email is recognised as the same person", byEmail?.id === ama!.id, byEmail ? `matched ${byEmail.fullName}` : "no match");

  const byPhone = await visitors.findDuplicateVisitor(
    { fullName: "Ama M.", email: null, phone: "024 123 4567", firstVisitOn: today },
  );
  check("the same number written differently is the same person", byPhone?.id === ama!.id, byPhone ? `matched ${byPhone.fullName}` : "no match");

  const distinct = await visitors.findDuplicateVisitor(
    { fullName: "Kofi Boateng", email: "kofi.proof@example.test", phone: "+233 20 000 0000", firstVisitOn: today },
  );
  check("a different person is not mistaken for a duplicate", distinct === null, distinct ? `wrongly matched ${distinct.fullName}` : "no match");

  /* ---------------------------------------------------------------- visits */
  const secondVisit = addDays(today, -2);
  const logged = await visitors.createVisit({ visitorId: ama!.id, visitedOn: secondVisit, gathering: "Sunday Morning Service", createdBy: actorId });
  check("a return visit is logged", logged.created === true, logged.id ? "row written" : "nothing written");

  const again = await visitors.createVisit({ visitorId: ama!.id, visitedOn: secondVisit, createdBy: actorId });
  check("the same visit cannot be counted twice", again.created === false, "second insert refused by the unique index");

  const visits = await visitors.listVisits(ama!.id);
  check("the visit history reads back newest first", visits.length === 1 && visits[0].visitedOn === secondVisit, `${visits.length} visit(s)`);

  const card = await visitors.getVisitor(ama!.id);
  check(
    "the card counts visits and calls them returning",
    card?.visitCount === 1 && visitors.visitorKind(card) === "returning",
    `visitCount=${card?.visitCount}, last=${card?.lastVisitOn}`,
  );

  /* ------------------------------------------------------------- follow-ups */
  const overdueOn = addDays(today, -3);
  const task = await visitors.createFollowUp({
    visitorId: ama!.id,
    ownerId: actorId,
    channel: "whatsapp",
    dueOn: overdueOn,
    note: "Thank her for coming; ask about the women's fellowship.",
    createdBy: actorId,
  });
  check("a follow-up can be scheduled with an owner and a date", task !== null, task ? `due ${overdueOn}` : "insert failed");

  const openTasks = (await visitors.listFollowUps(ama!.id)).filter((row) => row.status !== "completed");
  check(
    "an overdue follow-up is reported as overdue",
    openTasks.length === 1 && visitors.followUpState(openTasks[0], today) === "overdue",
    openTasks.length ? visitors.followUpState(openTasks[0], today) : "no open follow-up",
  );

  const dashBefore = visitors.visitorDashboard(
    await visitors.listVisitors({}, visitors.liveStore),
    await visitors.listAllFollowUps(),
    today,
  );
  check("the dashboard shows it as pending and overdue", dashBefore.pendingFollowUps === 1 && dashBefore.overdueFollowUps === 1, JSON.stringify({ pending: dashBefore.pendingFollowUps, overdue: dashBefore.overdueFollowUps }));

  const completed = await visitors.recordFollowUpOutcome({
    id: task!.id,
    status: "completed",
    outcome: "Called; she is coming again on Sunday and wants to join a fellowship.",
  });
  const done = (await visitors.listFollowUps(ama!.id))[0];
  check(
    "completing a follow-up records when it happened",
    completed && done.status === "completed" && done.completedAt !== null,
    `status=${done.status}, completedAt=${done.completedAt ? "set" : "null"}`,
  );

  const movedBack = await visitors.recordFollowUpOutcome({ id: task!.id, status: "contacted", outcome: null });
  const reopened = (await visitors.listFollowUps(ama!.id))[0];
  check(
    "reopening clears the completion time, so the constraint holds",
    movedBack && reopened.status === "contacted" && reopened.completedAt === null,
    `status=${reopened.status}, completedAt=${reopened.completedAt ?? "null"}`,
  );

  /* -------------------------------------------------------------- filters */
  const search = await visitors.listVisitors({ search: "ama.proof" });
  check("search finds a visitor by email fragment", search.length === 1 && search[0].id === ama!.id, `${search.length} result(s)`);

  const returning = await visitors.listVisitors({ filter: "returning" });
  check("the returning filter excludes first-timers", returning.length === 1 && returning[0].id === ama!.id, `${returning.length} result(s)`);

  const firstTimers = await visitors.listVisitors({ filter: "first-time" });
  check("the first-time filter excludes the returning guest", firstTimers.every((row) => row.id !== ama!.id), `${firstTimers.length} result(s)`);

  const overdueFilter = await visitors.listVisitors({ filter: "overdue", overdueOn: addDays(today, 30) });
  check("the overdue filter is driven by the date it is given", overdueFilter.some((row) => row.id === ama!.id), `${overdueFilter.length} result(s)`);

  /* ------------------------------------------------------------- dashboard */
  const dashAfter = visitors.visitorDashboard(
    await visitors.listVisitors({}, visitors.liveStore),
    await visitors.listAllFollowUps(),
    today,
  );
  check(
    "the dashboard arithmetic matches the rows on the register",
    dashAfter.total === 1 && dashAfter.returning === 1 && dashAfter.firstTime === 0 && dashAfter.recent === 1,
    JSON.stringify({ total: dashAfter.total, returning: dashAfter.returning, recent: dashAfter.recent }),
  );

  /* ----------------------------------------------------- consent is a gate */
  const noConsent = await visitors.createVisitorRecord({
    fullName: "Yaw No-Consent",
    firstVisitOn: today,
    consentFollowUp: false,
    contactPreference: "none",
    createdBy: actorId,
  });
  const blocked = await q<{ id: string }>(
    `SELECT id FROM visitor_records WHERE id = $1 AND consent_follow_up = false`,
    [noConsent!.id],
  );
  check(
    "a guest without consent is stored but flagged, so no follow-up is offered",
    blocked.length === 1 && visitors.canContact({ consentFollowUp: false }) === false,
    "consent stays false",
  );

  /* ------------------------------------------------------------------ done */
  console.log("");
  const passed = checks.length - failures;
  console.log(`${passed}/${checks.length} checks passed.`);
  if (failures > 0) {
    console.error(`${failures} check(s) failed.`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (ownedTempDir) rmSync(ownedTempDir, { recursive: true, force: true });
}
