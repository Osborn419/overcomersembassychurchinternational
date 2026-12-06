import { requireSuperAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { PERMISSION_CATALOGUE, ROLES, ROLE_MAP, roleLabel } from "@/lib/rbac";
import { Badge } from "@/components/ui";
import {
  CreateAdministratorForm,
  RoleChangeForm,
  RemoveAdminForm,
  ResetPasswordForm,
} from "@/components/admin/admin-forms";
import { formatInTimezone } from "@/lib/academy/periods";
import { getOwner } from "@/lib/governance";

export const metadata = { title: "Administrators" };
export const dynamic = "force-dynamic";

export default async function AdministratorsPage() {
  const actor = await requireSuperAdmin();

  const owner = await getOwner();

  const admins = readRows<{
    id: string;
    full_name: string;
    email: string;
    role: string;
    status: string;
    last_login_at: string | null;
    must_change_password: boolean;
    created_at: string;
  }>(
    await q(
      `SELECT id, full_name, email, role, status, last_login_at, must_change_password, created_at
         FROM profiles
        WHERE role <> 'member'
        ORDER BY (role = 'super_admin') DESC, full_name ASC`,
    ),
  );

  // `super_admin` is never assignable here: ownership is designated once by
  // npm run owner:create and changes only through an explicit transfer.
  const assignable = ROLES.filter((role) => role.key !== "super_admin");
  const roles = assignable.map((role) => ({ value: role.key as string, label: role.label }));
  const createRoles = [
    { value: "", label: "Choose a role…" },
    ...assignable
      .filter((role) => role.key !== "member")
      .map((role) => ({ value: role.key as string, label: role.label })),
  ];

  const assigned: Record<string, number> = {};
  for (const admin of admins) assigned[admin.role] = (assigned[admin.role] ?? 0) + 1;

  const grouped = new Map<string, typeof PERMISSION_CATALOGUE>();
  for (const permission of PERMISSION_CATALOGUE) {
    grouped.set(permission.group, [...(grouped.get(permission.group) ?? []), permission]);
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Administrators &amp; permissions</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Only the Head Pastor (Super Admin) can create administrators, change roles or remove
          access. Every change is written to the activity log and immediately ends the affected
          person&apos;s sessions.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1.05fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Create an administrator</h2>
          <div className="mt-4">
            <CreateAdministratorForm roles={createRoles} />
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Roles in use</h2>
          <ul className="mt-3 space-y-2.5">
            {ROLES.filter((role) => role.key !== "member").map((role) => (
              <li key={role.key} className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[12.5px] font-medium text-fg">{role.label}</p>
                  <p className="text-[11px] leading-relaxed text-muted">{role.description}</p>
                </div>
                <Badge tone={role.key === "super_admin" ? "gold" : "neutral"}>
                  {assigned[role.key] ?? 0}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-rule px-5 py-4">
          <h2 className="text-[13px] font-semibold text-fg">Administrator accounts</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table min-w-[900px]">
            <thead>
              <tr>
                <th>Administrator</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th>Change role</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {admins.map((admin) => (
                <tr key={admin.id}>
                  <td>
                    <p className="font-medium text-fg">{admin.full_name}</p>
                    <p className="text-[11px] text-muted">{admin.email}</p>
                    {admin.must_change_password && (
                      <span className="mt-1 inline-block rounded bg-warn-bg px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-warn-fg">
                        Password change pending
                      </span>
                    )}
                  </td>
                  <td>
                    <Badge tone={admin.role === "super_admin" ? "gold" : "neutral"}>
                      {roleLabel(admin.role)}
                    </Badge>
                  </td>
                  <td>
                    <Badge tone={admin.status === "active" ? "success" : "warn"}>{admin.status}</Badge>
                  </td>
                  <td className="text-[11.5px] text-muted">
                    {admin.last_login_at ? formatInTimezone(admin.last_login_at) : "Never"}
                  </td>
                  <td>
                    {admin.id === actor.id ||
                    admin.role === "super_admin" ||
                    admin.id === owner?.profileId ? (
                      <span className="text-[11px] text-muted">
                        {admin.id === actor.id
                          ? "Your account"
                          : admin.id === owner?.profileId
                            ? "Protected owner"
                            : "Highest role"}
                      </span>
                    ) : (
                      <RoleChangeForm profileId={admin.id} currentRole={admin.role} roles={roles} />
                    )}
                  </td>
                  <td className="text-right">
                    {admin.id !== actor.id &&
                      admin.role !== "super_admin" &&
                      admin.id !== owner?.profileId && (
                      <div className="flex flex-col items-end gap-1.5">
                        <ResetPasswordForm profileId={admin.id} />
                        <RemoveAdminForm profileId={admin.id} />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-[13px] font-semibold text-fg">Permission catalogue</h2>
        <p className="mt-1 text-[12px] text-muted">
          Sensitive permissions are flagged. Only the Super Admin holds every one of them.
        </p>
        <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[...grouped.entries()].map(([group, permissions]) => (
            <div key={group}>
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-gold-deep">
                {group}
              </p>
              <ul className="mt-2 space-y-1.5">
                {permissions.map((permission) => (
                  <li key={permission.key} className="text-[11.5px] leading-relaxed text-ink/80">
                    <span className="font-medium">{permission.label}</span>
                    {permission.sensitive && (
                      <span className="ml-1.5 rounded bg-danger-bg px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-danger-fg">
                        sensitive
                      </span>
                    )}
                    <span className="block text-[10.5px] text-muted">{permission.description}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
