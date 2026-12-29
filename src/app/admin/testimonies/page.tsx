import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice } from "@/components/ui";
import { TestimonyDecisionForm } from "@/components/admin/ops-forms";
import { TESTIMONY_STATUSES } from "@/lib/ops/testimonies";
import { q } from "@/lib/db";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Testimonies" };
export const dynamic = "force-dynamic";

type Row = {
  id: string;
  authorName: string;
  body: string;
  consentPublic: boolean;
  consentContact: boolean;
  status: string;
  reviewNote: string | null;
  createdAt: string;
};

export default async function TestimoniesAdminPage() {
  await requireAdmin("testimonies.review");
  const rows = await q<Row>(
    `SELECT id, author_name AS "authorName", body, consent_public AS "consentPublic",
            consent_contact AS "consentContact", status, review_note AS "reviewNote",
            created_at AS "createdAt"
       FROM testimonies ORDER BY created_at DESC LIMIT 100`,
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Testimonies</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Nothing is published without the author&apos;s explicit consent and a pastoral decision.
          A testimony marked private stays with the pastoral team and never appears on the public site.
        </p>
      </header>

      <Notice tone="warning">
        These pages contain personal accounts. Read them here only; do not copy them into email, SMS
        or the activity log.
      </Notice>

      {rows.length === 0 ? (
        <EmptyState
          title="No testimonies submitted yet"
          body="Submitted testimonies arrive here for review. The public page shows nothing until one is published."
        />
      ) : (
        <ul className="space-y-4">
          {rows.map((row) => (
            <li key={row.id} className="card space-y-3 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[12.5px] font-semibold text-fg">{row.authorName}</p>
                <Badge
                  tone={
                    row.status === "published"
                      ? "success"
                      : row.status === "private"
                        ? "ink"
                        : row.status === "rejected"
                          ? "warn"
                          : "pending"
                  }
                >
                  {TESTIMONY_STATUSES.find((entry) => entry.value === row.status)?.label ?? row.status}
                </Badge>
                <Badge tone={row.consentPublic ? "gold" : "neutral"}>
                  {row.consentPublic ? "Consented to publish" : "No public consent"}
                </Badge>
                {row.consentContact && <Badge tone="neutral">May be contacted</Badge>}
                <span className="text-[10.5px] text-muted">{formatInTimezone(row.createdAt)}</span>
              </div>
              <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-muted">{row.body}</p>
              {row.reviewNote && <p className="text-[11.5px] text-muted">Note: {row.reviewNote}</p>}
              <TestimonyDecisionForm id={row.id} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
