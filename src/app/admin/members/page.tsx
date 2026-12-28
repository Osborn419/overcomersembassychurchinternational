import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { Badge, ButtonLink } from "@/components/ui";
import { MemberStatusForm } from "@/components/admin/admin-forms";
import { IssueResetLinkForm } from "@/components/admin/reset-link-form";
import { can } from "@/lib/rbac";
import { roleLabel } from "@/lib/rbac";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Members" };
export const dynamic = "force-dynamic";

export default async function MembersAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; role?: string; status?: string }>;
}) {
  const actor = await requireAdmin("members.view");
  const params = await searchParams;
  const search = (params.q ?? "").trim();
  const role = params.role ?? "";
  const status = params.status ?? "";

  const members = readRows<{
    id: string;
    full_name: string;
    email: string;
    role: string;
    status: string;
    country: string | null;
    city: string | null;
    leaderboard_consent: boolean;
    created_at: string;
    last_login_at: string | null;
    attempt_count: number;
  }>(
    await q(
      `SELECT p.id, p.full_name, p.email, p.role, p.status, p.country, p.city,
              p.leaderboard_consent, p.created_at, p.last_login_at,
              COALESCE((SELECT COUNT(*)::int FROM attempts a WHERE a.profile_id = p.id AND a.status='submitted'), 0) AS attempt_count
         FROM profiles p
        WHERE ($1 = '' OR p.full_name ILIKE '%' || $1 || '%' OR p.email ILIKE '%' || $1 || '%')
          AND ($2 = '' OR p.role = $2)
          AND ($3 = '' OR p.status = $3)
        ORDER BY p.created_at DESC
        LIMIT 200`,
      [search, role, status],
    ),
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-fg">Members</h1>
          <p className="mt-1 text-[13px] text-muted">
            {members.length} record{members.length === 1 ? "" : "s"} shown. Personal data — access is logged.
          </p>
        </div>
        <form className="flex flex-wrap items-end gap-2" method="get">
          <input
            name="q"
            defaultValue={search}
            placeholder="Search name or email"
            className="field-input !min-h-9 !w-48 !py-1.5 !text-[12.5px]"
          />
          <select name="role" aria-label="Filter by role" defaultValue={role} className="field-input !min-h-9 !w-auto !py-1.5 !text-[12.5px]">
            <option value="">All roles</option>
            <option value="member">Members</option>
            <option value="content_admin">Content</option>
            <option value="media_admin">Media</option>
            <option value="quiz_admin">Quiz</option>
            <option value="events_admin">Events</option>
            <option value="membership_admin">Membership</option>
            <option value="finance_admin">Finance</option>
            <option value="pastoral_team">Pastoral</option>
          </select>
          <select name="status" aria-label="Filter by status" defaultValue={status} className="field-input !min-h-9 !w-auto !py-1.5 !text-[12.5px]">
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="pending">Pending</option>
          </select>
          <button type="submit" className="btn btn-outline btn-sm">
            Filter
          </button>
        </form>
      </header>

      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table min-w-[960px]">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Status</th>
                <th>Location</th>
                <th>Assessments</th>
                <th>Leaderboard</th>
                <th>Joined</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id}>
                  <td>
                    <p className="font-medium text-fg">{member.full_name}</p>
                    <p className="text-[11px] text-muted">{member.email}</p>
                  </td>
                  <td className="text-[11.5px] text-muted">{roleLabel(member.role)}</td>
                  <td>
                    <Badge
                      tone={
                        member.status === "active" ? "success" : member.status === "pending" ? "gold" : "warn"
                      }
                    >
                      {member.status}
                    </Badge>
                  </td>
                  <td className="text-[11.5px] text-muted">
                    {[member.city, member.country].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="text-[12px] text-muted">{member.attempt_count}</td>
                  <td>
                    <Badge tone={member.leaderboard_consent ? "success" : "neutral"}>
                      {member.leaderboard_consent ? "Named" : "Private"}
                    </Badge>
                  </td>
                  <td className="text-[11.5px] text-muted">{formatInTimezone(member.created_at)}</td>
                  <td className="text-right">
                    {member.role !== "super_admin" && (
                      <MemberStatusForm profileId={member.id} status={member.status} />
                    )}
                    {can(actor, "members.manage") && member.role !== "super_admin" && (
                      <IssueResetLinkForm profileId={member.id} />
                    )}
                  </td>
                </tr>
              ))}
              {members.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[12.5px] text-muted">
                    No members match those filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <p className="text-[11.5px] leading-relaxed text-muted">
        Leaderboard consent is controlled by each member in their own profile. Administrators can see
        the setting but cannot change it on a member&apos;s behalf.
      </p>
    </div>
  );
}
