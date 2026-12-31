import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Badge } from "@/components/ui";
import { Blocks } from "@/components/content/blocks";
import { getGivingChannels } from "@/lib/content";
import { OnlineGivingForm } from "@/components/giving/online-giving-form";
import { paymentConfig } from "@/lib/payments/config";
import { listActiveGivingCategories } from "@/lib/payments/categories";
import { GIVING_ACCOUNTS, GIVING_SAFETY } from "@/lib/church";

export const metadata: Metadata = publicPageMetadata({
  title: "Giving",
  description:
    "Giving to Overcomers Embassy Church International through the church's two approved MTN Mobile Money accounts.",
  path: "/giving",
});

export const revalidate = 300;

export default async function GivingPage() {
  const channels = await getGivingChannels();
  /*
   * Online checkout appears ONLY when a provider is configured on the server
   * (test keys show a labelled sandbox; live keys plus the owner's approval
   * switch show live checkout). With no merchant account there is no form —
   * the manual Mobile Money accounts below remain the way to give.
   */
  const payments = paymentConfig();
  // Only render a public checkout when the configured provider supports the
  // on-page experience OECI promises. Hosted redirects are deliberately not
  // offered to donors from this page.
  const onPageCheckoutAvailable =
    payments.enabled && (payments.provider === "paystack" || payments.provider === "mock");
  let onlineCategories: { value: string; label: string }[] = [];
  if (payments.enabled && payments.mode !== "disabled") {
    const { q } = await import("@/lib/db");
    onlineCategories = await listActiveGivingCategories({
      query: (sql, params) => q(sql, params),
      exec: async () => undefined,
    }).catch(() => []);
    if (onlineCategories.length === 0) {
      const { catalogueCategories } = await import("@/lib/payments/categories");
      onlineCategories = catalogueCategories();
    }
  }
  const approved = channels.filter(
    (channel) => channel.contentStatus === "verified" && channel.approvedAt,
  );

  return (
    <>
      <Breadcrumbs trail={[{ name: "Giving", path: "/giving" }]} />

      <PageHero
        eyebrow="Partnership"
        title="Giving with joy, giving with integrity."
        intro="Your giving fuels the work of the Gospel — teaching, missions, pastoral care and the upkeep of the house of God. We publish only payment channels that the church has formally approved."
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_360px]">
        <div>
          <Blocks
            blocks={[
              {
                type: "h2",
                text: "Why we give",
              },
              {
                type: "p",
                text: "Giving is worship. In 2 Corinthians 9:7 the apostle writes that “each one must give as he has decided in his heart, not reluctantly or under compulsion, for God loves a cheerful giver.” We do not pressure, and we do not promise financial returns.",
              },
              {
                type: "quote",
                text: "Honour the LORD with your wealth and with the firstfruits of all your produce.",
                source: "Proverbs 3:9",
              },
              {
                type: "h2",
                text: "Our commitment to you",
              },
              {
                type: "ul",
                items: [
                  "No payment card data is stored on this platform — ever.",
                  "Every approved channel is recorded with the name of the approving officer.",
                  "Giving records are handled by the Finance Administrator only.",
                  "Both approved accounts are published in full, with their registered names, so a donor can verify the recipient before sending.",
                ],
              },
            ]}
          />

          {onPageCheckoutAvailable && onlineCategories.length > 0 && (
            <div className="mt-10" id="online">
              <h2 className="font-display text-xl text-fg">Give online</h2>
              <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">
                Pay by card or Mobile Money through the church&apos;s payment provider.
                You approve on your phone; a receipt is issued only after the payment
                is verified by the church&apos;s system.
              </p>
              <div className="mt-4">
                <OnlineGivingForm
                  categories={onlineCategories}
                  mode={payments.mode === "live" ? "live" : payments.mode === "mock" ? "mock" : "test"}
                />
              </div>
              {payments.mode !== "live" && (
                <p className="mt-2 text-[12px] text-muted">
                  Test mode: this is a sandbox for checking the flow — no real payment is taken.
                </p>
              )}
            </div>
          )}

          <div className="mt-10" id="channels">
            <h2 className="font-display text-xl text-fg">The two approved accounts</h2>
            <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">
              Both are MTN Mobile Money accounts held by the church. Give to either; they are
              published together so nobody has to ask which one is real.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {GIVING_ACCOUNTS.map((account) => (
                <div key={account.number} className="card p-5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
                      {account.network}
                    </p>
                    <Badge tone="success">Approved</Badge>
                  </div>
                  <p className="mt-3 font-display text-2xl tracking-wide text-fg">{account.number}</p>
                  <p className="mt-1 text-[13px] font-semibold text-fg-soft">{account.registeredName}</p>
                  <p className="mt-0.5 text-[12px] text-muted">Held for: {account.heldBy}</p>
                </div>
              ))}
            </div>

            <div className="mt-5 rounded-2xl border border-[color:var(--t-accent)]/40 bg-[color:var(--t-accent)]/[0.06] p-5">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
                {GIVING_SAFETY.headline}
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-fg-soft">{GIVING_SAFETY.body}</p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{GIVING_SAFETY.neverAsk}</p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{GIVING_SAFETY.reference}</p>
            </div>

            {approved.length > 0 && (
              <div className="mt-8 space-y-3">
                <h3 className="font-display text-lg text-fg">Other approved channels</h3>
                {approved.map((channel) => (
                  <div key={channel.id} className="card p-5">
                    <div className="flex items-center justify-between gap-3">
                      <h4 className="font-display text-base text-fg">{channel.label}</h4>
                      <Badge tone="success">Approved</Badge>
                    </div>
                    {channel.instructions && (
                      <p className="mt-2 whitespace-pre-line text-[13.5px] leading-relaxed text-muted">
                        {channel.instructions}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

          </div>
        </div>

        <aside className="space-y-5">
          <div className="card p-6">
            <p className="eyebrow">Where these came from</p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              Only the church’s two approved MTN Mobile Money accounts are published here.
              Online card, bank and international payment channels are offered only when the
              church has explicitly configured an approved provider.
            </p>
          </div>
          <div className="rounded-2xl border border-rule bg-subtle p-6">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-gold-deep">
              Financial integrity
            </p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              This platform never asks for card details, mobile-money PINs or one-time passwords. If
              anyone requests those claiming to represent the church, please contact the church
              office immediately.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
