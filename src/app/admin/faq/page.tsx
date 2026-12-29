import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice } from "@/components/ui";
import { FaqForm, FaqStatusForm } from "@/components/admin/ops-forms";
import { categoryLabel, listAllFaqs } from "@/lib/ops/faq";

export const metadata = { title: "Public FAQ" };
export const dynamic = "force-dynamic";

export default async function FaqAdminPage() {
  await requireAdmin("faq.manage");
  const faqs = await listAllFaqs();
  const published = faqs.filter((faq) => faq.status === "published").length;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Public FAQ</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Answers are written by an administrator and published after review. The public page shows
          published answers only — a draft answer, or one the Church Assistant drafted, cannot appear
          without someone publishing it here.
        </p>
      </header>

      <Notice tone="info">
        Keep answers to facts the church has confirmed: service times, location, giving methods,
        Academy access. Do not answer with details that have not been supplied. Editing a published
        answer returns it to draft until the updated wording is reviewed and published again.
      </Notice>

      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.4fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">New answer</h2>
          <div className="mt-4">
            <FaqForm />
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">
              Answers ({faqs.length}) · {published} published
            </h2>
          </div>
          {faqs.length === 0 ? (
            <div className="p-5">
              <EmptyState title="No answers yet" body="Write the first answer to a question visitors actually ask." />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {faqs.map((faq) => (
                <li key={faq.id} className="space-y-2 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-fg">{faq.question}</p>
                    <Badge tone={faq.status === "published" ? "success" : "neutral"}>{faq.status}</Badge>
                    <Badge tone="neutral">{categoryLabel(faq.category)}</Badge>
                  </div>
                  <p className="line-clamp-3 text-[11.5px] leading-relaxed text-muted">{faq.answer}</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <FaqStatusForm id={faq.id} status={faq.status} />
                    <details className="min-w-0 flex-1">
                      <summary className="w-fit cursor-pointer text-[11.5px] font-medium text-accent">
                        Edit answer
                      </summary>
                      <div className="mt-3 rounded-xl border border-rule bg-surface p-4">
                        <FaqForm faq={faq} />
                      </div>
                    </details>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
