# Phase 2 Execution Plan — prepared for G3

**Status:** PREPARED · **NOT STARTED** · awaiting separate written G3 approval
**Gate history:** G1 authorised Phase 1 · **G2 accepted** · **G3 not granted**
**Branch:** `arena/56f524f6-overcomersembassychurchinterna` · HEAD `6e1bcdc`
**Prepared:** 2026-12-03

This document is a plan, not work. No Phase 2 code, migration or configuration
has been written. Everything below is grounded in the current source, and every
"already done" claim is marked so that nothing gets rebuilt unnecessarily.

---

## 0. Standing constraints

- Preserve `378b30c`, `6e1bcdc` and the accepted Phase 1 working-tree changes.
- No push, merge or deploy.
- No production database changes, no secrets created or modified.
- Preserve the existing application and all core objectives.
- **The Phase 1 MFA gate is done and must not be rebuilt** (§3.1).
- Recovery codes must exist and be tested **before** the platform can be called
  production-ready.

---

## 1. What Phase 1 already covers — do not redo

Three items on your list are **already implemented**. They need verification
depth, not re-implementation.

| Item | Phase 1 state | What Phase 2 adds |
| --- | --- | --- |
| **TLS certificate verification** | `rejectUnauthorized` now driven by `DB_SSL_NO_VERIFY`, default **verify** (`src/lib/env.ts`, `src/lib/db/index.ts`) | Real test against a TLS Postgres; document required Supabase settings. **Untested today** |
| **Reserved-connection transactions** | `pool.connect()` + explicit BEGIN/COMMIT/ROLLBACK on one client (`withTransaction`) | Make the proof real. **`transaction()` currently has zero call sites** — the fix exists but nothing exercises it |
| **Service-worker cache security** | Private prefixes excluded, `no-store`/`noindex` respected, cache bumped to v2 | Browser-level verification (no browser binary available here → manual checklist) |

**Honest note on TLS:** the descriptor says `rejectUnauthorized`, which
*disables* certificate verification when `false`. Verifying the CA against a real
server is Phase 2 work; today this is code-correct and unproven.

---

## 2. Work breakdown

### 2.1 Encrypt MFA secrets at rest

**Problem.** `profiles.mfa_secret` is stored in **plaintext**. Anyone with read
access to the database — including a backup, a support export, or a compromised
read-only replica — can generate valid codes for every enrolled account. That
defeats MFA against exactly the threat it exists to stop.

**Design.** AES-256-GCM, key from `MFA_ENCRYPTION_KEY` (32 bytes, base64).
Ciphertext format `v1:<iv>:<tag>:<ciphertext>`, versioned so rotation is possible
later without a rewrite.

| File | Change |
| --- | --- |
| `src/lib/security/secrets.ts` | **new** — `encryptSecret()`, `decryptSecret()`, `isEncrypted()` |
| `src/lib/env.ts` | read `MFA_ENCRYPTION_KEY`; refuse to start if absent when MFA is used |
| `src/lib/actions/mfa.ts` | store ciphertext on enrolment; decrypt on verify |
| `src/lib/auth/actions.ts` | decrypt before `verifyTotp` at sign-in |

**Compatibility.** Existing plaintext secrets must keep working: `decryptSecret()`
returns the input unchanged when it lacks the `v1:` prefix, and a
`scripts/rotate-mfa-secrets.ts` re-encrypts them. No downtime, no forced re-enrolment.

**Risk if the key is lost:** every enrolled user must re-enrol. Key custody is a
**decision** (§4.2).

### 2.2 TOTP replay protection

**Problem.** `verifyTotp()` accepts a code within ±1 window. A code captured by a
phishing proxy can be replayed inside that window and succeed twice.

**Design.** Store the last accepted time-step per profile; reject any step
`<=` it. Must be atomic, which is why this pairs with 2.9.

| File | Change |
| --- | --- |
| `src/lib/db/schema.ts` | `profiles.totp_last_used_step bigint` (migration **007**) |
| `src/lib/security/tokens.ts` | `verifyTotpStep()` returning the matched step instead of a boolean |
| `src/lib/auth/actions.ts` | reject `step <= totp_last_used_step`; update inside a transaction |

**Trade-off to decide:** a strict monotonic rule can reject a legitimate second
sign-in within the same 30-second window (two devices, rapid re-login). Options in
§4.3.

### 2.3 Ten single-use recovery codes

**Design.** Ten codes per owner, 10 characters from an unambiguous alphabet,
**shown once**, stored only as SHA-256 hashes with a pepper. Single use, marked
used rather than deleted (so support can see consumption), regenerating
invalidates all previous codes.

| File | Change |
| --- | --- |
| `src/lib/db/schema.ts` | `recovery_codes` table (migration **007**) |
| `src/lib/security/recovery.ts` | **new** — generate / hash / verify / consume |
| `src/lib/actions/mfa.ts` | issue on enrolment; regenerate; consume at sign-in |
| `src/app/account/security/page.tsx` | display-once panel, regenerate, remaining count |
| `src/lib/auth/actions.ts` | accept a recovery code in place of TOTP |

Schema: `id, profile_id, code_hash, used_at, created_at, created_by`.

**Constraints.** Codes are never logged, never emailed, never retrievable after
first display. Consumption is atomic (2.9) so two simultaneous attempts cannot both
succeed.

### 2.4 Offline Head Pastor recovery

**Problem.** With 2.3, a lost authenticator *and* lost codes still locks the
church out. The owner is deliberately un-demotable (Phase 1), so no in-app path
can fix it.

**Design — deliberate, offline, audited.** A CLI command run on the server with
filesystem access:

```
npm run owner:recover -- --confirm
```

It resets `mfa_enabled = false`, revokes all sessions, clears recovery codes, and
writes an `activity_log` entry marked `recovery.offline`. It **must not** run
remotely or via HTTP. The owner then re-enrols at `/account/security`, and the
Phase 1 gate keeps admin locked until they do — the gate is the safety net here.

| File | Change |
| --- | --- |
| `scripts/owner-recover.ts` | **new** |
| `package.json` | `owner:recover` script |
| `docs/OPERATIONS.md` | runbook: who may run it, what to record, how to verify |

**Decision needed** (§4.4): whether to require a second church leader's
confirmation string, and who holds the runbook.

### 2.5 Member self-service password recovery

**Design.** Single-use hashed tokens, 30-minute expiry, enumeration-safe.

- Request always returns the same message whether or not the account exists.
- Token stored hashed; compared in constant time; single use.
- On success: password policy enforced, **all sessions revoked**, audited.
- **Owner accounts are excluded** — the owner goes through 2.4, so a compromised
  email cannot hand over the church.

| File | Change |
| --- | --- |
| `src/lib/db/schema.ts` | `password_reset_tokens` table (migration **007**) |
| `src/lib/auth/recovery.ts` | **new** — issue / verify / consume |
| `src/app/(auth)/forgot-password/page.tsx` | **new** |
| `src/app/(auth)/reset-password/page.tsx` | **new** |
| `src/lib/auth/actions.ts` | request + reset actions |
| `src/lib/ratelimit.ts` | per-email and per-IP limits on the request endpoint |

**Security requirements.** Token in the URL must not leak via `Referer` — set
`Referrer-Policy: no-referrer` on that route (currently `strict-origin-when-cross-origin`
globally). Tokens expire on use, on password change, and after N failed attempts.

### 2.6 Email abstraction + development adapter

**Design.** One interface, two adapters. No provider purchased or configured —
that remains deferred per your earlier instruction.

```ts
export interface EmailTransport {
  send(message: { to: string; subject: string; text: string; html?: string }): Promise<void>;
}
```

| Adapter | Behaviour |
| --- | --- |
| `ConsoleTransport` (dev) | Writes the message, including the reset link, to the server log |
| `ResendTransport` (candidate, **not** configured) | Enabled only when `RESEND_API_KEY` is present |

| File | Change |
| --- | --- |
| `src/lib/email/index.ts` | **new** — `getTransport()` |
| `src/lib/email/console.ts` / `resend.ts` | **new** |
| `src/lib/env.ts` | `EMAIL_TRANSPORT`, `EMAIL_FROM`, `RESEND_API_KEY` |
| `.env.example` | document the variables (no secrets) |

**Guard.** `ConsoleTransport` must **throw** when `NODE_ENV=production` — a
console transport in production would print reset links to logs, which is a
credential leak. This mirrors the Phase 1 seed-guard reasoning exactly.

### 2.7 Especially-private prayer protection

**Phase 1 already enforces** the filter, owner-only-by-role and audited reads.
Phase 2 hardens what remains:

- Enforce visibility in **SQL at the schema level** via a `SECURITY DEFINER`
  function or view, so a future code path cannot bypass the filter (RLS is
  unavailable/unsuitable here without a role model — see §4.6).
- Confirm no export path (`members.export`, reports) can reach private bodies.
- Add a test asserting a `pastoral_team` actor cannot read a private row **even
  with a hand-written query**, not just through the page.

Files: `src/lib/prayer.ts`, `src/lib/actions/admin-extras.ts`, tests.

### 2.8 TLS certificate verification — prove it

No code change expected. Add an integration test against a TLS-enabled Postgres
(disposable container or the staging database), assert that a self-signed
certificate is **rejected** by default, and document the exact Supabase
`sslmode` requirement.

### 2.9 Reserved-connection transactions — prove it

`withTransaction()` exists and is unused. Phase 2: route recovery-code
consumption and TOTP step updates through it, then add a test that runs two
concurrent transactions and asserts isolation. Without a caller, the fix is
unverified.

### 2.10 Expanded automated security tests

Current: 27 tests, all in `src/lib/governance.test.ts` plus marking tests.
Phase 2 target — a dedicated `src/lib/security/*.test.ts` set:

| Area | Tests |
| --- | --- |
| MFA secrets | encrypt/decrypt round-trip; legacy plaintext still verifies; tampered ciphertext rejected |
| TOTP replay | same step rejected twice; next step accepted; clock-window edge |
| Recovery codes | single use; second use rejected; regeneration invalidates old |
| Password reset | token expiry, reuse, wrong token, enumeration-safe response, owner excluded |
| Email | console transport throws in production |
| Prayer | non-owner cannot read private even via direct query |
| Transactions | concurrent commit/rollback isolation |
| Rate limits | lockout after N attempts |

**Definition of done:** every item above has an automated test, and the suite runs
in CI without a browser.

---

## 3. Preserved from Phase 1 — explicitly untouched

### 3.1 MFA administrative access gate
`enforceAdminMfa`, `assertSuperAdmin`, `requirePermission` gate,
`isMfaSetupPath`, `middleware` backstop, `/account/security`. Phase 2 **extends**
this (recovery-code acceptance at sign-in) but does not rewrite it. Tests 24–27
must keep passing unchanged.

### 3.2 Also preserved
- `seed-guard` production refusal, `owner:create`, `governance.ts` single-owner rules.
- Build-safety: `isBuildPhase()` no-op, `migrateExplicitly()`, `force-dynamic` layouts.
- Migration 005 (Lausanne withdrawn) and 006 (prayer columns).

---

## 4. Required decisions before implementation

| # | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| 4.1 | **Migration numbering** | One migration `007_phase2_security` (all tables/columns) vs. split `007`/`008`/`009` | **One `007`**: atomic, one rollback point, reviewed as a unit |
| 4.2 | **MFA key custody** | Env var held by host operator vs. church-held secret | Env var; church holds a sealed copy offline. Losing it forces re-enrolment |
| 4.3 | **TOTP replay strictness** | Strict monotonic (rejects same-window reuse) vs. allow one duplicate step | Strict; document the rapid re-login edge |
| 4.4 | **Offline recovery authority** | Owner-only CLI vs. requires second leader confirmation | Second leader confirmation |
| 4.5 | **Email provider** | Stay on console adapter vs. choose Resend | Stay on console for Phase 2; provider is a separate purchase decision |
| 4.6 | **Database-level authorisation** | `SECURITY DEFINER` function vs. RLS with a role model vs. defer | Definer function for prayer only; full RLS is a larger project |
| 4.7 | **Owner password reset** | Always exclude owner vs. allow with TOTP | Exclude; owner uses 2.4 |
| 4.8 | **Reset token lifetime** | 30 / 60 min | 30 min |

---

## 5. Migration plan

**Next number is `007`** — verified: the list contains `002_core`,
`003_engagement`, `004_addenda`, `005_content_integrity`, `006_prayer_privacy`.
Note the series starts at 002; there is no 001.

Proposed `007_phase2_security`:

```sql
-- MFA secret encryption support + replay protection
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS totp_last_used_step bigint;

-- Ten single-use recovery codes per owner
CREATE TABLE IF NOT EXISTS recovery_codes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  code_hash  text NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recovery_codes_profile_idx ON recovery_codes (profile_id);

-- Member self-service password reset
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_profile_idx ON password_reset_tokens (profile_id);
```

Purely additive — no existing row is rewritten, unlike 005.

### Applying it

| Environment | Procedure |
| --- | --- |
| **Local development** | `npm run db:migrate`. Runs automatically on first request in dev, but run it explicitly so the step is visible. Test on a **disposable** `PGLITE_DATA_DIR`; never against `data/pglite` |
| **Production** | Encrypted backup → verify restore on a scratch database → run `npm run db:migrate` as a one-off job against production `DATABASE_URL` → **before** promoting → smoke-check → keep the backup |

**Never** put `db:migrate` in a build hook. The Phase 1 guard now makes a build
incapable of migrating, which is the point.

---

## 6. Local development vs production — the differences that matter

| Concern | Local (`data/pglite`) | Production (managed Postgres) |
| --- | --- | --- |
| Driver | embedded PGlite, single process | pooled Postgres |
| Migrations | automatic on first request (dev only) | **explicit** `npm run db:migrate`, one-off job |
| Seeding | `npm run db:seed`, demo accounts | **refused** — `seed-guard` throws |
| Owner account | disposable test owners | `npm run owner:create`, once |
| Email | console adapter (logs the link) | real transport — console **must** throw |
| Encryption keys | throwaway `.env.local` | church-held, backed up separately from the database |
| MFA | disposable authenticator | real device + printed recovery codes |
| **Never** | a second PGlite process on `data/pglite` | production credentials in the repo |

---

## 7. Verification per step

Every step ships with evidence, in the Phase 1 style:

1. Automated test for the happy path **and** the refusal path.
2. A live check against a disposable database where the behaviour is
   observable (HTTP status, redirect target, audit row).
3. `tsc --noEmit`, full test suite, `npm run build` (asserting **0 database
   files created**), smoke run.
4. `data/pglite` checksum unchanged.
5. No completeness claim without a test or a recorded observation.

---

## 8. Sequence and estimated shape

| Step | Content | Depends on |
| --- | --- | --- |
| 2.6 | Email abstraction (needed by 2.5) | — |
| 2.1 | Encrypt MFA secrets | 4.2 |
| 2.2 | TOTP replay protection | 2.9 |
| 2.9 | Transaction proof | — |
| 2.3 | Recovery codes | 2.1, 2.2 |
| 2.4 | Offline owner recovery | 2.3 |
| 2.5 | Member password reset | 2.6 |
| 2.7 | Prayer hardening | 4.6 |
| 2.8 | TLS proof | staging database |
| 2.10 | Expanded test suite | all of the above |

Migration `007` is written once, reviewed, and applied at the **start** of the
sequence so the shape of the schema is fixed before code depends on it.

---

## 9. What is explicitly out of scope for Phase 2

- Choosing or purchasing an email provider.
- Full database RLS / a database role model.
- Distributed rate limiting (Redis or Postgres-backed).
- Monitoring/Sentry, backup automation, restore drills.
- The visual redesign (separate Phase D, own document).
- AI Assistant and Human Support Centre — **planned features, not implemented**;
  they do not exist in this repository and are not Phase 2 work.

---

## 10. Gate position

- **G2: accepted.**
- **G3: NOT GRANTED.** No Phase 2 code, migration or configuration exists.
- Nothing pushed, merged or deployed. `data/pglite` unchanged at
  `e2aeec21…22e2` / 1136 files.

Awaiting written G3 approval and answers to the decisions in §4.
