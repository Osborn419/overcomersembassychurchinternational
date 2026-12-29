import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/auth/session";
import { requiresMfaEnrolment } from "@/lib/governance";
import { MfaPanel } from "@/components/portal/mfa-panel";
import { RecoveryPanel } from "@/components/portal/recovery-panel";
import { LogoMark } from "@/components/brand/logo";
import { Notice } from "@/components/ui";
import { LogoutButton } from "@/components/portal/logout-button";
import { GoogleLinkPanel } from "@/components/portal/google-link-panel";
import { googleConfig } from "@/lib/auth/google";
import {
  getGoogleIdentity,
  listUserSessions,
  revokeOtherSessionsAction,
  revokeSessionAction,
} from "@/lib/auth/account-actions";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Two-step verification",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * Enrolment surface for the SUPER ADMIN MFA gate.
 *
 * Deliberately uses `getActor()` rather than `requireActor()`/`requireAdmin()`:
 * those guards redirect here, so calling them would loop. This page is one of
 * the few an unenrolled super admin may reach, and it must stay reachable —
 * otherwise the gate would be a lockout.
 *
 * Recovery codes ARE part of this flow. They are shown to the protected owner
 * only, and losing the last one degrades this page's status banner rather than
 * blocking access — an owner who could not reach this page could not issue
 * replacements, which would be exactly the lockout recovery codes prevent.
 */
export default async function SecurityPage() {
  const actor = await getActor();
  if (!actor) redirect("/login?next=%2Faccount%2Fsecurity");

  const needsMfa = requiresMfaEnrolment(actor);

  const { ownerSecurityStatus } = await import("@/lib/governance");
  const status = await ownerSecurityStatus(actor.id);
  const google = googleConfig();
  const googleIdentity = google.configured
    ? await getGoogleIdentity(actor.id).catch(() => null)
    : null;
  const sessions = await listUserSessions(actor.id).catch(() => []);

  return (
    <div className="min-h-svh bg-canvas px-5 py-12">
      <div className="mx-auto max-w-lg">
        <Link href="/portal" className="mb-8 inline-flex items-center gap-2.5">
          <LogoMark size={30} className="text-fg" />
          <span className="font-display text-[14px] text-fg">Overcomers Embassy</span>
        </Link>

        {needsMfa && (
          <div className="mb-5">
            <Notice tone="warning" title="Administration is locked until two-step verification is on">
              As the Head Pastor, your account holds the highest level of access. Until two-step
              verification is enabled, administrative pages and actions remain unavailable — even
              by typing the address directly. Set it up below, then sign in again.
            </Notice>
          </div>
        )}

        <div className="card p-6 sm:p-8">
          <h1 className="font-display text-xl text-fg">Two-step verification</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            Use an authenticator app (Google Authenticator, Authy, 1Password). After enabling it you
            will be asked for a six-digit code at each sign-in.
          </p>
          <div className="mt-6">
            <MfaPanel enabled={actor.mfaEnabled} />
          </div>
        </div>

        {status.isOwner && (
          <>
            {status.warnings.length > 0 && (
              <div className="mt-5">
                <Notice tone="warning" title="This account is not fully secured">
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {status.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </Notice>
              </div>
            )}
            {status.warnings.length === 0 && (
              <div className="mt-5">
                <Notice tone="success" title="This account is fully secured">
                  Two-step verification is on and unused recovery codes remain.
                </Notice>
              </div>
            )}

            <RecoveryPanel
              remaining={status.remainingRecoveryCodes}
              total={10}
              isOwner={status.isOwner}
            />
          </>
        )}

        {google.configured && (
          <div className="mt-5">
            <GoogleLinkPanel
              linkedEmail={googleIdentity?.email ?? null}
              linkedAt={googleIdentity?.linkedAt ?? null}
            />
          </div>
        )}

        <section className="card mt-5 p-6 sm:p-8" aria-label="Active sessions">
          <h2 className="font-display text-lg text-fg">Active sessions</h2>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            Every device signed in to this account. Revoke anything you do not recognise —
            a revoked device is signed out immediately.
          </p>
          {sessions.length === 0 ? (
            <p className="mt-4 text-[12.5px] text-muted">No active sessions are recorded.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {sessions.map((session) => (
                <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-fg">
                      {session.current ? "This device" : "Another device"}
                      {session.userAgent ? <span className="font-normal text-muted"> · {session.userAgent.slice(0, 80)}</span> : null}
                    </p>
                    <p className="text-[11.5px] text-muted">
                      Signed in {session.createdAt.slice(0, 10)} · last active {session.lastSeenAt.slice(0, 16).replace("T", " ")}
                    </p>
                  </div>
                  {!session.current && (
                    <form action={revokeSessionAction}>
                      <input type="hidden" name="sessionId" value={session.id} />
                      <button type="submit" className="btn btn-ghost btn-sm">Revoke</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
          {sessions.filter((s) => !s.current).length > 0 && (
            <form action={revokeOtherSessionsAction} className="mt-4">
              <button type="submit" className="btn btn-outline btn-sm">Sign out all other devices</button>
            </form>
          )}
        </section>

        <div className="mt-6 text-center">
          <LogoutButton />
        </div>
      </div>
    </div>
  );
}
