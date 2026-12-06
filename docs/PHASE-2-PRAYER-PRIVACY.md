# Phase 2 — Prayer Privacy / SECURITY DEFINER Clarification

**Status:** PREPARED · **NOT STARTED** · **G3 not granted**
**Answers:** pre-G3 identity-forgery questions (1–5) + PGlite-vs-production validity
**Companion to:** `docs/PHASE-2-PLAN.md`, `docs/PHASE-2-DECISIONS.md`
**Branch:** `arena/56f524f6-overcomersembassychurchinterna` · HEAD `6e1bcdc`

Read-only investigation. Four throwaway databases under `/tmp`, all deleted after
use. No implementation file, migration, configuration or `data/pglite` byte was
modified — re-verified: `e2aeec21…22e2`, 1136 files.

**Headline:** the design holds, but the first version I built was **wrong in a way
that mattered**, and two of the four anti-forgery properties are **not yet
available in production** because the app connects as the table owner. Both are
in §6 and §7 rather than buried.

---

## 1. Where the actor identity originates

Today, and unchanged by Phase 2:

1. A sign-in issues 32 random bytes, stored **hashed** in `sessions.token_hash`;
   the raw token goes into an `httpOnly`, `SameSite=Lax` cookie
   (`src/lib/auth/session.ts`).
2. `getActor()` hashes the presented cookie and joins `sessions → profiles`,
   requiring `revoked_at IS NULL`, `expires_at > now()`, and `status = 'active'`.
   Role comes from the **`profiles` row**, never from the request.
3. Nothing client-supplied names a user or a role. There is no role claim in the
   cookie, no JWT, and no URL parameter that selects an actor.

**The design change for §4.6:** the function does **not** trust a role string
passed to it. It takes the **session id** and re-resolves the actor and role
inside the definer function, so the `sessions`/`profiles` check happens in the
same statement as the read.

I tried the weaker design first, and rejected it — see §2.

---

## 2. Demonstration: can a member impersonate `super_admin`?

Simulated schema mirroring `profiles`, `sessions`, `prayer_requests`,
`activity_log`; two rows (one `head_pastor`, one `pastoral_team`); app role
`oeci_app` (non-superuser); function owner `oeci_secure`.

### 2.1 The first design was forgeable — and I found it by testing

My earlier prototype resolved identity from a session variable the application
set per transaction (`SET LOCAL oeci.actor_role`). **That was wrong.** It assumes
the application is always the one setting it. Tested result:

| Attempt | Result |
| --- | --- |
| `SET oeci.actor_role = 'super_admin'` | **accepted** |
| `set_config('oeci.actor_role','super_admin',false)` | **accepted**, returns `super_admin` |

Any code path that can issue SQL — an injection, a future reporting helper, a
mistaken `q()` — could set the claim and then read private prayer. The claim was
never authenticated; it was merely *usually* correct. **Rejected.**

### 2.2 The design that replaces it

The function takes the session id and resolves the actor itself:

```sql
CREATE FUNCTION read_prayer(p_prayer uuid, p_session uuid)
RETURNS TABLE (prayer_id uuid, prayer_body text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v_actor uuid; v_role text;
BEGIN
  IF p_session IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
  END IF;

  SELECT p.id, p.role INTO v_actor, v_role
    FROM sessions s JOIN profiles p ON p.id = s.profile_id
   WHERE s.id = p_session
     AND s.revoked_at IS NULL
     AND s.expires_at > now()
     AND p.status = 'active';

  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
  END IF;

  IF (SELECT visibility FROM prayer_requests x WHERE x.id = p_prayer) = 'head_pastor'
     AND v_role <> 'super_admin' THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;

  INSERT INTO activity_log (actor_id, action, entity_id)
    VALUES (v_actor, 'prayer.private_read', p_prayer::text);
  UPDATE prayer_requests x
     SET last_private_read_at = now(), last_private_read_by = v_actor
   WHERE x.id = p_prayer;

  RETURN QUERY SELECT x.id, x.body FROM prayer_requests x WHERE x.id = p_prayer;
END;
$$;
```

**Why this cannot be forged.** The only input is a session id. A session id is not
a secret the caller chooses — it is a lookup key. Passing someone else's session
id fails, because the caller does not have it; the app reads it from its own
`httpOnly` cookie, and the cookie contains a *token*, not a session id. Passing a
random uuid fails. Passing your own session id yields your own role.

### 2.3 Full test matrix (all executed)

| # | Attempt | Result |
| --- | --- | --- |
| 1 | Owner session → private prayer | **allowed**, body returned |
| 2 | Member session → private prayer | **refused** `insufficient_privilege` |
| 3 | Member session → team-visible prayer | allowed (correct) |
| 4 | Pastoral team session → private prayer | **refused** `insufficient_privilege` |
| 5 | `NULL` session | **refused** `unauthenticated` |
| 6 | Revoked session | **refused** `unauthenticated` |
| 7 | Expired session | **refused** `unauthenticated` |
| 8 | Forged random session uuid | **refused** `unauthenticated` |
| 9 | `SET oeci.actor_role = 'super_admin'` then member call | **refused** — claim is ignored |
| 10 | `set_config('oeci.actor_role','super_admin')` then member call | **refused** — claim is ignored |
| 11 | Member reads `body` directly | **refused** `permission denied` |
| 12 | Member `SELECT *` | **refused** |
| 13 | Member `UPDATE body` | **refused** |
| 14 | Member `DELETE` | **refused** |
| 15 | Member reads `activity_log` (to erase audit) | **refused** |
| 16 | App role is superuser? | **false** |
| 17 | App role is member of `oeci_secure`? | **false** |

**Rows 9 and 10 are the ones that answer your question.** The old design was
impersonable through a session variable; the shipped design ignores it entirely.

---

## 3. Two hardening defects the tests exposed

Both were found by testing, not by review. Both would have shipped broken.

### 3.1 `EXECUTE` is granted to `PUBLIC` by default

`proacl` after `CREATE FUNCTION`:

```
{=X/f_owner,f_owner=X/f_owner,f_app=X/f_owner}
```

The leading `=X` is **`PUBLIC`**. A role that was never granted anything called
the function successfully. After `REVOKE ALL ON FUNCTION … FROM PUBLIC`, the same
role was refused, and the explicitly granted role still worked.

**Requirement:** every new function must be followed by
`REVOKE ALL ON FUNCTION … FROM PUBLIC`. Without it, "explicit execution grants"
means nothing and the access control in §2 is bypassed by a role we never
considered.

### 3.2 A definer function is only as strong as its owner's privileges

The first run failed with `permission denied for table sessions`: the function
owner had no rights on the tables it was supposed to read. This is correct,
fail-closed behaviour — but it means the design requires the function owner to own
(or be granted) the tables it touches, **and nothing beyond them**.

Related trap, tested: `RETURNS TABLE (id uuid, …)` made `id` ambiguous inside the
body and the function failed at runtime. Column names must not collide with table
columns.

---

## 4. `search_path`, ownership and grants

### 4.1 Restricted `search_path` — proven to matter

I tried to make a stale `search_path` a practical attack and initially got a
negative result. That negative was wrong — a privilege artifact. Once the definer
could read the attacker's shadow table, the attack **succeeded**:

| Test | Result |
| --- | --- |
| Function with `SET search_path = app, public`; attacker owns schema `app` | — |
| Attacker creates `app.secret_t` with 3 decoy rows | created |
| Function called while definer could not read `app.secret_t` | returned **1** (real table) |
| Definer granted `SELECT` on `app.secret_t`, function called again | returned **3** (decoy table) |

So an attacker-writable schema earlier in `search_path` **does** redirect an
unqualified table reference. The mitigation in the shipped design is therefore not
cosmetic:

- `SET search_path = pg_catalog, public` — `pg_catalog` **first**, so built-ins
  (`now()`, `count()`) cannot be shadowed;
- **no attacker-writable schema** in the path — the app role gets no `CREATE` on
  `public`;
- all object references in the function body are schema-qualified where practical.

### 4.2 Ownership

| Property | Requirement | Verified |
| --- | --- | --- |
| `prosecdef` | `true` | yes |
| function owner | dedicated role, **not** the app role | yes (`owned_by_app = false`) |
| owner privileges | owner of, or granted on, the tables it needs — and **only** those | yes |
| `proconfig` | `{"search_path=pg_catalog, public"}` | yes |

### 4.3 Grants

| Object | App role |
| --- | --- |
| `prayer_requests` — table-level | **none** (`privilege_type` = null) |
| `prayer_requests` — columns | `id`, `visibility`, `last_private_read_at` only |
| `read_prayer(uuid, uuid)` — `EXECUTE` | granted |
| same, `PUBLIC` | **must be revoked** (§3.1) |
| `activity_log` | **none** — the audit trail cannot be read or erased by the app role |

Column-level `SELECT` is deliberate: list pages need `visibility` to filter, but
never `body`. That is what makes the block structural rather than a matter of
every call site remembering a `WHERE`.

---

## 5. Sensitive reads audited, direct access blocked

**Audited.** The function writes the audit row itself, in the same statement as
the read, so a read cannot occur without one:

| Check | Result |
| --- | --- |
| `activity_log` after the matrix | `prayer.private_read` rows for the owner **and** the member's allowed team read |
| `last_private_read_by` | set to the owner's profile id |
| App role can read `activity_log`? | **refused** — the audit cannot be tampered with from the app |

The member's allowed read of the *team* row is also recorded. "Sensitive read"
here means every definer-mediated read, not only private ones.

**Direct access blocked.** Rows 11–15 of §2.3. The app role has no table-level
privilege on `prayer_requests`, so `SELECT body`, `SELECT *`, `UPDATE`, `DELETE`
all fail with `permission denied` — regardless of what a future code path forgets.

**Does the function audit *denied* reads?** No. A refusal raises before the
`INSERT`, so blocked attempts leave no audit row. If you want denied attempts
recorded, the insert must move into an `EXCEPTION` block that commits separately —
that is a **decision to make in the spike**, not something I will add silently,
because it changes the failure semantics.

---

## 6. PGlite vs production PostgreSQL — what this does and does not prove

PGlite is real PostgreSQL compiled to WASM, and the privilege system is the same
engine. Grants, `SECURITY DEFINER`, `search_path` resolution, `REVOKE FROM PUBLIC`
and `pg_proc` metadata all behaved canonically, so **the logic above is sound and
will behave the same on PostgreSQL 15/16**.

Three things it cannot prove, and one that is a genuine gap:

| # | Property | PGlite | Production |
| --- | --- | --- | --- |
| 1 | Privilege semantics, definer, search_path | proven | same engine — expected identical |
| 2 | **Single-role connection habit** | not modelled | **the real blocker — §6.1** |
| 3 | Supabase `postgres` role is a **superuser** | n/a | superusers bypass every privilege check |
| 4 | `SET ROLE` / connection-pooler behaviour | trivial | must be verified through the pooler |
| 5 | TLS, extensions, `pg_hba` | not exercised | separate verification (item 2.8) |

### 6.1 The gap that matters

`src/lib/db/index.ts` builds a pool from `DATABASE_URL` and connects as **one**
role. On a default managed Postgres that role **owns the schema** — and a table's
owner is exempt from its own `REVOKE`. Every "refused" result in §2.3 depends on
the app role **not** owning `prayer_requests`.

**Therefore the prototype does not yet prove the production property.** It proves
the mechanism. Making it real needs:

1. a dedicated `NOLOGIN` owner role holding the tables;
2. a separate login role for the app, granted only column `SELECT` and `EXECUTE`;
3. all `SECURITY DEFINER` functions owned by the owner role, with `PUBLIC` execute
   revoked;
4. an application that never connects as the owner.

Item 4 is the deployment change, and it is exactly what I flagged as the highest
risk in `PHASE-2-DECISIONS.md` §4.6. **I am not willing to call prayer privacy
"database-enforced" until steps 1–4 are verified on a real Postgres instance**,
which needs the staging database. Until then Phase 1's application-level filter is
what protects the data, and it is tested.

---

## 7. Final eight-decision summary

| # | Decision | Your position | Recommendation | Risk if wrong |
| --- | --- | --- | --- | --- |
| 4.1 | One migration `007` vs three | open | **one `007_phase2_security`** | low — one row vs three in `schema_migrations` |
| 4.2 | MFA key custody | **`MFA_ENCRYPTION_KEY` env var + sealed offline backups; never in Git or DB** | **adopted** | key loss = re-enrolment, not lockout (2.3/2.4) |
| 4.3 | TOTP replay | **strict monotonic, atomic DB enforcement, clear message** | **adopted** | rapid re-login inside 30 s refused — deliberate |
| 4.4 | Offline recovery authority | **owner-only CLI; no second owner; witnessed runbook for leadership** | **adopted** (my earlier preference was a second leader) | power concentration; **procedural** controls only — stated as such |
| 4.5 | Email provider | open | **console adapter; provider deferred** | low — one adapter file to swap |
| 4.6 | Prayer enforcement | **no rushed RLS; demonstrate impersonation resistance first** | **definer function + session-derived identity**, with a **gated spike** before full role separation | **high** — needs a non-owner app role; see §6.1 |
| 4.7 | Owner password reset | open | **always excluded**; owner uses 2.4 | low — one branch condition |
| 4.8 | Reset-token lifetime | open | **30 minutes** | low — one constant |

Three technical additions from this investigation, now part of 4.6:

- **a.** identity is the **session id**, re-resolved inside the function; no
  caller-supplied role claim, ever;
- **b.** `REVOKE ALL ON FUNCTION … FROM PUBLIC` is **mandatory** for every function
  (§3.1);
- **c.** the app must connect as a **non-owner** login role or the enforcement is
  decorative (§6.1).

---

## 8. Recommended implementation sequence

Migration `007` is written and reviewed first, applied before dependent code.

| Order | Item | Why here | Gate to pass before moving on |
| --- | --- | --- | --- |
| 0 | **Prayer spike (time-boxed)** | Riskiest item; decides whether 4.6 is achievable as designed. Everything else is lower risk and independent | On real Postgres: non-owner app role, column grants, definer + `REVOKE FROM PUBLIC`, impersonation matrix reproduced. **If it fails, stop and report** — do not fall back silently |
| 1 | **2.6** email abstraction | Needed by 2.5; no callers yet | console transport refuses to send in production |
| 2 | **2.1** encrypt MFA secrets | Your highest priority; stops plaintext at rest | round-trip, legacy plaintext, tampered ciphertext, missing key refuses to start |
| 3 | **2.9** transaction proof | 2.2 and 2.3 need atomicity | concurrent isolation + rollback leave no partial row |
| 4 | **2.2** TOTP strict replay | Closes the replay window | same step refused twice; concurrent double-submit → exactly one success |
| 5 | **2.3** recovery codes | Removes the single point of failure for key loss | single use; reuse refused; regeneration invalidates the batch |
| 6 | **2.4** offline owner recovery | Last resort; needs 2.3 first | resets MFA, revokes sessions, clears codes, writes `recovery.offline`; refuses without `--confirm` |
| 7 | **2.5** member password reset | Needs the email abstraction | expiry, reuse, enumeration-safe, owner excluded, all sessions revoked |
| 8 | **2.7** prayer hardening (build) | Spike already de-risked it | the §2.3 matrix passes on a disposable Postgres |
| 9 | **2.8** TLS proof | Independent | self-signed rejected by default; valid accepted |
| 10 | **2.10** expanded suite | Consolidation | full matrix in CI, no browser |

**Why the spike is step 0.** It is the only item that can fail in a way that
changes the plan. Discovering that after building 2.1–2.5 would waste the most
work and, worse, tempt a quiet downgrade to the weaker design. It runs first, on
disposable infrastructure, and reports before anything else is committed.

**Design note for the spike:** evaluate `SET SESSION AUTHORIZATION` against a
`NOLOGIN` owner role. If it works through the connection pooler, the app can keep
one `DATABASE_URL` while still not owning the tables — which removes the
"separate login role" deployment burden in §6.1. This is unverified and must not
be assumed.

---

## 9. Gate position

- **G2: accepted.** **G3: not granted.** No Phase 2 code, migration or config exists.
- Nothing pushed, merged or deployed. `main` @ `64cf544`; remote @ `add43bc`.
- `data/pglite`: `e2aeec217fa7129e9de28bc136622d516cb0dd8bf725c1cc24b39a2b07e722e2`, 1136 files.

Awaiting G3.
