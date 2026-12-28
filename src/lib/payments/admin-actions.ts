"use server";

/**
 * Finance-administration actions for online giving: category management and
 * payment reconciliation. Every action requires finance.manage on the server
 * (assertPermission also enforces the super-admin MFA gate) and writes an
 * audit entry. Donor details are never copied into audit summaries.
 */
import { revalidatePath } from "next/cache";
import { q, queryOne } from "@/lib/db";
import { recordActivity } from "@/lib/audit";
import { assertPermission, actionErrorMessage } from "@/lib/auth/guards";
import { paymentConfig } from "./config";
import { defaultPaymentService } from "./service";
import { validateCategoryInput } from "./categories";

export interface PaymentAdminState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
}

const VALUE_PATTERN = /^[a-z][a-z0-9_-]{1,39}$/;

/** Create or update (label/description/order) a giving category. */
export async function saveGivingCategoryAction(
  _prev: PaymentAdminState | null,
  formData: FormData,
): Promise<PaymentAdminState> {
  try {
    const actor = await assertPermission("finance.manage");
    const value = String(formData.get("value") ?? "").trim().toLowerCase();
    const label = String(formData.get("label") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim() || null;
    const sortOrderRaw = Number(String(formData.get("sortOrder") ?? "100"));
    const sortOrder = Number.isFinite(sortOrderRaw) ? Math.min(999, Math.max(0, Math.trunc(sortOrderRaw))) : 100;
    const fieldErrors = validateCategoryInput({ value, label });
    if (Object.keys(fieldErrors).length > 0) {
      return { ok: false, message: "Please correct the highlighted fields.", fieldErrors };
    }
    if (!VALUE_PATTERN.test(value)) {
      return { ok: false, fieldErrors: { value: "Use lowercase letters, digits, hyphens or underscores." } };
    }
    await q(
      `INSERT INTO giving_categories (value, label, description, sort_order, created_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (value) DO UPDATE
         SET label = EXCLUDED.label, description = EXCLUDED.description,
             sort_order = EXCLUDED.sort_order, updated_at = now()`,
      [value, label, description, sortOrder, actor.id],
    );
    await recordActivity(actor, {
      action: "giving.category_saved",
      entityType: "giving_category",
      entityId: value,
      summary: `Giving category "${value}" saved`,
    });
    revalidatePath("/admin/giving");
    revalidatePath("/admin/giving/categories");
    revalidatePath("/giving");
    return { ok: true, message: `Category "${label}" saved.` };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Activate/deactivate a category for NEW payments (history is untouched). */
export async function setGivingCategoryActiveAction(formData: FormData): Promise<void> {
  const actor = await assertPermission("finance.manage");
  const value = String(formData.get("value") ?? "");
  const active = formData.get("active") === "on";
  if (!VALUE_PATTERN.test(value)) return;
  await q(
    `UPDATE giving_categories SET is_active = $2, updated_at = now() WHERE value = $1`,
    [value, active],
  );
  await recordActivity(actor, {
    action: active ? "giving.category_activated" : "giving.category_deactivated",
    entityType: "giving_category",
    entityId: value,
    summary: `Giving category "${value}" ${active ? "activated" : "deactivated"} for new payments`,
  });
  revalidatePath("/admin/giving/categories");
  revalidatePath("/giving");
}

/**
 * Re-verify one online payment with the provider and apply the outcome.
 * Idempotent: a succeeded payment stays succeeded, and no second receipt
 * can be issued by pressing this twice.
 */
export async function reconcilePaymentAction(
  _prev: PaymentAdminState | null,
  formData: FormData,
): Promise<PaymentAdminState> {
  try {
    const actor = await assertPermission("finance.manage");
    const reference = String(formData.get("reference") ?? "").trim();
    if (!/^OECI-PAY-[0-9]{8}-[0-9a-f]{16,64}$/.test(reference)) {
      return { ok: false, message: "Choose a payment to reconcile." };
    }
    const exists = await queryOne<{ id: string }>(
      "SELECT id FROM payment_transactions WHERE our_reference = $1",
      [reference],
    );
    if (!exists) return { ok: false, message: "Payment not found." };
    const service = defaultPaymentService();
    const status = await service.verifyAndApply(reference, { source: "admin" });
    if (!status) return { ok: false, message: "Payment not found." };
    await recordActivity(actor, {
      action: "payment.reconciled",
      entityType: "payment_transaction",
      entityId: exists.id,
      summary: `Re-verified with provider; status is now ${status.status}`,
      metadata: { reference },
    });
    revalidatePath("/admin/giving");
    revalidatePath("/admin/reports");
    const hint =
      paymentConfig().mode === "disabled"
        ? " The provider is not configured, so the stored status is shown."
        : "";
    return { ok: true, message: `Payment ${reference} is ${status.status}.${hint}` };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
