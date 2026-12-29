import { requireActor } from "@/lib/auth/guards";
import { getProfile } from "@/components/portal/data";
import { getBranches } from "@/lib/content";
import { ProfilePreferencesForm } from "@/components/forms/profile-form";
import { Badge } from "@/components/ui";
import Link from "next/link";
import { formatInTimezone } from "@/lib/academy/periods";
import { roleLabel } from "@/lib/rbac";
import { MfaPanel } from "@/components/portal/mfa-panel";

export const metadata = { title: "Profile & Privacy" };
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const actor = await requireActor("/portal/profile");
  const [profile, branches] = await Promise.all([getProfile(actor.id), getBranches()]);
  if (!profile) return null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Profile &amp; privacy</h1>
        <p className="mt-1 text-[13px] text-muted">Control what the church sees and what others see.</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Your details</h2>
          <div className="mt-4">
            <ProfilePreferencesForm
              profile={{
                fullName: profile.fullName,
                email: profile.email,
                phone: profile.phone,
                city: profile.city,
                displayName: profile.displayName,
                leaderboardConsent: profile.leaderboardConsent,
              }}
              branches={branches.map((branch) => ({ value: branch.id, label: branch.name }))}
            />
          </div>
        </section>

        <div className="space-y-4">
          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Account</h2>
            <dl className="mt-3 space-y-2.5 text-[12.5px]">
              <div className="flex justify-between">
                <dt className="text-muted">Role</dt>
                <dd className="font-medium text-fg">{roleLabel(profile.role)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Member since</dt>
                <dd className="font-medium text-fg">{formatInTimezone(profile.createdAt)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Two-step verification</dt>
                <dd>
                  {profile.mfaEnabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
                </dd>
              </div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/account/password" className="btn btn-outline btn-sm">
                Change password
              </Link>
            </div>
          </section>

          <MfaPanel enabled={profile.mfaEnabled} />

          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Your privacy</h2>
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              You choose whether other signed-in members see your name in the monthly ranking. This can be
              switched off at any time. Read the{" "}
              <Link href="/legal/privacy" className="link-underline text-gold-deep">
                privacy notice
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
