/**
 * Role Based Access Control.
 *
 * The Head Pastor holds SUPER ADMIN — the only role that can create or remove
 * administrators, change permissions, or approve monthly winners for
 * recognition in the members’ portal. Every other role is a scoped subset.
 */

export type RoleKey =
  | "super_admin"
  | "content_admin"
  | "media_admin"
  | "quiz_admin"
  | "events_admin"
  | "membership_admin"
  | "finance_admin"
  | "pastoral_team"
  | "member";

export type PermissionKey =
  | "content.manage"
  | "content.publish"
  | "media.manage"
  | "teachings.manage"
  | "quizzes.manage"
  | "results.view"
  | "leaderboard.manage"
  | "leaderboard.approve"
  | "events.manage"
  | "events.approve"
  | "event.media.manage"
  | "promotions.manage"
  | "promotions.approve"
  | "audio.manage"
  | "audio.publish"
  | "ministries.manage"
  | "branches.manage"
  | "announcements.manage"
  | "messages.manage"
  | "members.view"
  | "members.manage"
  | "members.export"
  | "admins.view"
  | "admins.manage"
  | "prayer.respond"
  | "attendance.manage"
  | "visitors.manage"
  | "live.manage"
  | "faq.manage"
  | "biography.manage"
  | "biography.approve"
  | "testimonies.review"
  | "finance.manage"
  | "finance.view"
  | "reports.view"
  | "activity.view"
  | "settings.manage";

export interface RoleDefinition {
  key: RoleKey;
  label: string;
  description: string;
  permissions: PermissionKey[];
  isSystem: boolean;
  sortOrder: number;
}

const ALL_PERMISSIONS_EXCEPT: PermissionKey[] = [];

export const PERMISSION_CATALOGUE: {
  key: PermissionKey;
  label: string;
  group: string;
  description: string;
  sensitive?: boolean;
}[] = [
  { key: "content.manage", label: "Edit website content", group: "Content", description: "Draft and edit pages, beliefs and site copy." },
  { key: "content.publish", label: "Publish website content", group: "Content", description: "Take drafted content live on the public site." },
  { key: "media.manage", label: "Manage media & social links", group: "Content", description: "Sermons, podcast, YouTube and social accounts." },
  { key: "teachings.manage", label: "Manage teachings", group: "Academy", description: "Create, edit and publish Teaching Academy lessons." },
  { key: "quizzes.manage", label: "Manage quizzes", group: "Academy", description: "Build quizzes, questions and marking schemes." },
  { key: "results.view", label: "View member results", group: "Academy", description: "Review quiz attempts and scores (personal data).", sensitive: true },
  { key: "leaderboard.manage", label: "Manage monthly scoring", group: "Recognition", description: "Run scoring cycles and prepare rankings." },
  { key: "leaderboard.approve", label: "Approve monthly winners", group: "Recognition", description: "Pastoral sign-off before member recognition is issued.", sensitive: true },
  { key: "events.manage", label: "Manage events", group: "Programmes", description: "Programmes, registrations and capacity." },
  { key: "events.approve", label: "Confirm programmes for publication", group: "Programmes", description: "Review programmes submitted by an Events Administrator and approve or reject them for the public site. Approval is what publishes a programme.", sensitive: true },
  { key: "event.media.manage", label: "Manage programme media", group: "Programmes", description: "Add, replace and remove the banner, photographs and video attached to a programme." },
  { key: "promotions.manage", label: "Manage media & promotions", group: "Programmes", description: "Prepare campaigns, artwork, schedules and fixed placement slots. Submission does not publish." },
  { key: "promotions.approve", label: "Approve media promotions", group: "Governance", description: "Review and approve or reject campaign submissions before they can appear in a public placement.", sensitive: true },
  { key: "audio.manage", label: "Manage audio recordings", group: "Content", description: "Upload, edit, replace and organise audio recordings and preview them before publication." },
  { key: "audio.publish", label: "Publish audio recordings", group: "Content", description: "Publish or unpublish recordings in the public audio library.", sensitive: true },
  { key: "ministries.manage", label: "Manage ministries", group: "Church", description: "Ministries, departments and leaders." },
  { key: "branches.manage", label: "Manage branches", group: "Church", description: "Branch locations, GPS and service schedules." },
  { key: "announcements.manage", label: "Manage announcements", group: "Communication", description: "Church announcements and notifications." },
  { key: "messages.manage", label: "Handle contact messages", group: "Communication", description: "Read, assign, categorise and answer messages sent through the website contact form. Personal data — access is logged.", sensitive: true },
  { key: "members.view", label: "View members", group: "People", description: "See the member directory (limited fields).", sensitive: true },
  { key: "members.manage", label: "Manage members", group: "People", description: "Approve, suspend or update member accounts.", sensitive: true },
  { key: "members.export", label: "Export member data", group: "People", description: "Download member records for reporting.", sensitive: true },
  { key: "admins.view", label: "View administrators", group: "Governance", description: "See administrator accounts and roles." },
  { key: "admins.manage", label: "Create & remove administrators", group: "Governance", description: "Assign roles and change permissions.", sensitive: true },
  { key: "prayer.respond", label: "Respond to prayer requests", group: "Pastoral", description: "Read and respond to pastoral-team prayer requests. Especially-private requests are limited to the protected owner account in the staff view.", sensitive: true },
  { key: "attendance.manage", label: "Record attendance", group: "People", description: "Create services and programme registers, check members in, and correct a record with an audit entry.", sensitive: true },
  { key: "visitors.manage", label: "Follow up visitors", group: "People", description: "The first-time guest register: contact details, consent, follow-up owner and outcome. Personal data — access is logged.", sensitive: true },
  { key: "live.manage", label: "Manage the Live section", group: "Content", description: "Schedule streams, set the provider link and take the Live section on and off air. The page never claims a live state an administrator has not set.", sensitive: true },
  { key: "faq.manage", label: "Edit the public FAQ", group: "Communication", description: "Write answers to frequently asked questions and publish them after review." },
  { key: "biography.manage", label: "Manage the Head Pastor's biography", group: "Content", description: "Create and edit biography sections, maintain published wording live, verify fact references, and restore an earlier revision. First-publication approval remains separate.", sensitive: true },
  { key: "biography.approve", label: "Approve and publish the biography", group: "Governance", description: "Approve the exact wording of the Head Pastor's biography and take it live. Held by the Super Admin alone, because the Head Pastor is the only person who can approve a biography of himself.", sensitive: true },
  { key: "testimonies.review", label: "Review testimonies", group: "Pastoral", description: "Read submitted testimonies, confirm consent and approve, publish privately or decline. Personal data — access is logged.", sensitive: true },
  { key: "finance.manage", label: "Record and reconcile giving", group: "Finance", description: "Enter giving received by hand, reconcile Mobile Money references, verify records and export the ledger for the treasurer.", sensitive: true },
  { key: "finance.view", label: "View giving information", group: "Finance", description: "Giving channels, totals and settlement status. Amounts only — donor details need Record and reconcile giving.", sensitive: true },
  { key: "reports.view", label: "View reports", group: "Governance", description: "Membership, academy and engagement reports." },
  { key: "activity.view", label: "Review activity logs", group: "Governance", description: "Audit trail of administrative actions.", sensitive: true },
  { key: "settings.manage", label: "Manage system settings", group: "Governance", description: "Timezone, scoring rules and registration settings.", sensitive: true },
];

const ALL_PERMISSIONS = PERMISSION_CATALOGUE.map((p) => p.key);

export const ROLES: RoleDefinition[] = [
  {
    key: "super_admin",
    label: "Super Admin (Head Pastor)",
    description:
      "Highest authority. Full control of administrators, permissions, content, academy, results, recognition approval and settings.",
    permissions: ALL_PERMISSIONS.filter((p) => !ALL_PERMISSIONS_EXCEPT.includes(p)),
    isSystem: true,
    sortOrder: 0,
  },
  {
    key: "content_admin",
    label: "Content Administrator",
    description: "Writes and publishes website content, ministries and announcements.",
    permissions: ["content.manage", "content.publish", "ministries.manage", "announcements.manage", "media.manage", "promotions.manage", "audio.manage", "audio.publish", "messages.manage", "live.manage", "faq.manage", "biography.manage"],
    isSystem: true,
    sortOrder: 10,
  },
  {
    key: "media_admin",
    label: "Media Administrator",
    description:
      "Runs the sermon archive, podcast and official social channels, and prepares programme media (banner, photographs, video).",
    /*
     * `events.manage` is here so a media administrator can open the programme
     * editor the media sits in. It does not give them the right to put anything on
     * the public site: publishing needs `events.approve`, which only the Super
     * Admin holds.
     */
    permissions: ["media.manage", "audio.manage", "audio.publish", "content.manage", "announcements.manage", "events.manage", "event.media.manage", "promotions.manage", "live.manage"],
    isSystem: true,
    sortOrder: 20,
  },
  {
    key: "quiz_admin",
    label: "Quiz Administrator",
    description: "Builds teachings, quizzes and marking schemes; reviews results.",
    permissions: ["teachings.manage", "quizzes.manage", "results.view", "leaderboard.manage", "reports.view"],
    isSystem: true,
    sortOrder: 30,
  },
  {
    key: "events_admin",
    label: "Events Administrator",
    description:
      "Prepares programmes, their media, registrations and event communications. Submits each programme to the Super Admin for confirmation.",
    permissions: ["events.manage", "event.media.manage", "promotions.manage", "audio.manage", "announcements.manage", "reports.view", "messages.manage", "attendance.manage"],
    isSystem: true,
    sortOrder: 40,
  },
  {
    key: "membership_admin",
    label: "Membership Administrator",
    description: "Onboards members, manages profiles and branch assignment.",
    permissions: ["members.view", "members.manage", "announcements.manage", "reports.view", "messages.manage", "attendance.manage", "visitors.manage"],
    isSystem: true,
    sortOrder: 50,
  },
  {
    key: "finance_admin",
    label: "Finance Administrator",
    description: "Keeps the giving ledger: records money received, reconciles Mobile Money references and verifies records. No card or Mobile Money credentials are stored in the platform.",
    permissions: ["finance.view", "finance.manage", "reports.view"],
    isSystem: true,
    sortOrder: 60,
  },
  {
    key: "pastoral_team",
    label: "Pastoral Team",
    description: "Responds to private prayer requests and follows up with visitors.",
    permissions: ["prayer.respond", "members.view", "announcements.manage", "testimonies.review", "visitors.manage"],
    isSystem: true,
    sortOrder: 70,
  },
  {
    key: "member",
    label: "Member",
    description: "Access to the members' portal, Academy, quizzes and recognition.",
    permissions: [],
    isSystem: true,
    sortOrder: 100,
  },
];

export const ROLE_MAP = new Map(ROLES.map((role) => [role.key, role]));

export const ADMIN_ROLES: RoleKey[] = [
  "super_admin",
  "content_admin",
  "media_admin",
  "quiz_admin",
  "events_admin",
  "membership_admin",
  "finance_admin",
  "pastoral_team",
];

export function isAdminRole(role: string): boolean {
  return ADMIN_ROLES.includes(role as RoleKey);
}

export function roleLabel(role: string): string {
  return ROLE_MAP.get(role as RoleKey)?.label ?? role;
}

/**
 * Roles whose definition carries a permission.
 *
 * Used where a database row must be validated against the same source of truth
 * the session uses — for example, only an administrator whose role carries
 * `messages.manage` may be assigned a contact message.
 */
export function rolesWithPermission(permission: PermissionKey): RoleKey[] {
  return ROLES.filter((role) => role.permissions.includes(permission)).map((role) => role.key);
}

export function permissionsForRole(role: string): PermissionKey[] {
  return ROLE_MAP.get(role as RoleKey)?.permissions ?? [];
}

/** Session actor shape used across guards and the activity log. */
export interface Actor {
  id: string;
  email: string;
  fullName: string;
  role: RoleKey;
  status: string;
  branchId?: string | null;
  leaderboardConsent: boolean;
  mfaEnabled: boolean;
  /**
   * True when the account is still using a password issued by someone else
   * (a temporary administrator credential). Such an account may only reach the
   * password-change screen until it chooses its own password.
   */
  mustChangePassword?: boolean;
  permissions: PermissionKey[];
}

export function can(actor: Actor | null | undefined, permission: PermissionKey): boolean {
  if (!actor) return false;
  if (actor.role === "super_admin") return true;
  return actor.permissions.includes(permission);
}

export function canAny(actor: Actor | null | undefined, permissions: PermissionKey[]): boolean {
  return permissions.some((permission) => can(actor, permission));
}

export function isSuperAdmin(actor: Actor | null | undefined): boolean {
  return actor?.role === "super_admin";
}

/** Guard helper: throws a typed error the API layer converts to 403. */
export class ForbiddenError extends Error {
  status = 403;
  constructor(message = "You do not have permission to perform this action.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function requirePermission(actor: Actor | null | undefined, permission: PermissionKey): Actor {
  if (!actor) throw new AuthRequiredError();
  if (!can(actor, permission)) throw new ForbiddenError();
  /*
   * Phase 1 addendum: a super admin who has not enrolled MFA cannot perform
   * privileged operations. Checked here as well as in the page guards, because
   * server actions do not pass through those. The status is the database value
   * carried on the actor, never a client flag.
   */
  if (actor.role === "super_admin" && !actor.mfaEnabled) {
    throw new ForbiddenError(
      "Two-step verification must be enabled before administrative actions can be used.",
    );
  }
  return actor;
}

export class AuthRequiredError extends Error {
  status = 401;
  constructor(message = "Please sign in to continue.") {
    super(message);
    this.name = "AuthRequiredError";
  }
}
