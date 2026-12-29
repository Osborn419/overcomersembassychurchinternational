import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice } from "@/components/ui";
import { getMinistries } from "@/lib/content";
import { MinistryForm, MinistryStatusForm } from "@/components/admin/ministry-forms";

export const metadata = { title: "Ministries & departments" };
export const dynamic = "force-dynamic";

export default async function MinistriesAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  await requireAdmin("ministries.manage");
  const params = await searchParams;
  const ministries = await getMinistries(true);
  const editing = ministries.find((ministry) => ministry.id === params.edit);

  const published = ministries.filter((ministry) => ministry.isPublished && ministry.contentStatus === "verified").length;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Ministries &amp; departments</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Manage the ministry listings that appear on the public OECI website. Drafts remain private until
          the church has verified and published their details.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <section className="card p-4">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">Total listings</p>
          <p className="mt-1 font-display text-2xl text-fg">{ministries.length}</p>
        </section>
        <section className="card p-4">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">Published</p>
          <p className="mt-1 font-display text-2xl text-fg">{published}</p>
        </section>
        <section className="card p-4">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">Draft / unpublished</p>
          <p className="mt-1 font-display text-2xl text-fg">{ministries.length - published}</p>
        </section>
      </div>

      <Notice tone="info">
        Publish only ministry names, descriptions and contact details that the church has confirmed.
        Do not add a leader's personal details without their approval.
      </Notice>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.15fr]">
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">All listings ({ministries.length})</h2>
          </div>
          {ministries.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No ministry listings yet"
                body="Create a draft for each ministry or department using the church-approved name and information."
              />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {ministries.map((ministry) => (
                <li key={ministry.id} className="space-y-2 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-fg">{ministry.name}</p>
                    <Badge tone={ministry.isPublished && ministry.contentStatus === "verified" ? "success" : "pending"}>
                      {ministry.isPublished && ministry.contentStatus === "verified" ? "published" : "draft"}
                    </Badge>
                    <Badge tone="neutral">{ministry.contentStatus}</Badge>
                  </div>
                  {ministry.summary && <p className="text-[11.5px] leading-relaxed text-muted">{ministry.summary}</p>}
                  <div className="flex flex-wrap items-center gap-4">
                    <a
                      href={`/admin/ministries?edit=${encodeURIComponent(ministry.id)}`}
                      className="text-[11px] font-semibold text-accent hover:underline"
                    >
                      Edit
                    </a>
                    <MinistryStatusForm
                      id={ministry.id}
                      isPublished={ministry.isPublished}
                      contentStatus={ministry.contentStatus}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold text-fg">{editing ? `Edit ${editing.name}` : "Add a ministry"}</h2>
              <p className="mt-1 text-[11px] text-muted">A public listing must be verified before it can be published.</p>
            </div>
            <a href="/ministries" target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-accent hover:underline">
              View public page ↗
            </a>
          </div>
          <MinistryForm
            key={editing?.id ?? "new"}
            ministry={
              editing
                ? {
                    id: editing.id,
                    name: editing.name,
                    summary: editing.summary,
                    body: editing.body,
                    leaderName: editing.leaderName,
                    contactEmail: editing.contactEmail,
                    sortOrder: editing.sortOrder,
                    isPublished: editing.isPublished,
                    contentStatus: editing.contentStatus,
                  }
                : undefined
            }
          />
          {editing && (
            <a href="/admin/ministries" className="mt-4 inline-block text-[11.5px] text-muted hover:text-fg">
              Cancel edit / add a new ministry
            </a>
          )}
        </section>
      </div>
    </div>
  );
}
