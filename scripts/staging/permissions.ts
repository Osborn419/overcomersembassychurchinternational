/**
 * Permission audit for the staging rehearsal.
 *
 * Prints a JSON summary of what each role may do, computed by the same `rbac.ts`
 * the application uses — not by a copy of the table. The rehearsal asserts the two
 * properties that matter for the hierarchy: the Super Admin holds every permission
 * that exists, and no lower role holds either of the biography approval rights.
 */
import {
  PERMISSION_CATALOGUE,
  ROLES,
  permissionsForRole,
  can,
  type PermissionKey,
} from "../../src/lib/rbac";

const everyPermission = PERMISSION_CATALOGUE.map((entry) => entry.key as PermissionKey);

const roleMatrix = ROLES.map((role) => {
  const granted = permissionsForRole(role.key);
  return {
    role: role.key,
    label: role.label,
    permissions: granted,
    count: granted.length,
    missing: everyPermission.filter((permission) => !granted.includes(permission)),
  };
});

const superAdmin = roleMatrix.find((entry) => entry.role === "super_admin");
const contentAdmin = roleMatrix.find((entry) => entry.role === "content_admin");
const member = roleMatrix.find((entry) => entry.role === "member");

/** The shape the application builds for a signed-in actor, minus the database read. */
const actor = (role: string) => ({
  id: "00000000-0000-0000-0000-000000000001",
  email: "staging@example.invalid",
  fullName: "Staging Actor",
  role,
  status: "active",
  leaderboardConsent: false,
  mfaEnabled: true,
  permissions: permissionsForRole(role),
});

const assertions = {
  "super_admin holds every permission": superAdmin?.missing.length === 0,
  "super_admin may approve biography":
    can(actor("super_admin") as never, "biography.approve" as PermissionKey) === true,
  "super_admin may manage members":
    can(actor("super_admin") as never, "members.manage" as PermissionKey) === true,
  "content_admin may draft biography":
    can(actor("content_admin") as never, "biography.manage" as PermissionKey) === true,
  "content_admin may NOT approve biography":
    can(actor("content_admin") as never, "biography.approve" as PermissionKey) === false,
  "content_admin may NOT view finance":
    can(actor("content_admin") as never, "finance.view" as PermissionKey) === false,
  "member may NOT manage the church":
    can(actor("member") as never, "members.manage" as PermissionKey) === false,
  "a null actor may do nothing":
    can(null, "members.manage" as PermissionKey) === false,
};

console.log(
  JSON.stringify({
    permissionCount: everyPermission.length,
    roleMatrix,
    superAdminCount: superAdmin?.count ?? 0,
    contentAdminCount: contentAdmin?.count ?? 0,
    memberCount: member?.count ?? 0,
    assertions,
  }),
);
