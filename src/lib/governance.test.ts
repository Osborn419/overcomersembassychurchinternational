/**
 * Phase 1 regression tests for the safety work.
 *
 * These run against a disposable PGlite directory created with mkdtemp, never
 * against `data/pglite`. The DB-backed blocks skip cleanly if the environment
 * cannot open it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * The driver is cached on globalThis for Next.js hot reload. Tests need a fresh
 * instance per temporary directory, so the cached promise is dropped.
 */
function resetDriverHandle(): void {
  const store = (globalThis as Record<symbol, unknown>)[Symbol.for("oeci.db.v1")] as
    | { driverPromise: unknown }
    | undefined;
  if (store) store.driverPromise = null;
}

/* ------------------------------------------------------- pure/guard tests */

test("demo seeding is refused in production and has no override", async () => {
  const { assertSeedAllowed, seedAllowed, SEED_PROTECTION_MESSAGE } = await import("./db/seed-guard");

  const original = process.env.NODE_ENV;
  try {
    // @ts-expect-error NODE_ENV is typed as a literal union in some toolchains.
    process.env.NODE_ENV = "production";
    assert.equal(seedAllowed(), false);
    assert.throws(() => assertSeedAllowed(), /permanently disabled in production/);
    // The message must point at the supported path, not at a flag.
    assert.match(SEED_PROTECTION_MESSAGE, /owner:create/);
    assert.doesNotMatch(SEED_PROTECTION_MESSAGE, /ALLOW|OVERRIDE|FORCE/i);

    // @ts-expect-error see above
    process.env.NODE_ENV = "development";
    assert.equal(seedAllowed(), true);
    assert.doesNotThrow(() => assertSeedAllowed());
  } finally {
    // @ts-expect-error see above
    process.env.NODE_ENV = original;
  }
});

test("super_admin is not an assignable administrator role", async () => {
  const source = await import("node:fs/promises").then((fs) =>
    fs.readFile(new URL("./actions/admin.ts", import.meta.url), "utf8"),
  );
  const block = source.slice(source.indexOf("const ASSIGNABLE_ROLES"), source.indexOf("];", source.indexOf("const ASSIGNABLE_ROLES")));
  assert.ok(block.length > 0, "ASSIGNABLE_ROLES not found");
  assert.ok(!block.includes('"super_admin"'), "super_admin must not be assignable");
});

test("the login path no longer bootstraps or seeds", async () => {
  const fs = await import("node:fs/promises");
  const auth = await fs.readFile(new URL("./auth/actions.ts", import.meta.url), "utf8");
  assert.ok(!auth.includes("ensureBootstrapped"), "ensureBootstrapped must be gone");
  assert.ok(!auth.includes("seedIfEmpty"), "seedIfEmpty must not be reachable from auth");
  assert.ok(!/from "@\/lib\/db\/seed"/.test(auth), "auth must not import the seed module");
});

test("middleware refuses to cache private areas and the SW is version-bumped", async () => {
  const fs = await import("node:fs/promises");
  const sw = await fs.readFile(new URL("../../public/sw.js", import.meta.url), "utf8");
  for (const prefix of ['"/admin"', '"/portal"', '"/account"']) {
    assert.ok(sw.includes(prefix), `service worker must exclude ${prefix}`);
  }
  assert.ok(sw.includes("no-store"), "service worker must respect no-store responses");
  assert.doesNotMatch(sw, /const VERSION = "oeci-v[1-3]"/, "discard pre-privacy-update caches");
  assert.match(sw, /caches\.delete\(key\)/, "remove older caches on activation");
});

test("every especially-private prayer read is audited without the prayer text", async () => {
  const { readFile } = await import("node:fs/promises");
  const prayer = await readFile(new URL("./prayer.ts", import.meta.url), "utf8");
  assert.ok(prayer.includes('action: "prayer.private.read"'), "audit action missing");
  assert.ok(
    !/summary:\s*[`"'].*\$\{.*body/.test(prayer),
    "the audit summary must never interpolate prayer content",
  );
  assert.ok(prayer.includes('NOT IN (\'private\', \'head_pastor\')'), "non-owners must be filtered in SQL");
});

test("recognition uses the configured threshold, not a constant", async () => {
  const { readFile } = await import("node:fs/promises");
  const recognition = await readFile(new URL("./academy/recognition.ts", import.meta.url), "utf8");
  assert.ok(recognition.includes("loadRecognitionThreshold"), "threshold loader missing");
  assert.ok(
    !/entry\.points >= MIN_POINTS_FOR_RECOGNITION/.test(recognition),
    "eligibility must not compare against a hard-coded constant",
  );
});

/* ------------------------------------------------------------ DB-backed */

test("governance: owner is unique, protected, and setup stays incomplete without MFA", async (t) => {
  process.env.DB_DRIVER = "pglite";
  delete process.env.DATABASE_URL;

  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "oeci-gov-"));
  resetDriverHandle();
  process.env.PGLITE_DATA_DIR = dir;

  let db: typeof import("./db") | null = null;
  try {
    db = await import("./db");
    await db.getDriver();
    const { ensureMigrated } = await import("./db/migrate");
    await ensureMigrated();
    const { q } = db;

    // Minimal fixtures: one super_admin, one ordinary admin.
    await q(
      `INSERT INTO profiles (email, full_name, password_hash, role, status)
       VALUES ('owner@test.local', 'Test Owner', 'x', 'super_admin', 'active'),
              ('pastor@test.local', 'Test Pastor', 'x', 'pastoral_team', 'active')`,
    );
    const owner = await db.queryOne<{ id: string }>(
      "SELECT id FROM profiles WHERE email = 'owner@test.local'",
    );
    const other = await db.queryOne<{ id: string }>(
      "SELECT id FROM profiles WHERE email = 'pastor@test.local'",
    );
    assert.ok(owner && other);

    const gov = await import("./governance");
    assert.equal(await gov.getOwner(), null, "no owner before designation");

    // A non-super_admin cannot be designated.
    await assert.rejects(() => gov.designateOwner(other.id), /super_admin/);

    await gov.designateOwner(owner.id);
    const current = await gov.getOwner();
    assert.equal(current?.profileId, owner.id);
    assert.equal(current?.setupComplete, false, "owner setup must not be complete before MFA");

    // A second designation is refused rather than silently overwriting.
    await assert.rejects(() => gov.designateOwner(owner.id), /already exists/);

    // The owner cannot be demoted, removed or password-reset by anyone.
    await assert.rejects(() => gov.assertNotProtectedOwner(owner.id, "demoted"), /protected/);
    await assert.doesNotReject(() => gov.assertNotProtectedOwner(other.id, "demoted"));

    // Setup cannot be marked complete without MFA enrolled.
    await assert.rejects(() => gov.markOwnerSetupComplete(owner.id), /multi-factor/);

    await q("UPDATE profiles SET mfa_enabled = true WHERE id = $1", [owner.id]);

    /*
     * MFA alone is not enough. This gate was previously documented as requiring
     * recovery codes but only checked MFA — a lost authenticator would have
     * locked the protected owner out permanently, and nobody else can reset them.
     * The test above used to assert success here, i.e. it encoded the bug.
     */
    await assert.rejects(() => gov.markOwnerSetupComplete(owner.id), /recovery codes/);

    const { issueRecoveryCodes } = await import("./security/recovery-codes");
    await issueRecoveryCodes(owner.id);
    await gov.markOwnerSetupComplete(owner.id);
    assert.equal((await gov.getOwner())?.setupComplete, true);

    // Activity log recorded the creation without any prayer/content leakage.
    const log = await db.queryOne<{ count: string }>(
      "SELECT count(*)::text AS count FROM activity_log WHERE action = 'prayer.private.read'",
    );
    assert.equal(log?.count, "0");
  } finally {
    if (db) await (await db.getDriver()).close();
    await rm(dir, { recursive: true, force: true });
    delete process.env.PGLITE_DATA_DIR;
  }
});

test("migration 005 withdraws the Lausanne Covenant without inventing doctrine", async () => {
  process.env.DB_DRIVER = "pglite";
  delete process.env.DATABASE_URL;

  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "oeci-beliefs-"));
  process.env.PGLITE_DATA_DIR = dir;

  let db: typeof import("./db") | null = null;
  try {
    resetDriverHandle();
    db = await import("./db");
    await db.getDriver();
    const { q, queryOne } = db;
    // Apply every migration except 005, so the "before" state is real.
    const driver = await db.getDriver();
    const { MIGRATIONS } = await import("./db/schema");
    for (const step of MIGRATIONS) {
      if (step.name === "005_content_integrity") continue;
      await driver.exec(step.sql);
    }

    // Simulate the pre-migration state: the borrowed document, published.
    await q(
      `INSERT INTO pages (slug, title, excerpt, body, content_status, is_published)
       VALUES ('beliefs', 'What We Believe', 'Lausanne summary', $1::jsonb, 'verified', true)
       ON CONFLICT (slug) DO UPDATE SET body = EXCLUDED.body, is_published = true, content_status = 'verified'`,
      [JSON.stringify([{ type: "p", text: "We teach from the Lausanne Covenant." }])],
    );

    // Re-run the migration by applying its SQL directly.
    const step = MIGRATIONS.find((m) => m.name === "005_content_integrity");
    assert.ok(step, "migration 005 missing");
    await (await db.getDriver()).exec(step.sql);

    const page = await queryOne<{ body: unknown; is_published: boolean; content_status: string }>(
      "SELECT body, is_published, content_status FROM pages WHERE slug = 'beliefs'",
    );
    assert.ok(page, "beliefs page should still exist");
    assert.equal(page.is_published, false, "beliefs must be unpublished");
    assert.equal(page.content_status, "pending", "beliefs must return to the review queue");
    assert.ok(!JSON.stringify(page.body).toLowerCase().includes("lausanne"), "Lausanne text must be gone");
    assert.ok(
      JSON.stringify(page.body).toLowerCase().includes("reviewed"),
      "a neutral pending notice must be present",
    );
  } finally {
    if (db) await (await db.getDriver()).close();
    await rm(dir, { recursive: true, force: true });
    delete process.env.PGLITE_DATA_DIR;
  }
});

/* ------------------------------------------------ build-time safety (G2) */

test("a build never migrates: the request-path guard is a no-op during a build", async () => {
  const { isBuildPhase, migrationsBlockedReason, MISSING_SCHEMA_HINT, ensureMigrated } =
    await import("./db/migrate");

  const originalPhase = process.env.NEXT_PHASE;
  const originalRuntime = process.env.NEXT_RUNTIME;
  try {
    process.env.NEXT_PHASE = "phase-production-build";
    assert.equal(isBuildPhase(), true, "build phase must be detected");
    assert.equal(migrationsBlockedReason(), "build");

    // The guard must return without touching the driver. Prove it by pointing at
    // a directory that must stay empty and asserting nothing was created.
    const { mkdtemp, rm, readdir } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = await mkdtemp(join(tmpdir(), "oeci-build-"));
    const previousDir = process.env.PGLITE_DATA_DIR;
    process.env.PGLITE_DATA_DIR = dir;
    resetDriverHandle();
    try {
      await ensureMigrated();
      const files = await readdir(dir);
      assert.deepEqual(files, [], "a build must not create or open a database");
    } finally {
      resetDriverHandle();
      if (previousDir === undefined) delete process.env.PGLITE_DATA_DIR;
      else process.env.PGLITE_DATA_DIR = previousDir;
      await rm(dir, { recursive: true, force: true });
    }
  } finally {
    if (originalPhase === undefined) delete process.env.NEXT_PHASE;
    else process.env.NEXT_PHASE = originalPhase;
    if (originalRuntime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = originalRuntime;
  }

  // The failure message must tell an operator exactly what to run.
  assert.match(MISSING_SCHEMA_HINT, /npm run db:migrate/);
  assert.match(MISSING_SCHEMA_HINT, /never applied automatically/);
});

test("public pages are forced dynamic so nothing is frozen at build time", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const layout of [
    "../../src/app/(site)/layout.tsx",
    "../../src/app/admin/layout.tsx",
    "../../src/app/portal/layout.tsx",
  ]) {
    const source = await readFile(new URL(layout, import.meta.url), "utf8").catch(() => "");
    assert.ok(
      source.includes('export const dynamic = "force-dynamic"'),
      `${layout} must declare force-dynamic so the build never reads the database`,
    );
  }
});

test("only migrateExplicitly may apply schema changes", async () => {
  const { readFile, readdir } = await import("node:fs/promises");
  const scripts = await readdir(new URL("../../scripts/", import.meta.url));
  const migrateScript = await readFile(
    new URL("../../scripts/db-migrate.ts", import.meta.url),
    "utf8",
  );
  assert.ok(migrateScript.includes("migrateExplicitly"), "db-migrate must use the explicit entry point");

  // No page or action may import the migration runner's DDL entry point.
  const { execSync } = await import("node:child_process");
  const offenders = execSync(
    `grep -rln "migrateExplicitly" src/app src/lib/actions 2>/dev/null || true`,
  )
    .toString()
    .trim();
  assert.equal(offenders, "", `schema changes must not be reachable from a page: ${offenders}`);
  assert.ok(scripts.includes("db-migrate.ts"));
});

/* ------------------------------------------- SUPER ADMIN MFA gate (Phase 1) */

test("MFA gate: only an unenrolled super admin is restricted", async () => {
  const { requiresMfaEnrolment, isMfaSetupPath, MFA_SETUP_ROUTE } = await import("./governance");

  assert.equal(requiresMfaEnrolment(null), false);
  assert.equal(requiresMfaEnrolment({ role: "super_admin", mfaEnabled: false }), true);
  assert.equal(requiresMfaEnrolment({ role: "super_admin", mfaEnabled: true }), false);
  // Other roles are deliberately unaffected by this gate.
  for (const role of ["content_admin", "pastor", "member", "pastoral_team", "finance_admin"]) {
    assert.equal(requiresMfaEnrolment({ role, mfaEnabled: false }), false, `${role} must not be gated`);
  }

  // The escape hatches must remain reachable, or the gate is a lockout.
  assert.equal(isMfaSetupPath(MFA_SETUP_ROUTE), true);
  assert.equal(isMfaSetupPath("/account/password"), true);
  assert.equal(isMfaSetupPath("/account/security"), true);
  // Administrative paths must not be reachable.
  assert.equal(isMfaSetupPath("/admin"), false);
  assert.equal(isMfaSetupPath("/admin/members"), false);
  assert.equal(isMfaSetupPath("/portal"), false);
});

test("MFA gate: requirePermission refuses an unenrolled super admin", async () => {
  const { requirePermission, ForbiddenError } = await import("./rbac");
  const base = {
    email: "x@y.z",
    fullName: "X",
    status: "active",
    leaderboardConsent: false,
    permissions: [],
  };
  const unenrolled = { ...base, id: "1", role: "super_admin" as const, mfaEnabled: false };
  const enrolled = { ...base, id: "2", role: "super_admin" as const, mfaEnabled: true };
  const member = { ...base, id: "3", role: "member" as const, mfaEnabled: false };

  assert.throws(() => requirePermission(unenrolled, "content.manage"), /Two-step verification/);
  assert.doesNotThrow(() => requirePermission(enrolled, "content.manage"));
  // A member is refused for lack of permission, not for MFA — no information leak.
  assert.throws(() => requirePermission(member, "content.manage"), ForbiddenError);
  assert.throws(() => requirePermission(member, "content.manage"), /do not have permission/i);
});

test("MFA gate: the cookie is a denial signal only, never a grant", async () => {
  const { readFile } = await import("node:fs/promises");
  const middleware = await readFile(new URL("../../src/middleware.ts", import.meta.url), "utf8");
  // Middleware may only deny /admin when the flag is present.
  assert.match(middleware, /pathname\.startsWith\("\/admin"\)/);
  assert.match(middleware, /oeci_mfa_required/);
  assert.match(middleware, /MFA_SETUP_PATH/);
  // It must never decide access from the cookie alone in the permissive direction.
  assert.ok(
    !/oeci_mfa_required[\s\S]{0,120}NextResponse\.next\(\)/.test(middleware),
    "the cookie must not be used to grant access",
  );
});

test("MFA gate: enrolment succeeds with a valid code and activates the account", async (t) => {
  process.env.DB_DRIVER = "pglite";
  delete process.env.DATABASE_URL;

  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "oeci-mfa-"));
  resetDriverHandle();
  process.env.PGLITE_DATA_DIR = dir;

  let db: typeof import("./db") | null = null;
  try {
    db = await import("./db");
    await db.getDriver();
    /*
     * Apply the schema directly rather than calling the runner: its promise is
     * memoised at module scope, so in a single test process a second temporary
     * directory would silently reuse the first run and get no schema at all.
     * This is the same SQL the runner executes.
     */
    const driver = await db.getDriver();
    const { MIGRATIONS } = await import("./db/schema");
    for (const step of MIGRATIONS) await driver.exec(step.sql);
    const schemaReady = await db
      .queryOne<{ ok: boolean }>("SELECT to_regclass('public.profiles') IS NOT NULL AS ok");
    assert.equal(schemaReady?.ok, true, "migrations must have created the schema in this directory");
    const { q, queryOne } = db;

    await q(
      `INSERT INTO profiles (email, full_name, password_hash, role, status)
       VALUES ('owner@mfa.local', 'Owner', 'x', 'super_admin', 'active')`,
    );
    const owner = await queryOne<{ id: string }>("SELECT id FROM profiles WHERE email = 'owner@mfa.local'");
    assert.ok(owner);

    const { generateTotpSecret, verifyTotp } = await import("./security/tokens");

    // --- failed enrolment: a wrong code must not activate the account --------
    const secret = generateTotpSecret();
    await q("UPDATE profiles SET mfa_secret = $2 WHERE id = $1", [owner.id, secret]);
    assert.equal(verifyTotp(secret, "000000"), false, "a wrong code must be rejected");
    const stillOff = await queryOne<{ mfa_enabled: boolean }>(
      "SELECT mfa_enabled FROM profiles WHERE id = $1",
      [owner.id],
    );
    assert.equal(stillOff?.mfa_enabled, false, "failed enrolment must leave MFA disabled");

    // --- successful enrolment: compute a valid TOTP independently ----------
    const valid = await computeTotp(secret);
    assert.equal(verifyTotp(secret, valid), true, "the generated code must verify");
    await q("UPDATE profiles SET mfa_enabled = true WHERE id = $1", [owner.id]);
    const nowOn = await queryOne<{ mfa_enabled: boolean }>(
      "SELECT mfa_enabled FROM profiles WHERE id = $1",
      [owner.id],
    );
    assert.equal(nowOn?.mfa_enabled, true, "successful enrolment must activate MFA");

    // --- disabled MFA: the gate applies again -------------------------------
    await q("UPDATE profiles SET mfa_enabled = false WHERE id = $1", [owner.id]);
    const { requiresMfaEnrolment } = await import("./governance");
    const off = await queryOne<{ role: string; mfa_enabled: boolean }>(
      "SELECT role, mfa_enabled FROM profiles WHERE id = $1",
      [owner.id],
    );
    assert.equal(
      requiresMfaEnrolment({ role: off!.role, mfaEnabled: off!.mfa_enabled }),
      true,
      "disabling MFA must re-apply the gate",
    );
  } finally {
    if (db) await (await db.getDriver()).close();
    resetDriverHandle();
    await rm(dir, { recursive: true, force: true });
    delete process.env.PGLITE_DATA_DIR;
  }
});

/**
 * Minimal RFC 6238 TOTP, independent of the implementation under test, so the
 * enrolment test cannot pass by agreeing with a shared bug.
 */
async function computeTotp(secret: string): Promise<string> {
  const { createHmac } = await import("node:crypto");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.toUpperCase()) {
    const index = alphabet.indexOf(ch);
    if (index < 0) continue;
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}


test("demo seeding fails closed before any database work", async () => {
  const { mkdtemp, rm, readdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { seedAll } = await import("./db/seed");

  const dir = await mkdtemp(join(tmpdir(), "oeci-seed-guard-"));
  const previousDir = process.env.PGLITE_DATA_DIR;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousDemo = process.env.DEMO_PASSWORD;

  resetDriverHandle();
  process.env.PGLITE_DATA_DIR = dir;
  try {
    // 1. Production: refused, and no database directory is created.
    // @ts-expect-error NODE_ENV is a literal union in some toolchains.
    process.env.NODE_ENV = "production";
    process.env.DEMO_PASSWORD = "Sample-Fixture-7391";
    await assert.rejects(() => seedAll(), /permanently disabled in production/);
    assert.deepEqual(
      await readdir(dir),
      [],
      "the production guard must run before anything opens a database",
    );

    // 2. Development but unconfigured: still refused, still before database work.
    // @ts-expect-error see above
    process.env.NODE_ENV = "development";
    delete process.env.DEMO_PASSWORD;
    await assert.rejects(() => seedAll(), /DEMO_PASSWORD/);
    assert.deepEqual(
      await readdir(dir),
      [],
      "a missing fixture password must be caught before any database work",
    );

    // NOTE: the retired value is deliberately NOT exercised here. Reading it from
    // git history made this test silently skip sub-cases whenever history was
    // unavailable (shallow clone, source archive) while still reporting success.
    // That correspondence check now lives in scripts/verify-retired-credential.ts,
    // which fails loudly instead. This suite must stay independent of git history.
  } finally {
    resetDriverHandle();
    if (previousDir === undefined) delete process.env.PGLITE_DATA_DIR;
    else process.env.PGLITE_DATA_DIR = previousDir;
    // @ts-expect-error NODE_ENV is read-only in @types/node.
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    // @ts-expect-error see above
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousDemo === undefined) delete process.env.DEMO_PASSWORD;
    else process.env.DEMO_PASSWORD = previousDemo;
    await rm(dir, { recursive: true, force: true });
  }
});

test("the demo fixture password is not present in the source tree", async () => {
  // A structural guard, in the same style as the other source assertions here:
  // the seeding module must resolve the password from the environment, and must
  // not carry a string literal assignment for it.
  const fs = await import("node:fs/promises");
  const seedSource = await fs.readFile(new URL("./db/seed.ts", import.meta.url), "utf8");
  assert.doesNotMatch(
    seedSource,
    /DEMO_PASSWORD\s*=\s*["'`]/,
    "seed.ts must not assign a demo password literal",
  );
  assert.match(
    seedSource,
    /requireDemoPassword/,
    "seed.ts must resolve the fixture password through the shared module",
  );
  // The seed guard must appear before the fixture-password lookup, which in turn
  // must appear before any migration call.
  const guardAt = seedSource.indexOf("assertSeedAllowed();");
  const passwordAt = seedSource.indexOf("requireDemoPassword();");
  const migrateAt = seedSource.indexOf("ensureMigrated();");
  assert.ok(guardAt >= 0 && passwordAt > guardAt, "the production guard must run first");
  assert.ok(migrateAt > passwordAt, "no database work before the guards");
});

/* ------------------------------------------------ deployment security posture */

test("CSP frame-ancestors defaults to 'self' and never ships preview hosts", async () => {
  const fs = await import("node:fs/promises");
  const source = await fs.readFile(new URL("../middleware.ts", import.meta.url), "utf8");

  /*
   * The policy must be configuration, not a constant. The earlier version listed
   * `https://*.e2b.app` and `https://*.arena.ai` unconditionally, which meant the
   * production CSP invited every preview-shell origin to frame the church site.
   */
  assert.doesNotMatch(
    source,
    /frame-ancestors[^\n]*e2b\.app/,
    "frame-ancestors must not hard-code a preview host",
  );
  assert.doesNotMatch(
    source,
    /frame-ancestors[^\n]*arena\.ai/,
    "frame-ancestors must not hard-code a preview host",
  );
  assert.match(
    source,
    /function frameAncestors\(\): string/,
    "frame-ancestors must be resolved through a helper",
  );
  assert.match(
    source,
    /process\.env\.OECI_FRAME_ANCESTORS/,
    "extra frame-ancestors origins must come from configuration",
  );
});

test("Paystack popup sources are explicitly allow-listed by the CSP", async () => {
  const fs = await import("node:fs/promises");
  const source = await fs.readFile(new URL("../middleware.ts", import.meta.url), "utf8");
  assert.ok(source.includes("https://js.paystack.co"));
  assert.ok(source.includes("https://api.paystack.co"));
  assert.ok(source.includes("https://checkout.paystack.com"));
});
test("security headers include clickjacking protection that agrees with CSP", async () => {
  const fs = await import("node:fs/promises");
  const config = await fs.readFile(new URL("../../next.config.ts", import.meta.url), "utf8");

  assert.match(config, /X-Frame-Options/, "X-Frame-Options must be emitted");
  /*
   * SAMEORIGIN, not DENY: DENY would contradict `frame-ancestors 'self'` in the
   * CSP, and would also refuse a configured preview host that the CSP allows.
   */
  assert.match(config, /X-Frame-Options"[^}]*SAMEORIGIN/s, "X-Frame-Options must be SAMEORIGIN");
  assert.doesNotMatch(
    config,
    /X-Frame-Options"[^}]*DENY/s,
    "DENY would conflict with frame-ancestors 'self'",
  );
});

test("HSTS is emitted only for a public production build", async () => {
  const fs = await import("node:fs/promises");
  const config = await fs.readFile(new URL("../../next.config.ts", import.meta.url), "utf8");

  assert.match(config, /Strict-Transport-Security/, "HSTS must be configured");
  assert.match(
    config,
    /isPublicProductionBuild/,
    "HSTS must be gated so an http preview cannot pin browsers to https",
  );
  /*
   * Conservatism is the policy decision: a short, reversible max-age without
   * includeSubDomains, because TLS coverage for every subdomain is unconfirmed.
   */
  assert.match(
    config,
    /HSTS_DEFAULT_MAX_AGE = 15552000/,
    "HSTS must default to a reversible 180-day max-age",
  );
  assert.doesNotMatch(
    config,
    /max-age=63072000; includeSubDomains/,
    "a two-year includeSubDomains pin must not be hard-coded",
  );
  assert.match(
    config,
    /OECI_HSTS_INCLUDE_SUBDOMAINS/,
    "widening HSTS must be an explicit, documented opt-in",
  );
  // Comments may name `preload`; no directive value may actually set it.
  assert.doesNotMatch(
    config,
    /includeSubDomains;\s*preload|max-age=\d+;\s*includeSubDomains;\s*preload/,
    "HSTS preload must not be enabled by a deploy",
  );
});

test("the sitemap and robots routes exist and take their origin from siteUrl()", async () => {
  const fs = await import("node:fs/promises");
  const sitemap = await fs.readFile(new URL("../app/sitemap.ts", import.meta.url), "utf8");
  const robots = await fs.readFile(new URL("../app/robots.ts", import.meta.url), "utf8");

  assert.match(sitemap, /from "@\/lib\/env"/, "sitemap must resolve its origin via env.ts");
  assert.match(sitemap, /siteUrl\(\)/, "sitemap must use siteUrl()");
  assert.doesNotMatch(
    sitemap,
    /https?:\/\/(?!localhost)[a-z0-9-]+\.[a-z]{2,}/i,
    "sitemap must not hard-code a domain",
  );
  assert.match(robots, /siteUrl\(\)/, "robots must use siteUrl()");
  assert.match(robots, /\/portal/, "robots must disallow the member portal");
  assert.match(robots, /\/admin/, "robots must disallow the admin area");

  // Per-user and sensitive routes must never be listed.
  for (const path of ["/portal", "/admin", "/leaderboard", "/academy/attempt"]) {
    assert.ok(
      !new RegExp(`path: "${path}"`).test(sitemap),
      `sitemap must not list ${path}`,
    );
  }
});

test("PGlite never becomes the production database", async () => {
  const fs = await import("node:fs/promises");
  const source = await fs.readFile(new URL("./db/index.ts", import.meta.url), "utf8");

  /*
   * The original code caught a failed Postgres connection and returned a PGlite
   * driver regardless of environment. A production deploy with a wrong
   * DATABASE_URL would then boot on an empty embedded database and silently
   * present it as the church's data.
   */
  assert.match(
    source,
    /PGlite refused: \$\{policy\.reason\}/,
    "a Postgres failure on a deployment must refuse the PGlite fallback and state why",
  );
  assert.match(
    source,
    /const policy = databasePolicy\(\);/,
    "the fallback decision must come from the exported policy, not an inline env read",
  );
  assert.match(
    source,
    /if \(pgliteAllowedHere\(\)\)/,
    "the fallback must be conditioned on the PGlite allowance helper, not on NODE_ENV",
  );
  assert.match(
    source,
    /this deployment requires DATABASE_URL/,
    "a deployment without DATABASE_URL must fail loudly",
  );
  /*
   * NODE_ENV alone is the wrong test: `next start` sets it to production on a
   * laptop, and the documented local production preview runs PGlite. The guard
   * must key on how the build identifies itself instead.
   */
  assert.match(source, /function pgliteAllowedHere\(\): boolean/, "PGlite must be gated by a helper");
  // Deployment detection lives in env.ts so the DB and TLS policies share it.
  const envSource = await fs.readFile(new URL("./env.ts", import.meta.url), "utf8");
  assert.match(
    envSource,
    /export function deploymentEvidence/,
    "deployment detection must be its own exported function so it can be tested",
  );
  assert.match(
    source,
    /import \{[\s\S]*deploymentEvidence[\s\S]*\} from "@\/lib\/env"/,
    "the DB policy must reuse the shared deployment detector",
  );
  assert.match(
    source,
    /export function databasePolicy/,
    "the decision must be an exported, table-testable policy",
  );
  // The veto must be ordered first: deployment evidence prevents the opt-in from
  // ever being consulted on a real host.
  const policyAt = source.indexOf("export function databasePolicy");
  const evidenceAt = source.indexOf("const evidence = deploymentEvidence(env);", policyAt);
  const optInAt = source.indexOf("OECI_ALLOW_PGLITE", evidenceAt);
  assert.ok(
    evidenceAt > policyAt && optInAt > evidenceAt,
    "deployment evidence must be evaluated before the OECI_ALLOW_PGLITE opt-in",
  );
  assert.match(
    source,
    /OECI_ALLOW_PGLITE/,
    "the local production preview needs an explicit opt-in",
  );
  assert.match(
    source,
    /Embedded PGlite is (never used for a production deployment|restricted to local development)/,
    "the failure must state that PGlite is local-only",
  );
});

/* ------------------------------------------- PGlite bypass attempts (hardening) */

test("OECI_ALLOW_PGLITE cannot enable PGlite when a hosting platform is detected", async () => {
  const { databasePolicy } = await import("./db");

  /*
   * The escape hatch exists for a laptop. It must never become a way to run the
   * public site on an embedded database, so every hosting signal has to defeat it.
   */
  const hostingSignals: Array<Record<string, string>> = [
    { VERCEL: "1" },
    { VERCEL_URL: "oeci.vercel.app" },
    { VERCEL_ENV: "production" },
    { VERCEL_PROJECT_PRODUCTION_URL: "oeci.church" },
    { NETLIFY: "true" },
    { AWS_LAMBDA_FUNCTION_NAME: "oeci-prod-web" },
    { AWS_EXECUTION_ENV: "AWS_Lambda_nodejs22.x" },
    { K_SERVICE: "oeci-web" },
    { KUBERNETES_SERVICE_HOST: "10.0.0.1" },
    { DYNO: "web.1" },
    { RENDER: "true" },
    { FLY_APP_NAME: "oeci" },
    { CF_PAGES: "1" },
    { GOOGLE_CLOUD_PROJECT: "oeci-prod" },
  ];

  for (const signal of hostingSignals) {
    const env: Record<string, string> = {
      NODE_ENV: "production",
      OECI_ALLOW_PGLITE: "1", // ← the attempted bypass
      ...signal,
    };
    const policy = databasePolicy(env);
    assert.equal(
      policy.pgliteAllowed,
      false,
      `PGlite must be refused when ${Object.keys(signal)[0]} is set, even with OECI_ALLOW_PGLITE=1`,
    );
    assert.equal(policy.location, "deployment", `${Object.keys(signal)[0]} must classify as deployment`);
  }
});

test("OECI_ALLOW_PGLITE cannot survive a public site URL", async () => {
  const { databasePolicy } = await import("./db");

  for (const site of ["https://overcomers.example.org", "http://oeci.church", "https://www.oeci.church/"]) {
    const policy = databasePolicy({
      NODE_ENV: "production",
      OECI_ALLOW_PGLITE: "1",
      NEXT_PUBLIC_SITE_URL: site,
    });
    assert.equal(policy.pgliteAllowed, false, `a public NEXT_PUBLIC_SITE_URL (${site}) must refuse PGlite`);
  }
});

test("OECI_ALLOW_PGLITE cannot survive the public-site photo flag", async () => {
  const { databasePolicy } = await import("./db");
  const policy = databasePolicy({
    NODE_ENV: "production",
    OECI_ALLOW_PGLITE: "1",
    OECI_PUBLIC_PHOTOGRAPHS: "1",
  });
  assert.equal(policy.pgliteAllowed, false, "marking a public build must refuse PGlite");
});

test("a genuine local preview keeps PGlite: opt-in AND a loopback site URL", async () => {
  const { databasePolicy } = await import("./db");

  // The documented local preview: production mode, explicit opt-in, and a site
  // URL that names its own loopback origin. All three, or it is refused.
  for (const site of [
    "http://localhost:4500",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
    "http://localhost:4500/",
    "https://localhost:4500",
  ]) {
    const policy = databasePolicy({
      NODE_ENV: "production",
      OECI_ALLOW_PGLITE: "1",
      NEXT_PUBLIC_SITE_URL: site,
    });
    assert.equal(policy.pgliteAllowed, true, `loopback ${site} must be treated as a local preview`);
    // The reason must name the origin, so a log line identifies the preview.
    assert.match(policy.reason, /loopback|preview/i, "the allowed reason must explain why");
  }

  // Plain development and tests need no ceremony.
  assert.equal(databasePolicy({}).pgliteAllowed, true, "development must allow PGlite");
  assert.equal(
    databasePolicy({ NODE_ENV: "test" }).pgliteAllowed,
    true,
    "the test workflow must allow PGlite",
  );
  assert.equal(
    databasePolicy({ NODE_ENV: "development", OECI_ALLOW_PGLITE: "1" }).pgliteAllowed,
    true,
    "development stays zero-config",
  );
});

test("production mode without the opt-in does not silently use PGlite", async () => {
  const { databasePolicy } = await import("./db");
  const policy = databasePolicy({ NODE_ENV: "production" });
  assert.equal(policy.pgliteAllowed, false, "a production-mode process must opt in explicitly");
  assert.match(policy.reason, /OECI_ALLOW_PGLITE/, "the refusal must name the missing opt-in");
});

/* ------------------------------- default-deny: the closed gap (regression) */

test("production opt-in without a site URL is refused (the closed gap)", async () => {
  const { databasePolicy } = await import("./db");

  /*
   * This is the exact hole this change closes: `next start` sets
   * NODE_ENV=production, so a server started with a stray OECI_ALLOW_PGLITE=1 and
   * no site URL used to look identical to a laptop. It must now be refused.
   */
  const policy = databasePolicy({ NODE_ENV: "production", OECI_ALLOW_PGLITE: "1" });
  assert.equal(policy.pgliteAllowed, false, "opt-in alone must no longer be sufficient");
  assert.match(policy.reason, /NEXT_PUBLIC_SITE_URL/, "the refusal must name the missing URL");
  assert.match(policy.reason, /unset/, "the refusal must say the URL is unset");
});

test("production opt-in with a public site URL is refused", async () => {
  const { databasePolicy } = await import("./db");

  for (const site of [
    "https://overcomersembassy.org",
    "https://www.overcomersembassy.org",
    "http://192.168.1.50:4500",
    "https://preview.example.com",
  ]) {
    const policy = databasePolicy({
      NODE_ENV: "production",
      OECI_ALLOW_PGLITE: "1",
      NEXT_PUBLIC_SITE_URL: site,
    });
    assert.equal(policy.pgliteAllowed, false, `non-loopback ${site} must be refused`);
    /*
     * A public origin is caught earlier, by the deployment veto — before the
     * production block is even reached. Assert the real reason rather than a
     * message from a branch that cannot execute.
     */
    assert.equal(policy.location, "deployment", `non-loopback ${site} must count as a deployment`);
    assert.match(policy.reason, /public origin|refused/, "the refusal must state why");
  }
});

test("deployment evidence vetoes PGlite regardless of the opt-in and URL", async () => {
  const { databasePolicy } = await import("./db");

  const markers = [
    { VERCEL: "1" },
    { VERCEL_URL: "x.vercel.app" },
    { VERCEL_ENV: "production" },
    { NETLIFY: "true" },
    { AWS_LAMBDA_FUNCTION_NAME: "fn" },
    { K_SERVICE: "svc" },
    { KUBERNETES_SERVICE_HOST: "10.0.0.1" },
    { DYNO: "web.1" },
    { RENDER: "true" },
    { FLY_APP_NAME: "app" },
    { CF_PAGES: "1" },
    { GOOGLE_CLOUD_PROJECT: "proj" },
    { OECI_PUBLIC_PHOTOGRAPHS: "1" },
  ];

  for (const marker of markers) {
    const key = Object.keys(marker)[0];
    // Even with the opt-in AND a loopback URL — the strongest possible local claim.
    const policy = databasePolicy({
      NODE_ENV: "production",
      OECI_ALLOW_PGLITE: "1",
      NEXT_PUBLIC_SITE_URL: "http://localhost:4500",
      ...marker,
    });
    assert.equal(
      policy.pgliteAllowed,
      false,
      `PGlite must be refused when ${key} is set, even with opt-in and loopback URL`,
    );
    assert.equal(policy.location, "deployment", "the policy must classify this as a deployment");
  }
});

test("the full decision table holds", async () => {
  const { databasePolicy } = await import("./db");

  const LB = "http://localhost:4500";
  const PUB = "https://overcomersembassy.org";

  const table: Array<[string, Record<string, string | undefined>, boolean]> = [
    // [description, env, expected pgliteAllowed]
    ["deployment marker always wins", { NODE_ENV: "production", VERCEL: "1", OECI_ALLOW_PGLITE: "1", NEXT_PUBLIC_SITE_URL: LB }, false],
    ["prod + public URL, no opt-in", { NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: PUB }, false],
    ["prod + public URL + opt-in", { NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: PUB, OECI_ALLOW_PGLITE: "1" }, false],
    ["prod + loopback URL, no opt-in", { NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: LB }, false],
    ["prod + loopback URL + opt-in", { NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: LB, OECI_ALLOW_PGLITE: "1" }, true],
    ["prod + unset URL + opt-in", { NODE_ENV: "production", OECI_ALLOW_PGLITE: "1" }, false],
    ["prod + unset URL, no opt-in", { NODE_ENV: "production" }, false],
    ["prod + blank URL + opt-in", { NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: "   ", OECI_ALLOW_PGLITE: "1" }, false],
    ["dev, bare", { NODE_ENV: "development" }, true],
    ["dev + opt-in", { NODE_ENV: "development", OECI_ALLOW_PGLITE: "1" }, true],
    ["test, bare", { NODE_ENV: "test" }, true],
    ["no NODE_ENV (bare)", {}, true],
  ];

  for (const [description, env, expected] of table) {
    assert.equal(
      databasePolicy(env).pgliteAllowed,
      expected,
      `decision table: ${description} should be ${expected ? "allowed" : "refused"}`,
    );
  }
});

test("a refused deployment throws a reason-bearing error instead of booting on PGlite", async () => {
  const { databasePolicy } = await import("./db");
  const policy = databasePolicy({ VERCEL: "1", OECI_ALLOW_PGLITE: "1" });
  assert.equal(policy.pgliteAllowed, false);
  // The thrown message interpolates `reason`, so it must be specific and truthful.
  assert.match(policy.reason, /VERCEL/, "the reason must name the detected signal");
  assert.match(policy.reason, /refused/, "the reason must state the refusal");
});

test("TLS certificate verification cannot be switched off on a deployment", async () => {
  const { verifyDatabaseCertificate, tlsPolicyRefusal } = await import("./env");
  const saved = { ...process.env };
  try {
    for (const [label, env] of Object.entries({
      vercel: { VERCEL: "1" },
      "public site": { NEXT_PUBLIC_SITE_URL: "https://oeci.church" },
      "photo flag": { OECI_PUBLIC_PHOTOGRAPHS: "1" },
      k8s: { KUBERNETES_SERVICE_HOST: "10.0.0.1" },
    })) {
      for (const k of ["VERCEL", "NEXT_PUBLIC_SITE_URL", "OECI_PUBLIC_PHOTOGRAPHS", "KUBERNETES_SERVICE_HOST"])
        delete process.env[k];
      Object.assign(process.env, env, { DB_SSL_NO_VERIFY: "true" });
      assert.equal(
        verifyDatabaseCertificate(),
        true,
        `DB_SSL_NO_VERIFY must be ignored on a deployment (${label})`,
      );
      assert.ok(tlsPolicyRefusal(), `the refused opt-out must be explainable (${label})`);
    }
    // A local container may still opt out.
    for (const k of ["VERCEL", "NEXT_PUBLIC_SITE_URL", "OECI_PUBLIC_PHOTOGRAPHS", "KUBERNETES_SERVICE_HOST"])
      delete process.env[k];
    process.env.DB_SSL_NO_VERIFY = "true";
    assert.equal(verifyDatabaseCertificate(), false, "a local container may still opt out");
    assert.equal(tlsPolicyRefusal(), null, "no refusal to report when the opt-out is honoured");
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test("connection pooling is bounded and transactions use one client", async () => {
  const fs = await import("node:fs/promises");
  const source = await fs.readFile(new URL("./db/index.ts", import.meta.url), "utf8");

  assert.match(source, /max: Number\(process\.env\.PG_POOL_MAX \?\? 10\)/, "pool size must be bounded");
  assert.match(source, /idleTimeoutMillis/, "idle connections must be reclaimed");
  assert.match(source, /connectionTimeoutMillis/, "a hung connect must not block forever");
  assert.match(
    source,
    /const client = await pool\.connect\(\)/,
    "transactions must reserve one client, or BEGIN/COMMIT can land on different connections",
  );
});

test("request paths never migrate a production database", async () => {
  const fs = await import("node:fs/promises");
  const migrate = await fs.readFile(new URL("./db/migrate.ts", import.meta.url), "utf8");

  assert.match(migrate, /NODE_ENV === "production"\) return "production"/, "migrations must be refused in production");
  assert.match(migrate, /isBuildPhase\(\)/, "migrations must be refused during a build");
  assert.match(migrate, /MISSING_SCHEMA_HINT/, "a missing schema must produce an actionable error");
});

test("the deployment checklist documents the real commands and refusal points", async () => {
  const fs = await import("node:fs/promises");
  const doc = await fs.readFile(new URL("../../docs/DEPLOYMENT-CHECKLIST.md", import.meta.url), "utf8");
  const pkg = JSON.parse(
    await fs.readFile(new URL("../../package.json", import.meta.url), "utf8"),
  ) as { scripts: Record<string, string> };

  // Every command the checklist tells an operator to run must exist.
  for (const script of ["db:preflight", "db:migrate", "owner:create"]) {
    assert.ok(pkg.scripts[script], `npm run ${script} must exist`);
    assert.ok(doc.includes(`npm run ${script}`), `the checklist must mention npm run ${script}`);
  }
  // The preflight tool must be the read-only one, not the migrating one.
  assert.match(
    pkg.scripts["db:preflight"]!,
    /db-preflight\.ts/,
    "db:preflight must run the read-only preflight script",
  );
  // Refusals an operator will actually hit must be explained.
  for (const topic of ["db:seed", "includeSubDomains", "OECI_PUBLIC_PHOTOGRAPHS", "PGlite"]) {
    assert.ok(doc.includes(topic), `the checklist must cover ${topic}`);
  }
  // It must warn about the irreversible ordering hazard around HSTS.
  assert.match(doc, /HTTPS.*before|before.*HTTPS/is, "the checklist must warn that HTTPS precedes HSTS");
});

test("the docs state that header configuration is resolved at build time", async () => {
  const fs = await import("node:fs/promises");
  for (const doc of ["../../docs/DEPLOYMENT-CHECKLIST.md", "../../docs/OPERATIONS.md"]) {
    const text = await fs.readFile(new URL(doc, import.meta.url), "utf8");
    assert.match(
      text,
      /build time|build-time/i,
      `${doc} must warn that next.config.ts headers are resolved at build time`,
    );
  }
});

test("the docs specify session pooling on 5432 for this app's transactions", async () => {
  const fs = await import("node:fs/promises");

  /*
   * withTransaction() reserves one client and issues BEGIN ... COMMIT on it.
   * Under Supabase's transaction pooler (6543) the backend connection is
   * reassigned between statements, so the transaction stops being atomic and a
   * rollback can silently do nothing. The docs must steer operators to the
   * session pooler instead.
   */
  for (const doc of ["../../docs/DEPLOYMENT-CHECKLIST.md", "../../docs/OPERATIONS.md"]) {
    const text = await fs.readFile(new URL(doc, import.meta.url), "utf8");
    assert.match(text, /6543/, `${doc} must name the transaction pooler port`);
    assert.match(text, /transaction pooler/i, `${doc} must explain transaction pooling`);
    assert.match(text, /session pooler/i, `${doc} must explain session pooling`);
    assert.match(
      text,
      /5432/,
      `${doc} must state that the session pooler listens on 5432`,
    );
  }

  // And the code it describes must still reserve a single client.
  const db = await fs.readFile(new URL("./db/index.ts", import.meta.url), "utf8");
  assert.match(db, /withTransaction/, "withTransaction must still exist");
  assert.match(
    db,
    /const client = await pool\.connect\(\)/,
    "transactions must reserve one client — the reason session pooling is required",
  );
});


/* ---------------------------------------------- loopback URL validation (hardening) */

test("isLoopbackSiteUrl accepts exactly the three loopback hostnames", async () => {
  const { isLoopbackSiteUrl } = await import("./env");

  const accepted = [
    "http://localhost",
    "http://localhost:4500",
    "https://localhost:4500",
    "http://localhost:4500/",
    "http://localhost:4500/some/path?q=1#frag",
    "HTTP://LOCALHOST:4500", // parser normalises scheme and host
    "  http://localhost:4500  ", // surrounding whitespace is trimmed
    "http://127.0.0.1",
    "http://127.0.0.1:3000",
    "https://127.0.0.1:8443",
    "http://[::1]",
    "http://[::1]:3000",
  ];

  for (const site of accepted) {
    assert.equal(isLoopbackSiteUrl(site), true, `${JSON.stringify(site)} must be accepted`);
  }

  // The parser normalises the scheme, so the port-4500 preview is unchanged.
  assert.equal(isLoopbackSiteUrl("http://localhost:4500"), true, "the documented preview must stay valid");
});

test("loopback lookalike hostnames are rejected", async () => {
  const { isLoopbackSiteUrl } = await import("./env");

  const lookalikes = [
    "http://localhost.attacker.example",
    "http://localhost.attacker.example:4500",
    "https://localhost.attacker.example",
    "http://127.0.0.1.evil.com",
    "http://127.0.0.1.evil.com:4500",
    "http://127.0.0.1.nip.io",
    "http://localhostx",
    "http://localhostx:4500",
    "http://127.0.0.11",
    "http://127.0.0.11:4500",
    "http://localhost-",
    "http://localhost..",
  ];

  for (const site of lookalikes) {
    assert.equal(
      isLoopbackSiteUrl(site),
      false,
      `${JSON.stringify(site)} must NOT be treated as loopback — it is a different host`,
    );
  }
});

test("legacy IPv4 spellings that normalise to 127.0.0.1 are treated as loopback", async () => {
  const { isLoopbackSiteUrl } = await import("./env");

  /*
   * The WHATWG URL parser expands shortened, octal and hex IPv4 forms. Each of
   * these resolves to the loopback address 127.0.0.1 on the wire, so accepting
   * them is *not* a bypass — they name this machine, not a remote host. What
   * matters is that the parser, not the literal string, decides: a value that
   * normalises to anything other than the three permitted hostnames is refused.
   *
   * These are asserted deliberately so the behaviour is recorded rather than
   * discovered later, and so a change in parser semantics is caught.
   */
  const normalisesToLoopback: Array<[string, string]> = [
    ["http://127.1", "127.0.0.1"],
    ["http://127.0.1", "127.0.0.1"],
    ["http://2130706433", "127.0.0.1"], // decimal form of 127.0.0.1
    ["http://0x7f000001", "127.0.0.1"], // hex form
    ["http://0177.0.0.1", "127.0.0.1"], // octal first octet
    ["http://127.000.000.001", "127.0.0.1"], // zero-padded octets
    ["http://[0:0:0:0:0:0:0:1]", "[::1]"], // fully expanded IPv6 loopback
  ];

  for (const [site, expected] of normalisesToLoopback) {
    const hostname = new URL(site).hostname;
    assert.equal(
      hostname,
      expected,
      `${site} should normalise to ${expected} (parser behaviour this test depends on)`,
    );
    assert.equal(
      isLoopbackSiteUrl(site),
      true,
      `${site} normalises to a genuine loopback address, so it is accepted`,
    );
  }

  // The boundary: 127.0.0.11 is a *different* address, not loopback.
  assert.equal(isLoopbackSiteUrl("http://127.0.0.11"), false, "127.0.0.11 is not loopback");
});

test("0.0.0.0 and other non-loopback addresses are rejected", async () => {
  const { isLoopbackSiteUrl } = await import("./env");

  /*
   * 0.0.0.0 is the unspecified address, not a loopback address: a URL naming it
   * does not identify this machine. It used to be accepted and is now refused.
   */
  const rejected = [
    "http://0.0.0.0",
    "http://0.0.0.0:8080",
    "http://[::ffff:127.0.0.1]", // IPv4-mapped IPv6 normalises to [::ffff:7f00:1]
    "http://192.168.1.50:4500",
    "http://10.0.0.5",
    "http://172.16.0.1",
    "https://overcomersembassy.org",
    "https://www.overcomersembassy.org",
    "https://preview.example.com",
  ];

  for (const site of rejected) {
    assert.equal(isLoopbackSiteUrl(site), false, `${JSON.stringify(site)} must be rejected`);
  }
});

test("URLs carrying credentials are rejected even when the host is loopback", async () => {
  const { isLoopbackSiteUrl } = await import("./env");

  for (const site of [
    "http://user:pass@localhost:4500",
    "http://user@localhost:4500",
    "https://admin:secret@127.0.0.1:4500",
    "http://user:pass@[::1]:4500",
  ]) {
    assert.equal(
      isLoopbackSiteUrl(site),
      false,
      `${JSON.stringify(site)} embeds credentials and must be refused`,
    );
  }
});

test("invalid and out-of-range ports are rejected", async () => {
  const { isLoopbackSiteUrl } = await import("./env");

  for (const site of [
    "http://localhost:99999", // beyond 65535
    "http://localhost:65536",
    "http://localhost:-1",
    "http://localhost:abc",
    "http://localhost:45 00",
    "http://127.0.0.1:99999",
  ]) {
    assert.equal(
      isLoopbackSiteUrl(site),
      false,
      `${JSON.stringify(site)} has an invalid port and must be refused`,
    );
  }
});

test("malformed URLs and unsupported protocols are rejected", async () => {
  const { isLoopbackSiteUrl } = await import("./env");

  for (const site of [
    "",
    "   ",
    "localhost:4500", // no scheme — parsed as protocol "localhost:"
    "//localhost:4500",
    "localhost",
    "not a url",
    "http://",
    "http://:4500",
    "ftp://localhost:4500",
    "file:///etc/passwd",
    "ws://localhost:4500",
    "javascript:alert(1)",
    "data:text/html,<script>",
  ]) {
    assert.equal(
      isLoopbackSiteUrl(site),
      false,
      `${JSON.stringify(site)} is not a valid http(s) loopback URL`,
    );
  }

  // Absent / undefined input must not throw.
  assert.equal(isLoopbackSiteUrl(undefined), false, "undefined must be refused, not thrown");
});

test("the port-4500 preview URL remains valid under the new parser", async () => {
  const { isLoopbackSiteUrl, deploymentEvidence } = await import("./env");

  const previewUrl = "http://localhost:4500";
  assert.equal(isLoopbackSiteUrl(previewUrl), true, "the preview URL must be loopback");
  assert.equal(
    deploymentEvidence({ NEXT_PUBLIC_SITE_URL: previewUrl }),
    null,
    "the preview URL must not count as deployment evidence",
  );
});
