import { connection } from "next/server";
import { listActivePromotions } from "@/lib/promotions/store";
import { safePromotionDestination, type PromotionSlot } from "@/lib/promotions/model";

/**
 * Request-time public placement. `connection()` keeps the clock-sensitive read
 * out of the production build; the store also verifies the migration ledger in
 * production. Ineligible campaigns never render an empty promotional shell.
 */
export async function PromotionPlacements({
  slot,
  className = "",
}: {
  slot: PromotionSlot;
  className?: string;
}) {
  await connection();
  const promotions = await listActivePromotions(slot).catch(() => []);
  const eligible = promotions.flatMap((promotion) => {
    try {
      return [{ ...promotion, safeDestination: safePromotionDestination(promotion.destinationUrl) }];
    } catch {
      return [];
    }
  });
  if (eligible.length === 0) return null;

  return (
    <section
      aria-label="Church promotion"
      data-testid="promotion-placement"
      data-promotion-slot={slot}
      className={`bg-canvas py-8 ${className}`}
    >
      <div className="container-page">
        <div className="grid gap-4 sm:grid-cols-2">
          {eligible.map((promotion) => {
            const external = promotion.safeDestination.startsWith("https:");
            return (
              <article
                key={promotion.placementId}
                data-testid="promotion-campaign-card"
                data-promotion-id={promotion.id}
                className="overflow-hidden rounded-[18px] border border-rule bg-surface"
              >
                <a
                  href={promotion.safeDestination}
                  target={external ? "_blank" : undefined}
                  rel={external ? "noopener noreferrer" : undefined}
                  className="flex h-full flex-col gap-4 p-5 transition-colors hover:bg-subtle/60 sm:flex-row sm:items-center"
                >
                  {promotion.mediaUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={promotion.mediaUrl}
                      alt=""
                      loading="lazy"
                      className="h-32 w-full shrink-0 rounded-[12px] border border-rule object-cover sm:h-24 sm:w-24"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--t-accent)]">
                      From the Embassy
                    </p>
                    <h2 className="mt-1 font-display text-xl leading-snug text-fg">{promotion.title}</h2>
                    {promotion.description && (
                      <p className="mt-2 line-clamp-2 text-[12.5px] leading-relaxed text-muted">
                        {promotion.description}
                      </p>
                    )}
                    <span className="mt-3 inline-block text-[12px] font-semibold text-[color:var(--t-accent)] underline underline-offset-4">
                      View campaign
                    </span>
                  </div>
                </a>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
