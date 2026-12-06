import type { Metadata } from "next";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, Badge } from "@/components/ui";
import { Blocks } from "@/components/content/blocks";
import { getGivingChannels } from "@/lib/content";
import { PENDING_VERIFICATION } from "@/lib/church";

export const metadata: Metadata = {
  title: "Giving",
  description:
    "Giving to Overcomers Embassy Church International. Official giving channels are published once the church supplies them.",
};

export const revalidate = 300;

export default async function GivingPage() {
  const channels = await getGivingChannels();
  const approved = channels.filter(
    (channel) => channel.contentStatus === "verified" && channel.approvedAt,
  );

  return (
    <>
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
                  "No giving channel is published until the church has supplied its own giving details.",
                ],
              },
            ]}
          />

          <div className="mt-10">
            {approved.length === 0 ? (
              <div id="channels">
                <AwaitingConfirmation
                  subject={PENDING_VERIFICATION.giving.subject}
                  needs={PENDING_VERIFICATION.giving.needs}
                />
              </div>
            ) : (
              <div id="channels" className="space-y-3">
                {approved.map((channel) => (
                  <div key={channel.id} className="card p-5">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-lg text-fg">{channel.label}</h3>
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
            <p className="eyebrow">Current status</p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              Giving is <span className="font-semibold text-fg">not yet live</span> on this
              platform. Once the church supplies its giving channels, they will appear on this
              page and nowhere else.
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
