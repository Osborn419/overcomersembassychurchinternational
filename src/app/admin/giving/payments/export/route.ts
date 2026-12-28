/**
 * Online-payments CSV export. finance.manage only (rows carry donor names
 * and provider references), audited like the ledger export.
 */
import { getActor } from "@/lib/auth/session";
import { can } from "@/lib/rbac";
import { recordActivity } from "@/lib/audit";
import { listRecentPayments, paymentsCsv } from "@/lib/payments/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const actor = await getActor();
  if (!actor) return new Response("Sign in to export online payments.", { status: 401 });
  if (!can(actor, "finance.manage")) {
    return new Response("Your role cannot export online payments.", { status: 403 });
  }
  const rows = await listRecentPayments(1000);
  await recordActivity(actor, {
    action: "giving.payments_exported",
    entityType: "payment_transaction",
    summary: `Online payments exported (${rows.length} rows)`,
  });
  return new Response(paymentsCsv(rows), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="oeci-online-payments.csv"',
      "cache-control": "no-store",
    },
  });
}
