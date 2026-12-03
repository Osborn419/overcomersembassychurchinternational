import { requireAdmin } from "@/lib/auth/guards";
import { getBranches } from "@/lib/content";
import { Badge } from "@/components/ui";
import { BranchForm } from "@/components/admin/content-forms";
import { AwaitingConfirmation } from "@/components/ui";
import { PENDING_VERIFICATION } from "@/lib/church";

export const metadata = { title: "Branches" };
export const dynamic = "force-dynamic";

export default async function BranchesAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  await requireAdmin("branches.manage");
  const params = await searchParams;
  const branches = await getBranches(true);
  const editing = branches.find((branch) => branch.id === params.edit);

  const located = branches.filter((branch) => branch.latitude != null).length;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-ink">Branches &amp; locations</h1>
        <p className="mt-1 text-[13px] text-stone">
          {branches.length} branch{branches.length === 1 ? "" : "es"} · {located} with verified coordinates
        </p>
      </header>

      <AwaitingConfirmation
        subject={PENDING_VERIFICATION.branches.subject}
        needs={PENDING_VERIFICATION.branches.needs}
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_1.15fr]">
        <section className="card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="text-[13px] font-semibold text-ink">All branches</h2>
          </div>
          <ul className="divide-y divide-line">
            {branches.map((branch) => (
              <li key={branch.id} className="flex items-start justify-between gap-3 px-5 py-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-ink">{branch.name}</p>
                    {branch.isHeadquarters && <Badge tone="ink">HQ</Badge>}
                    <Badge tone={branch.contentStatus === "verified" ? "success" : "pending"}>
                      {branch.contentStatus === "verified" ? "verified" : "pending"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-stone">
                    {[branch.city, branch.country].filter(Boolean).join(", ") || "location pending"}
                    {branch.latitude != null && ` · ${branch.latitude}, ${branch.longitude}`}
                  </p>
                </div>
                <a
                  href={`/admin/branches?edit=${branch.id}`}
                  className="shrink-0 text-[11.5px] font-semibold text-gold-deep hover:underline"
                >
                  Edit
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">
            {editing ? `Edit ${editing.name}` : "Add a branch"}
          </h2>
          <div className="mt-4">
            <BranchForm
              key={editing?.id ?? "new"}
              branch={
                editing
                  ? {
                      id: editing.id,
                      name: editing.name,
                      city: editing.city,
                      region: editing.region,
                      country: editing.country,
                      addressLine: editing.addressLine,
                      latitude: editing.latitude,
                      longitude: editing.longitude,
                      phone: editing.phone,
                      email: editing.email,
                      isPublished: true,
                      contentStatus: editing.contentStatus,
                    }
                  : undefined
              }
            />
          </div>
          {editing && (
            <a href="/admin/branches" className="mt-3 inline-block text-[11.5px] text-stone hover:text-ink">
              Cancel edit / add a new branch
            </a>
          )}
        </section>
      </div>
    </div>
  );
}
