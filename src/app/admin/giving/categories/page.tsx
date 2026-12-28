import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { Badge, EmptyState, Notice } from "@/components/ui";
import { SaveCategoryForm } from "@/components/admin/payment-admin-forms";
import { setGivingCategoryActiveAction } from "@/lib/payments/admin-actions";
import { can } from "@/lib/rbac";
import Link from "next/link";

export const metadata = { title: "Giving categories" };
export const dynamic = "force-dynamic";

export default async function GivingCategoriesPage() {
  const actor = await requireAdmin("finance.view");
  const canManage = can(actor, "finance.manage");
  const categories = await q<{
    value: string;
    label: string;
    description: string | null;
    is_active: boolean;
    sort_order: number;
  }>(
    `SELECT value, label, description, is_active, sort_order
       FROM giving_categories ORDER BY sort_order ASC, label ASC`,
  ).catch(() => []);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11.5px]"><Link href="/admin/giving" className="text-gold-deep hover:underline">← Giving and reconciliation</Link></p>
        <h1 className="mt-1 font-display text-2xl text-fg">Giving categories</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Purposes offered on the online giving form. Deactivating a category stops new
          payments to it; recorded history never changes.
        </p>
      </header>

      {!canManage && (
        <Notice tone="warning">Your role can view giving information but not change categories. "Record and reconcile giving" is required.</Notice>
      )}

      {categories.length === 0 ? (
        <EmptyState title="No categories yet" body="Run migration 018, or add the first category below." />
      ) : (
        <section className="card overflow-hidden">
          <ul className="divide-y divide-line">
            {categories.map((category) => (
              <li key={category.value} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-[13px] font-semibold text-fg">{category.label}</p>
                    <Badge tone={category.is_active ? "success" : "neutral"}>{category.is_active ? "Active" : "Inactive"}</Badge>
                    <span className="text-[11px] text-muted">{category.value}</span>
                  </div>
                  {category.description && <p className="mt-0.5 text-[12px] text-muted">{category.description}</p>}
                </div>
                {canManage && (
                  <form action={setGivingCategoryActiveAction} className="flex items-center gap-2">
                    <input type="hidden" name="value" value={category.value} />
                    <label className="flex items-center gap-1.5 text-[11.5px] text-muted">
                      <input type="checkbox" name="active" defaultChecked={category.is_active} />
                      Active for new payments
                    </label>
                    <button type="submit" className="btn btn-ghost btn-sm">Save</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canManage && (
        <div className="space-y-5">
          <SaveCategoryForm />
          {categories.map((category) => (
            <SaveCategoryForm
              key={category.value}
              initial={{ value: category.value, label: category.label, description: category.description, sortOrder: category.sort_order }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
