/**
 * Google account resolution plan — pure decision logic, no database.
 *
 * The takeover rule this module exists to enforce:
 *
 *   An email match alone NEVER signs anyone in or links an identity.
 *   If a Google profile's email matches an existing OECI account that has no
 *   Google identity linked yet, the person must first prove the existing
 *   account the established way (password, plus MFA where enabled) and then
 *   link Google from Account security while signed in. Only a `sub` that is
 *   already linked — or a signed-in session deliberately linking — or a
 *   brand-new registration may proceed straight to a session.
 *
 * Roles are never part of this decision: creating or linking an identity
 * cannot change `profiles.role`. A brand-new Google account is always a
 * member. Administrator and Head Pastor privileges come only from the
 * existing administrator workflows.
 */

export type GooglePlan =
  | { action: "sign_in"; profileId: string; via: "linked_subject" }
  | { action: "link_and_sign_in"; profileId: string; via: "signed_in_session" | "already_linked" }
  | { action: "create_member" }
  | {
      action: "require_password_then_link";
      profileId: string;
      reason: "email_matches_existing_account" | "identity_previously_unlinked";
    }
  | { action: "refuse"; reason: "inactive_profile" | "registration_closed" | "email_not_verified" | "identity_conflict" };

export interface GooglePlanInput {
  mode: "sign_in" | "link";
  /** Signed-in profile id when the flow was started from Account security. */
  actorProfileId: string | null;
  /** Profile this Google `sub` is already linked to (revoked rows excluded). */
  linkedProfileId: string | null;
  /** This `sub` was linked before and deliberately unlinked. */
  previouslyUnlinked: boolean;
  /** Profile whose normalised email matches the Google email, if any. */
  emailProfileId: string | null;
  emailVerified: boolean;
  /** Status of the profile that would be signed into (linked or email match). */
  targetProfileStatus: string | null;
  registrationsOpen: boolean;
}

export function planGoogleSignIn(input: GooglePlanInput): GooglePlan {
  // Deliberate linking while signed in: the session already proved the OECI
  // account; Google just proved the identity. Link unless the identity is
  // already bound to somebody else — that boundary prevents silent takeover
  // of another member's linked identity.
  if (input.mode === "link") {
    if (!input.actorProfileId) {
      return { action: "refuse", reason: "identity_conflict" };
    }
    if (input.linkedProfileId && input.linkedProfileId !== input.actorProfileId) {
      return { action: "refuse", reason: "identity_conflict" };
    }
    if (!input.emailVerified && input.linkedProfileId !== input.actorProfileId) {
      // Linking a fresh identity requires Google to vouch for the email.
      return { action: "refuse", reason: "email_not_verified" };
    }
    return {
      action: "link_and_sign_in",
      profileId: input.actorProfileId,
      via: input.linkedProfileId === input.actorProfileId ? "already_linked" : "signed_in_session",
    };
  }

  // Plain sign-in.
  if (input.linkedProfileId) {
    if (input.targetProfileStatus !== "active") {
      return { action: "refuse", reason: "inactive_profile" };
    }
    return { action: "sign_in", profileId: input.linkedProfileId, via: "linked_subject" };
  }

  if (input.previouslyUnlinked) {
    return {
      action: "require_password_then_link",
      profileId: input.emailProfileId ?? "",
      reason: "identity_previously_unlinked",
    };
  }

  if (input.emailProfileId) {
    // No auto-link on email match — see the module header.
    return {
      action: "require_password_then_link",
      profileId: input.emailProfileId,
      reason: "email_matches_existing_account",
    };
  }

  if (!input.emailVerified) return { action: "refuse", reason: "email_not_verified" };
  if (!input.registrationsOpen) return { action: "refuse", reason: "registration_closed" };
  return { action: "create_member" };
}

export function googleRefusalMessage(reason: Extract<GooglePlan, { action: "refuse" }>["reason"]): string {
  switch (reason) {
    case "inactive_profile":
      return "This account is not active. Please contact the church office.";
    case "registration_closed":
      return "Registration is currently closed. Please contact the church office to join.";
    case "email_not_verified":
      return "Google did not confirm ownership of this email address. Please use your account password instead.";
    case "identity_conflict":
      return "That Google account is already linked to a different member account. It was not linked here.";
  }
}
