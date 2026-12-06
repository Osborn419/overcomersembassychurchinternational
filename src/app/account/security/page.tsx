import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/auth/session";
import { requiresMfaEnrolment } from "@/lib/governance";
import { MfaPanel } from "@/components/portal/mfa-panel";
import { LogoMark } from "@/components/brand/logo";
import { Notice } from "@/components/ui";
import { LogoutButton } from "@/components/portal/logout-button";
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
 * Recovery codes are NOT part of this flow yet. They are Phase 2, and the
 * platform must not be treated as production-ready until they exist.
 */
export default async function SecurityPage() {
  const actor = await getActor();
  if (!actor) redirect("/login?next=%2Faccount%2Fsecurity");

  const needsMfa = requiresMfaEnrolment(actor);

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

        <div className="mt-5 rounded-xl border border-dashed border-rule bg-surface p-4">
          <p className="text-[11.5px] leading-relaxed text-muted">
            <strong className="text-fg">Recovery codes are not available yet.</strong> They belong
            to the next phase of work. Until they exist, this account is not considered
            production-ready — a lost authenticator would mean a locked account.
          </p>
        </div>

        <div className="mt-6 text-center">
          <LogoutButton />
        </div>
      </div>
    </div>
  );
}
