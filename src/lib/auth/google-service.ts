/**
 * Google sign-in execution service.
 *
 * The route handler (src/app/api/auth/google/callback) owns cookies and
 * redirects; this service owns the security decisions and database writes,
 * with injectable collaborators so the whole flow is testable against a real
 * PGlite database with locally signed ID tokens — no Google account needed.
 *
 * Flow: consume the single-use oauth transaction (state hash + expiry +
 * browser-cookie binding) → exchange code → verify ID token (signature,
 * iss, aud, exp, nonce) → plan (google-plan.ts) → execute exactly one of:
 * sign in the linked profile, link to the signed-in profile, create a new
 * MEMBER profile (role is hard-coded 'member' here), or stop with a safe
 * message. MFA-enabled profiles never receive a session from Google alone:
 * they get a 10-minute single-use pending token and must complete TOTP or a
 * recovery code (completeGoogleMfa below).
 */
import { createHash } from "node:crypto";
import type { Queryable } from "@/lib/db";
import { hashToken, randomToken } from "@/lib/security/tokens";
import {
  exchangeGoogleCode,
  verifyGoogleIdToken,
  type FetchLike,
  type GoogleClaims,
} from "./google";
import { planGoogleSignIn, googleRefusalMessage, type GooglePlan } from "./google-plan";

export interface GoogleServiceDeps {
  query: Queryable;
  runTx: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: FetchLike;
  now?: () => Date;
  registrationsOpen: () => boolean;
  /** Create a session row for a profile; returns the plaintext token. */
  createSession: (profileId: string) => Promise<string>;
}

export type GoogleSignInOutcome =
  | { kind: "session"; profileId: string; token: string; next: string; linked: boolean; created: boolean }
  | { kind: "mfa_pending"; profileId: string; pendingToken: string; next: string }
  | { kind: "redirect_login"; error: string; message: string };

interface ProfileRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  status: string;
  mfa_enabled: boolean;
  must_change_password: boolean;
}

interface IdentityRow {
  id: string;
  profile_id: string;
  revoked_at: string | null;
}

interface OAuthRow {
  id: string;
  mode: string;
  profile_id: string | null;
  next_url: string;
}

function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/portal";
  return next;
}

export function createGoogleService(deps: GoogleServiceDeps) {
  const now = deps.now ?? (() => new Date());

  async function audit(
    query: Queryable,
    action: string,
    profileId: string | null,
    summary: string,
  ): Promise<void> {
    await query
      .query(
        `INSERT INTO activity_log (actor_id, action, entity_type, entity_id, summary)
         VALUES ($1, $2, 'profile', $3, $4)`,
        [profileId, action, profileId, summary],
      )
      .catch(() => undefined);
  }

  async function loadProfile(query: Queryable, id: string): Promise<ProfileRow | null> {
    const rows = await query.query<ProfileRow>(
      `SELECT id, email, full_name, role, status, mfa_enabled, must_change_password
         FROM profiles WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async function findProfileByEmail(query: Queryable, email: string): Promise<ProfileRow | null> {
    const rows = await query.query<ProfileRow>(
      `SELECT id, email, full_name, role, status, mfa_enabled, must_change_password
         FROM profiles WHERE email_normalised = lower($1) LIMIT 1`,
      [email],
    );
    return rows[0] ?? null;
  }

  async function findIdentity(query: Queryable, sub: string): Promise<IdentityRow | null> {
    const rows = await query.query<IdentityRow>(
      `SELECT id, profile_id, revoked_at FROM external_identities
        WHERE provider = 'google' AND provider_subject = $1 LIMIT 1`,
      [sub],
    );
    return rows[0] ?? null;
  }

  async function linkIdentity(
    query: Queryable,
    profileId: string,
    claims: GoogleClaims,
  ): Promise<void> {
    const existing = await findIdentity(query, claims.sub);
    if (existing && existing.profile_id === profileId) {
      await query.query(
        `UPDATE external_identities
            SET provider_email = $2, email_verified = $3, last_seen_at = now(), revoked_at = NULL
          WHERE id = $1`,
        [existing.id, claims.email, claims.emailVerified],
      );
      return;
    }
    await query.query(
      `INSERT INTO external_identities
         (profile_id, provider, provider_subject, provider_email, email_verified, last_seen_at)
       VALUES ($1, 'google', $2, $3, $4, now())
       ON CONFLICT (provider, provider_subject) DO NOTHING`,
      [profileId, claims.sub, claims.email, claims.emailVerified],
    );
  }

  return {
    /**
     * Complete the callback. The oauth transaction is consumed atomically
     * (conditional UPDATE … RETURNING): the row must exist, be unexpired and
     * unconsumed, and the browser cookie must carry the same state. Only the
     * HASHES of state/nonce are stored; the plaintext nonce rides only in an
     * httpOnly cookie and is checked against the stored hash + ID token.
     */
    async completeCallback(input: {
      state: string;
      cookieState: string | null;
      cookieNonce: string | null;
      code: string;
      actorProfileId: string | null;
    }): Promise<GoogleSignInOutcome> {
      const fail = (error: string, message: string): GoogleSignInOutcome => ({
        kind: "redirect_login",
        error,
        message,
      });

      if (!input.cookieState || input.cookieState !== input.state || !input.cookieNonce) {
        return fail("google_state", "That sign-in attempt has expired or was interrupted. Please try again.");
      }

      const consumed = await deps.runTx(async (tx) => {
        const rows = await tx.query<OAuthRow & { nonce_hash: string }>(
          `UPDATE oauth_transactions
              SET consumed_at = now()
            WHERE state_hash = $1 AND consumed_at IS NULL AND expires_at > now()
            RETURNING id, mode, profile_id, next_url, nonce_hash`,
          [hashToken(input.state)],
        );
        return rows[0] ?? null;
      });
      if (!consumed) {
        return fail("google_state", "That sign-in attempt has expired or was interrupted. Please try again.");
      }
      if (hashToken(input.cookieNonce) !== consumed.nonce_hash) {
        await audit(deps.query, "auth.google_nonce_mismatch", consumed.profile_id, "Google callback nonce did not match the stored hash");
        return fail("google_state", "That sign-in attempt has expired or was interrupted. Please try again.");
      }

      let claims: GoogleClaims;
      try {
        const tokens = await exchangeGoogleCode(
          {
            code: input.code,
            clientId: deps.clientId,
            clientSecret: deps.clientSecret,
            redirectUri: deps.redirectUri,
          },
          deps.fetchImpl,
        );
        const verdict = await verifyGoogleIdToken(tokens.idToken, {
          clientId: deps.clientId,
          nonce: input.cookieNonce,
          fetchImpl: deps.fetchImpl,
          now: () => now().getTime(),
        });
        if (!verdict.ok) {
          await audit(deps.query, "auth.google_token_rejected", consumed.profile_id, `Google ID token rejected: ${verdict.reason}`);
          return fail("google_token", "Google sign-in could not be verified. Please try again or use your password.");
        }
        claims = verdict.claims;
      } catch {
        await audit(deps.query, "auth.google_token_rejected", consumed.profile_id, "Google token exchange failed");
        return fail("google_token", "Google sign-in could not be verified. Please try again or use your password.");
      }

      const next = safeNext(consumed.next_url);
      const identity = await findIdentity(deps.query, claims.sub);
      const linkedProfileId =
        identity && !identity.revoked_at ? identity.profile_id : null;
      const previouslyUnlinked = Boolean(identity?.revoked_at);
      const emailProfile = await findProfileByEmail(deps.query, claims.email);
      const targetId =
        consumed.mode === "link" ? (input.actorProfileId ?? consumed.profile_id) : (linkedProfileId ?? emailProfile?.id ?? null);
      const targetProfile = targetId ? await loadProfile(deps.query, targetId) : null;

      const plan: GooglePlan = planGoogleSignIn({
        mode: consumed.mode === "link" ? "link" : "sign_in",
        actorProfileId: consumed.mode === "link" ? targetId : input.actorProfileId,
        linkedProfileId,
        previouslyUnlinked,
        emailProfileId: emailProfile?.id ?? null,
        emailVerified: claims.emailVerified,
        targetProfileStatus: targetProfile?.status ?? null,
        registrationsOpen: deps.registrationsOpen(),
      });

      if (plan.action === "refuse") {
        await audit(deps.query, "auth.google_refused", targetId, `Google sign-in refused: ${plan.reason}`);
        return fail("google_refused", googleRefusalMessage(plan.reason));
      }

      if (plan.action === "require_password_then_link") {
        await audit(
          deps.query,
          "auth.google_link_required",
          plan.profileId || null,
          "Google email matched an existing account; password sign-in required before linking",
        );
        return fail(
          "google_link",
          "An account with this email already exists. Sign in with your password, then link Google from Account security.",
        );
      }

      let profileId: string;
      let linked = false;
      let created = false;

      if (plan.action === "create_member") {
        const fullName =
          claims.name?.trim() ||
          [claims.givenName, claims.familyName].filter(Boolean).join(" ").trim() ||
          claims.email.split("@")[0];
        const rows = await deps.query.query<{ id: string }>(
          `INSERT INTO profiles
             (email, password_hash, full_name, role, status, email_verified_at, country)
           VALUES ($1, NULL, $2, 'member', 'active', now(), 'Ghana')
           ON CONFLICT (email_normalised) DO NOTHING
           RETURNING id`,
          [claims.email, fullName],
        );
        if (!rows[0]) {
          // Lost a race with a concurrent registration for the same email:
          // treat as the email-match case, never sign in blindly.
          return fail(
            "google_link",
            "An account with this email already exists. Sign in with your password, then link Google from Account security.",
          );
        }
        profileId = rows[0].id;
        created = true;
        linked = true;
        await linkIdentity(deps.query, profileId, claims);
        await deps.query
          .query(
            `INSERT INTO notifications (profile_id, kind, title, body, href)
             VALUES ($1, 'welcome', $2, $3, '/portal/academy')`,
            [
              profileId,
              "Welcome to the Embassy family",
              "Your account is ready. Start with the Foundation Series in the Teaching Academy, and set your leaderboard preference in your profile at any time.",
            ],
          )
          .catch(() => undefined);
        await audit(deps.query, "auth.google_registered", profileId, "Member account created via Google sign-in (role: member)");
      } else {
        profileId = plan.profileId;
        const profile = await loadProfile(deps.query, profileId);
        if (!profile || profile.status !== "active") {
          return fail("google_refused", "This account is not active. Please contact the church office.");
        }
        if (plan.action === "link_and_sign_in" && plan.via === "signed_in_session") {
          await linkIdentity(deps.query, profileId, claims);
          linked = true;
          await audit(deps.query, "auth.google_linked", profileId, "Google identity linked from a signed-in session");
        } else {
          await deps.query
            .query(
              `UPDATE external_identities SET last_seen_at = now() WHERE provider = 'google' AND provider_subject = $1`,
              [claims.sub],
            )
            .catch(() => undefined);
        }
      }

      const profile = await loadProfile(deps.query, profileId);
      if (!profile) return fail("google_token", "Google sign-in could not be completed.");

      if (profile.mfa_enabled) {
        const pendingToken = randomToken(32);
        await deps.query.query(
          `INSERT INTO mfa_pending_logins (profile_id, token_hash, expires_at)
           VALUES ($1, $2, $3)`,
          [profileId, hashToken(pendingToken), new Date(now().getTime() + 10 * 60_000)],
        );
        await audit(deps.query, "auth.google_mfa_pending", profileId, "Google sign-in awaiting second factor");
        return { kind: "mfa_pending", profileId, pendingToken, next };
      }

      const token = await deps.createSession(profileId);
      await audit(deps.query, linked ? "auth.google_sign_in_linked" : "auth.sign_in", profileId, "Signed in with Google");
      void created;
      return { kind: "session", profileId, token, next: consumed.mode === "link" ? "/account/security?linked=google" : next, linked, created };
    },

    /** Second factor after Google: TOTP or a one-time recovery code. */
    async completeMfa(
      pendingToken: string,
      proof: { totp: string; recoveryCode: string },
      verifySecondFactor: (profileId: string, proof: { totp: string; recoveryCode: string }) => Promise<boolean>,
    ): Promise<GoogleSignInOutcome> {
      const rows = await deps.query.query<{ id: string; profile_id: string }>(
        `UPDATE mfa_pending_logins SET used_at = now()
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
          RETURNING id, profile_id`,
        [hashToken(pendingToken)],
      );
      // NOTE: consuming before verifying means a wrong code burns the pending
      // login. That is deliberate: the pending token is a credential-like
      // secret and guessing second factors against it must be one-shot. The
      // user simply restarts Google sign-in.
      const pending = rows[0];
      if (!pending) {
        return { kind: "redirect_login", error: "google_mfa", message: "That sign-in has expired. Please sign in with Google again." };
      }
      const ok = await verifySecondFactor(pending.profile_id, proof);
      if (!ok) {
        await audit(deps.query, "auth.google_mfa_failed", pending.profile_id, "Second factor after Google sign-in failed");
        return { kind: "redirect_login", error: "google_mfa", message: "That verification code is not valid. Please sign in again." };
      }
      const token = await deps.createSession(pending.profile_id);
      await audit(deps.query, "auth.google_sign_in", pending.profile_id, "Signed in with Google + second factor");
      return { kind: "session", profileId: pending.profile_id, token, next: "/portal", linked: true, created: false };
    },
  };
}

export function newOAuthAttempt(): { state: string; nonce: string } {
  return { state: randomToken(32), nonce: randomToken(32) };
}

export function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}
