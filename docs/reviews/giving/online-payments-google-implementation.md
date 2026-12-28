# Online payments, Google sign-in and account access — implementation

**Branch:** `arena/053e2848-overcomersembassychurchinterna` (target for
integration: `arena/db6a8615-overcomersembassychurchinterna`). **Migration:**
`018_payments_google_auth_password_reset` — additive, pending until the
combined release; no production database was touched, no live charge made, no
merchant account created, nothing deployed.

Companion research: [`provider-research-2026-12-28.md`](./provider-research-2026-12-28.md).
Earlier evaluation and decision gates X12–X18:
[`payment-provider-evaluation.md`](./payment-provider-evaluation.md).

## 1. What exists now (inspected before building)

- **Giving page** (`src/app/(site)/giving`): two published MTN MoMo accounts
  only; no checkout. **Admin giving** (`src/lib/ops/finance.ts`,
  `src/app/admin/giving`): hand-recorded ledger in integer pesewas with
  per-day receipt numbers, finance-view/finance-manage permissions, audited
  CSV export, and a `provider` method that manual entry already rejects.
  `providerStatus()` was a stub hard-coding `liveCheckoutEnabled: false`.
- **Auth** is direct PostgreSQL: `profiles` + `sessions` (opaque random
  tokens stored hashed, httpOnly cookies, immediate revocation), scrypt
  passwords, lockout counters, TOTP MFA + owner recovery codes, and
  `must_change_password` gating. There is **no Supabase Auth** — Supabase is
  only the Postgres host, and migration 014 revokes its client roles.
  Introducing Supabase Auth now would replace the session/RBAC/MFA core for
  no payment-related benefit and would put live profiles/sessions behind a
  second identity store; this workstream therefore keeps the existing
  architecture and adds Google as a verified external identity on top of it.
- **Gaps found:** no password-recovery flow ("Forgot password?" linked to
  Contact), no email-verification flow, no session list/revocation UI (only
  revoke-all behind password change), no configurable giving categories.

## 2. Payments architecture

Provider-independent behind one adapter interface (`src/lib/payments/types.ts`),
with Paystack and Flutterwave adapters plus a labelled mock sandbox. Disabled
by default: `paymentConfig()` requires `PAYMENTS_ENABLED=1`, a named provider,
and mode-matching keys; live keys additionally require the owner's
`PAYMENTS_LIVE_ENABLED=1`. Test keys enable test mode only, and the public
form is labelled "sandbox" in every non-live mode. With no configuration the
giving page renders **no checkout at all**, exactly as before.

```
donor → POST /api/payments/create (server validates pesewas + active category)
      → giving_records(status=pending, NO receipt) + payment_transactions(pending, 30-min expiry)
      → adapter.createTransaction → hosted checkout (provider page)
      → donor approves (MoMo PIN / 3-D Secure on the PROVIDER's page)
      → webhook  POST /api/payments/webhook/[provider]
            signature verified over RAW bytes (constant-time) ──► 401 on failure, event recorded
            dedupe on (provider, provider_event_id)             ──► duplicates acknowledged, ignored
            server re-verifies via provider API  ◄── a webhook is a trigger, never proof
      → redirect GET /api/payments/callback also re-verifies (hint only)
      → applyOutcome (one locked transaction):
            amount+currency+reference match  → ledger verified, ONE receipt allocated, audit row
            amount/currency mismatch         → needs_review, NO receipt, finance investigates
            failed/cancelled/expired         → ledger follows, no receipt
            refunded                         → payment + ledger marked refunded, receipt retained in audit
      → /giving/result shows stored state; receipt (printable) only when verified
```

Money invariants: integer pesewas everywhere in OECI (Flutterwave converts at
its adapter edge only); secure unguessable references
(`OECI-PAY-YYYYMMDD-<32 hex>`); terminal states never regress (a late success
may still land from `expired`, because money taken is money taken — but
nothing ever un-succeeds except a provider refund); every transition writes an
`activity_log` row without donor details. Webhook events store a SHA-256
payload **hash** — never the raw payload, which may contain personal data.
Manual MoMo recording and officer verification are unchanged, and hand
verification now explicitly refuses `provider`-method rows.

Administration (`/admin/giving`): provider mode banner, recent online payments
with statuses and one-click **Reconcile** (re-verify; idempotent), needs-review
flags, links to **Giving categories** (`/admin/giving/categories` — create,
relabel, reorder, activate/deactivate for new payments; `finance.manage` +
audit) and a controlled **payments CSV export** (`finance.manage` + audit,
separate from the ledger export). Donor giving is never published publicly;
the public result page shows a donor only their own reference's amount,
category and receipt number.

### Sandbox evidence

- **Automated:** `src/lib/payments/payments.test.ts` (18 tests: config gating,
  Paystack/Flutterwave payloads, signature schemes), `service.test.ts`
  (PGlite full-schema: create → verified success → exactly one receipt,
  duplicate webhook no-op, forged webhook 401, amount mismatch →
  needs_review with no receipt, failed/cancelled, lazy expiry, invalid
  input), `admin-actions.test.ts` (permission guards).
- **Manual sandbox:** set `PAYMENTS_ENABLED=1 PAYMENTS_PROVIDER=mock` locally;
  the giving form appears labelled *Test mode — sandbox*, checkout lands on
  the mock page, and Approve/Fail/Cancel drive the identical service path.
  With Paystack/Flutterwave test keys the same flow runs against the real
  providers' sandboxes (test MoMo numbers/cards per their docs).

## 3. Google sign-in

Authorization Code flow with PKCE-free server exchange (confidential client).
Per attempt: random `state` + `nonce`, stored **hashed** in
`oauth_transactions` (10-minute, single-use, conditional consume) and bound to
the browser by httpOnly cookies checked at the callback. The ID token is
verified against Google's JWKS — RS256 signature, `iss`, `aud`, `exp`, `iat`,
`nonce`, non-empty `sub`, email claim shape — before any claim is trusted.
`sub` is the anchor in `external_identities` (one Google identity per
profile); email is never an identifier (per Google's own guidance).

Account resolution (`google-plan.ts`, pure and fully tested):

| Situation | Outcome |
|---|---|
| `sub` already linked, profile active | Sign in that profile, **role unchanged** |
| Signed-in member links from Account security | Link to that profile (refused if the identity belongs to someone else) |
| Email matches an existing password account, not yet linked | **No sign-in, no link** — "sign in with your password, then link from Account security" (the no-takeover rule) |
| Identity previously unlinked | Same password-then-link path |
| Brand-new Google user, registration open, email verified | Create member (role hard-coded `member`), sign in |
| Suspended/inactive, registration closed, unverified email | Refused with a safe message |

MFA-enabled accounts never receive a session from Google alone: a 10-minute
single-use pending token routes to the login page's second-factor form (TOTP
or recovery code, existing durable throttles apply), burned on any attempt.
Password sign-in, lockout and `must_change_password` gating are untouched;
Google-only members have `password_hash = NULL` (migration 018) and password
sign-in simply cannot succeed for them until they set one (Account security →
Change password skips the "current" check only when no hash exists). Unlinking
Google is refused while no password is set, so nobody can strand themselves.
Super-admin MFA enrolment gating applies identically after Google sign-in.
The button renders only when `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` are
configured; profile passwords remain the fallback everywhere.

## 4. Password recovery and session management

- `POST` request (rate-limited per IP and per email) always returns the same
  generic message. Tokens: 32 random bytes, SHA-256 at rest, 30-minute
  expiry, single-use, superseded by newer issues. Delivery uses the existing
  `configuredEmailTransport()` seam — still `null` pending decision X15 — so
  requests are recorded honestly and the office path works today:
  an administrator with `members.manage` issues a one-time link from
  `/admin/members` (shown once, audited). Spending a token sets the password,
  clears lockout/temporary-credential flags, and revokes **all** sessions.
- Account security now lists active sessions (device user-agent, sign-in and
  last-active times, "this device" marker) with per-session revoke and
  "sign out all other devices" — all scoped to the caller's own `profile_id`
  and audited. Tokens/secrets are never exposed in any response.

## 5. Configuration (all disabled by default)

See the new sections in `.env.example`. Keys belong only in the deployment
environment — never in git, never in chat. Webhook URLs are printed there for
registration with the provider per mode (test and live webhooks are separate
at Paystack; Flutterwave uses one URL + secret hash per account mode).

## 6. Owner actions genuinely required

1. **Payments (X12/X13/X14/X17):** choose the provider in writing (research
   doc §6); open the merchant account in the church's registered name with a
   church-controlled settlement account; confirm fees, charity rate, refund
   and chargeback handling in writing; approve the giving-category list and
   receipt wording (no tax language is used anywhere). Then set test keys,
   run the sandbox matrix against the provider's test mode, and only then set
   live keys + `PAYMENTS_LIVE_ENABLED=1`. **Do not send any credential to this
   chat or commit it.**
2. **Google:** in Google Cloud Console create an OAuth 2.0 *Web application*
   client for the production domain; add the authorized redirect URI
   `https://YOUR-DOMAIN/api/auth/google/callback`; complete the OAuth consent
   screen (app name, support email; publish the app if external users beyond
   test users must sign in); put the client ID/secret in the deployment
   environment only. No fee exists for standard Google sign-in.
3. **Email (X15, existing decision):** approve a sending provider + domain so
   self-service reset links (and future receipt emails) can actually deliver;
   until then the administrator-issued link is the recovery path.
4. **Release:** migration 018 applies with the combined pending release
   (010–018) through the normal rehearsed process — not standalone.

## 7. Costs summary (published, unconfirmed — see research doc)

Paystack ~1.95% + GH₵1/GH₵8 payouts, no setup/monthly; Flutterwave
~1.85–2.2% MoMo / 2.3–2.6% local cards / 4.8% international + payout fees, no
setup/monthly published; Google sign-in free. No purchase or subscription was
made for this work.
