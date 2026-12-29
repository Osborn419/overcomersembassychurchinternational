/**
 * Finance CSV export.
 *
 * Restricted to `finance.manage` — not merely `finance.view` — because the rows
 * carry donor names and phone numbers. Every export writes an audit entry naming
 * the period and the acting administrator, so a download is traceable.
 */
import { getActor } from "@/lib/auth/session";
import { can } from "@/lib/rbac";
import { recordActivity } from "@/lib/audit";
import { givingCsv, listGiving } from "@/lib/ops/finance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request): Promise<Response> {
  const actor = await getActor();
  if (!actor) return new Response("Sign in to export giving records.", { status: 401 });
  if (!can(actor, "finance.manage")) {
    return new Response("Your role cannot export giving records.", { status: 403 });
  }

  const url = new URL(request.url);
  const to = url.searchParams.get("to") ?? "";
  const from = url.searchParams.get("from") ?? "";
  const method = url.searchParams.get("method") ?? undefined;
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) {
    return new Response("A from and to date are required (YYYY-MM-DD).", { status: 400 });
  }
  if (from > to) return new Response("The start date must be on or before the end date.", { status: 400 });
  if ((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000 > 366) {
    return new Response("Export one year at a time.", { status: 400 });
  }

  const rows = await listGiving(from, to, method);
  await recordActivity(actor, {
    action: "giving.exported",
    entityType: "giving_record",
    summary: `Giving exported for ${from} → ${to} (${rows.length} rows)`,
  });

  return new Response(givingCsv(rows), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="oec giving ${from} to ${to}.csv"`.replaceAll(" ", "-"),
      "cache-control": "no-store",
    },
  });
}
