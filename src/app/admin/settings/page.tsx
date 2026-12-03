import { requireAdmin } from "@/lib/auth/guards";
import { getSettings } from "@/lib/content";
import { SaveSettingsForm } from "@/components/admin/admin-forms";
import { Notice } from "@/components/ui";
import { databaseUrl } from "@/lib/env";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsAdminPage() {
  await requireAdmin("settings.manage");
  const settings = await getSettings();

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-ink">Settings</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-stone">
          Scoring, timezone and privacy settings for the whole platform. Every change is recorded in the
          activity log.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">Platform settings</h2>
          <div className="mt-4">
            <SaveSettingsForm
              current={{
                timezone: settings.timezone,
                participationPoints: settings.scoring.participationPoints,
                perfectBonus: settings.scoring.perfectBonus,
                firstAttemptPassBonus: settings.scoring.firstAttemptPassBonus,
                minimumPoints: settings.minimumPoints,
                publicByDefault: settings.publicByDefault,
                registrationsOpen: settings.registrationsOpen,
              }}
            />
          </div>
        </section>

        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-ink">How recognition works</h2>
            <ol className="mt-3 space-y-2.5 text-[12px] leading-relaxed text-stone">
              <li>
                <span className="font-semibold text-ink">1. Collecting.</span> Scores accumulate through
                the month. Members see their own totals only.
              </li>
              <li>
                <span className="font-semibold text-ink">2. Pending approval.</span> When the month
                closes the ranking is frozen as a draft and sent to the Head Pastor.
              </li>
              <li>
                <span className="font-semibold text-ink">3. Approved.</span> An authorised reviewer
                confirms the winners, with the option to reorder or exclude a name.
              </li>
              <li>
                <span className="font-semibold text-ink">4. Published.</span> Only then are certificates,
                notifications and any public announcement issued.
              </li>
            </ol>
            <a href="/admin/recognition" className="mt-3 inline-block text-[11.5px] font-semibold text-gold-deep hover:underline">
              Open monthly recognition →
            </a>
          </section>

          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-ink">Data &amp; privacy</h2>
            <dl className="mt-3 space-y-2 text-[11.5px] leading-relaxed text-stone">
              <div>
                <dt className="font-semibold text-ink">Database</dt>
                <dd>
                  {databaseUrl()
                    ? "PostgreSQL (managed) — church-owned"
                    : "Local development database (PGlite)"}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Payment details</dt>
                <dd>Not collected. Giving channels publish only after written church approval.</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Prayer requests</dt>
                <dd>Never published. Visible only to the pastoral team.</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Backups</dt>
                <dd>
                  Configure nightly encrypted backups with the hosting provider once production
                  credentials are issued. Retention and restore drills are documented in
                  <span className="font-mono text-[10.5px]"> docs/</span>.
                </dd>
              </div>
            </dl>
          </section>

          <Notice tone="warning" title="Owner approval required">
            Production database, domain and hosting changes are performed only with the church
            owner&apos;s explicit approval.
          </Notice>
        </div>
      </div>
    </div>
  );
}
