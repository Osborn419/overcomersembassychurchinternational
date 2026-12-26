/**
 * Leadership report CSV.
 *
 * Built from the same `buildLeadershipReport` call the page renders, with the same
 * per-block permissions: a reports reader without finance rights gets no giving
 * rows at all (rather than empty ones). Each export is audited.
 */
import { getActor } from "@/lib/auth/session";
import { can } from "@/lib/rbac";
import { recordActivity } from "@/lib/audit";
import { buildLeadershipReport, reportCsv, resolveRange } from "@/lib/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const actor = await getActor();
  if (!actor) return new Response("Sign in to export reports.", { status: 401 });
  if (!can(actor, "reports.view")) {
    return new Response("Your role cannot export reports.", { status: 403 });
  }

  const url = new URL(request.url);
  const range = resolveRange({
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
  });

  const report = await buildLeadershipReport(range, {
    attendance: can(actor, "attendance.manage"),
    giving: can(actor, "finance.view"),
  });

  await recordActivity(actor, {
    action: "reports.exported",
    entityType: "report",
    summary: `Leadership report exported for ${range.label}`,
  });

  return new Response(reportCsv(report), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="oec-leadership-report-${range.from}-to-${range.to}.csv"`,
      "cache-control": "no-store",
    },
  });
}
