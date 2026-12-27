/**
 * The visitor and first-time guest register.
 *
 * Separate from member profiles on purpose: a guest is not a member, and the
 * church must be able to follow up without creating an account for someone who
 * only came once. Consent is explicit — a visitor who did not agree to be
 * contacted is not contacted, and the UI cannot select them for follow-up.
 *
 * Conversion records the member profile that already exists with the same email;
 * this module never creates a member account, because account creation belongs to
 * registration (password, consent, verification) and doing it here would bypass
 * all of that.
 *
 * Three tables, three jobs:
 *   • `visitor_records` — the person on the register (first visit, consent,
 *     preference, overall relationship status);
 *   • `visitor_visits` — each attendance after the first, one row per day, so
 *     "returning" is a fact rather than a status someone remembered to set;
 *   • `visitor_follow_ups` — the follow-up log: who owed what, by when, and what
 *     happened. Pending and overdue are derived from it, never typed by hand.
 *
 * Every function takes the store it reads, so the rules can be tested against a
 * fake without a database. `liveStore` is the only thing that touches Postgres.
 */
import { q, type SqlValue } from "@/lib/db";
import {
  isContactPreference,
  isFollowUpStatus,
  normaliseEmail,
  normalisePhone,
  todayIso,
  type ContactPreference,
  type FollowUpChannel,
  type FollowUpOwner,
  type FollowUpTaskStatus,
  type Visitor,
  type VisitorFollowUp,
  type VisitorInput,
  type VisitorVisit,
} from "./visitors-shared";

export type VisitorStore = {
  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
};

export const liveStore: VisitorStore = {
  query: (sql, params) => q(sql, params),
};

/* The shared vocabulary and pure rules live in their own module, so the client
   forms can import the constants without dragging the database driver along.
   Everything below is the database layer. */
export * from "./visitors-shared";

/* ------------------------------------------------------------------ reads */

const VISITOR_COLUMNS = `
  v.id,
  v.full_name AS "fullName",
  v.phone,
  v.email,
  to_char(v.first_visit_on, 'YYYY-MM-DD') AS "firstVisitOn",
  v.gathering,
  v.invited_by AS "invitedBy",
  v.heard_about AS "heardAbout",
  v.contact_preference AS "contactPreference",
  v.consent_follow_up AS "consentFollowUp",
  v.follow_up_owner AS "followUpOwner",
  owner.full_name AS "followUpOwnerName",
  v.follow_up_status AS "followUpStatus",
  v.follow_up_note AS "followUpNote",
  v.follow_up_at AS "followUpAt",
  v.converted_profile_id AS "convertedProfileId",
  v.created_at AS "createdAt",
  (SELECT count(*)::int FROM visitor_visits vv WHERE vv.visitor_id = v.id) AS "visitCount",
  (SELECT to_char(max(vv.visited_on), 'YYYY-MM-DD') FROM visitor_visits vv WHERE vv.visitor_id = v.id) AS "lastVisitOn",
  (SELECT to_char(min(f.due_on), 'YYYY-MM-DD') FROM visitor_follow_ups f
    WHERE f.visitor_id = v.id AND f.status <> 'completed') AS "nextFollowUpOn",
  (SELECT count(*)::int FROM visitor_follow_ups f
    WHERE f.visitor_id = v.id AND f.status <> 'completed') AS "openFollowUps"`;

const VISITOR_FROM = `
  FROM visitor_records v
  LEFT JOIN profiles owner ON owner.id = v.follow_up_owner`;

export type ListVisitorOptions = {
  search?: string;
  status?: string;
  consentOnly?: boolean;
  /** "overdue" limits to visitors with an open follow-up past its due date. */
  filter?: "all" | "first-time" | "returning" | "overdue" | "no-consent";
  overdueOn?: string;
  limit?: number;
};

export async function listVisitors(
  options: ListVisitorOptions = {},
  store: VisitorStore = liveStore,
): Promise<Visitor[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];

  const search = options.search?.trim();
  if (search) {
    params.push(`%${search}%`);
    where.push(
      `(v.full_name ILIKE $${params.length} OR COALESCE(v.phone, '') ILIKE $${params.length} OR COALESCE(v.email, '') ILIKE $${params.length})`,
    );
  }
  if (options.status && isFollowUpStatus(options.status)) {
    params.push(options.status);
    where.push(`v.follow_up_status = $${params.length}`);
  }
  if (options.consentOnly) where.push("v.consent_follow_up = true");

  switch (options.filter) {
    case "first-time":
      where.push("NOT EXISTS (SELECT 1 FROM visitor_visits vv WHERE vv.visitor_id = v.id)");
      break;
    case "returning":
      where.push("EXISTS (SELECT 1 FROM visitor_visits vv WHERE vv.visitor_id = v.id)");
      break;
    case "overdue": {
      params.push(options.overdueOn ?? todayIso());
      where.push(
        `EXISTS (SELECT 1 FROM visitor_follow_ups f WHERE f.visitor_id = v.id
                  AND f.status <> 'completed' AND f.due_on IS NOT NULL AND f.due_on < $${params.length}::date)`,
      );
      break;
    }
    case "no-consent":
      where.push("v.consent_follow_up = false");
      break;
    default:
      break;
  }

  params.push(Math.min(Math.max(options.limit ?? 100, 1), 500));

  return store.query<Visitor>(
    `SELECT ${VISITOR_COLUMNS}
     ${VISITOR_FROM}
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY v.first_visit_on DESC, v.created_at DESC
     LIMIT $${params.length}`,
    params,
  );
}

export async function getVisitor(id: string, store: VisitorStore = liveStore): Promise<Visitor | null> {
  const rows = await store.query<Visitor>(`SELECT ${VISITOR_COLUMNS} ${VISITOR_FROM} WHERE v.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function listVisits(
  visitorId: string,
  store: VisitorStore = liveStore,
): Promise<VisitorVisit[]> {
  return store.query<VisitorVisit>(
    `SELECT id, visitor_id AS "visitorId", to_char(visited_on, 'YYYY-MM-DD') AS "visitedOn",
            gathering, note, created_at AS "createdAt"
       FROM visitor_visits
      WHERE visitor_id = $1
      ORDER BY visited_on DESC, created_at DESC`,
    [visitorId],
  );
}

const FOLLOW_UP_COLUMNS = `
  f.id, f.visitor_id AS "visitorId", f.owner_id AS "ownerId", owner.full_name AS "ownerName",
  f.channel, f.status, to_char(f.due_on, 'YYYY-MM-DD') AS "dueOn",
  f.completed_at AS "completedAt", f.outcome, f.created_at AS "createdAt"`;

const FOLLOW_UP_FROM = `
  FROM visitor_follow_ups f
  LEFT JOIN profiles owner ON owner.id = f.owner_id`;

export async function listFollowUps(
  visitorId: string,
  store: VisitorStore = liveStore,
): Promise<VisitorFollowUp[]> {
  return store.query<VisitorFollowUp>(
    `SELECT ${FOLLOW_UP_COLUMNS} ${FOLLOW_UP_FROM}
      WHERE f.visitor_id = $1
      ORDER BY (f.status = 'completed') ASC, f.due_on ASC NULLS LAST, f.created_at DESC`,
    [visitorId],
  );
}

/** Every follow-up, for the dashboard. Bounded: a church register, not a queue. */
export async function listAllFollowUps(store: VisitorStore = liveStore): Promise<VisitorFollowUp[]> {
  return store.query<VisitorFollowUp>(
    `SELECT ${FOLLOW_UP_COLUMNS} ${FOLLOW_UP_FROM}
      ORDER BY (f.status = 'completed') ASC, f.due_on ASC NULLS LAST
      LIMIT 2000`,
  );
}

/** The people a follow-up can be assigned to: staff, not members. */
export async function listFollowUpOwners(store: VisitorStore = liveStore): Promise<FollowUpOwner[]> {
  return store.query<FollowUpOwner>(
    `SELECT id, full_name AS name
       FROM profiles
      WHERE role <> 'member' AND status = 'active'
      ORDER BY full_name ASC
      LIMIT 200`,
  );
}

/**
 * The member profile that already registered with this email, if any. Conversion
 * links the two records instead of duplicating a person.
 */
export async function matchingProfile(
  email: string | null,
  store: VisitorStore = liveStore,
): Promise<{ id: string; name: string } | null> {
  if (!email) return null;
  const rows = await store.query<{ id: string; name: string }>(
    `SELECT id, full_name AS name FROM profiles WHERE lower(email) = lower($1) LIMIT 1`,
    [email],
  );
  return rows[0] ?? null;
}

/* ---------------------------------------------------------------- writes */

export async function findDuplicateVisitor(
  input: Pick<VisitorInput, "fullName" | "phone" | "email" | "firstVisitOn">,
  store: VisitorStore = liveStore,
): Promise<{ id: string; fullName: string; firstVisitOn: string } | null> {
  const email = normaliseEmail(input.email);
  const phone = normalisePhone(input.phone);
  if (!email && !phone) {
    const rows = await store.query<{ id: string; fullName: string; firstVisitOn: string }>(
      `SELECT id, full_name AS "fullName", to_char(first_visit_on, 'YYYY-MM-DD') AS "firstVisitOn"
         FROM visitor_records
        WHERE lower(full_name) = lower($1) AND first_visit_on = $2::date
        LIMIT 1`,
      [input.fullName.trim(), input.firstVisitOn],
    );
    return rows[0] ?? null;
  }
  const rows = await store.query<{ id: string; fullName: string; firstVisitOn: string }>(
    `SELECT id, full_name AS "fullName", to_char(first_visit_on, 'YYYY-MM-DD') AS "firstVisitOn"
       FROM visitor_records
      WHERE ($1 <> '' AND lower(COALESCE(email, '')) = $1)
         OR ($2 <> '' AND right(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9) = $2)
      LIMIT 1`,
    [email, phone],
  );
  return rows[0] ?? null;
}

export async function createVisitorRecord(
  input: VisitorInput & { createdBy: string | null },
  store: VisitorStore = liveStore,
): Promise<{ id: string } | null> {
  const rows = await store.query<{ id: string }>(
    `INSERT INTO visitor_records
       (full_name, phone, email, first_visit_on, gathering, invited_by, heard_about,
        contact_preference, consent_follow_up, created_by)
     VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    [
      input.fullName.trim(),
      input.phone?.trim() || null,
      input.email?.trim() || null,
      input.firstVisitOn,
      input.gathering?.trim() || null,
      input.invitedBy?.trim() || null,
      input.heardAbout?.trim() || null,
      input.contactPreference && isContactPreference(input.contactPreference) ? input.contactPreference : "either",
      input.consentFollowUp,
      input.createdBy,
    ],
  );
  return rows[0] ?? null;
}

/**
 * Log one attendance. The unique index on (visitor_id, visited_on) is the
 * authority: a second submission for the same day changes nothing and the caller
 * is told, rather than the register silently counting the visit twice.
 */
export async function createVisit(
  input: { visitorId: string; visitedOn: string; gathering?: string | null; note?: string | null; createdBy: string | null },
  store: VisitorStore = liveStore,
): Promise<{ created: boolean; id: string | null }> {
  const rows = await store.query<{ id: string }>(
    `INSERT INTO visitor_visits (visitor_id, visited_on, gathering, note, created_by)
     VALUES ($1, $2::date, $3, $4, $5)
     ON CONFLICT (visitor_id, visited_on) DO NOTHING
     RETURNING id`,
    [input.visitorId, input.visitedOn, input.gathering?.trim() || null, input.note?.trim() || null, input.createdBy],
  );
  return { created: rows.length > 0, id: rows[0]?.id ?? null };
}

export async function createFollowUp(
  input: {
    visitorId: string;
    ownerId: string | null;
    channel: FollowUpChannel;
    dueOn: string | null;
    note: string | null;
    createdBy: string | null;
  },
  store: VisitorStore = liveStore,
): Promise<{ id: string } | null> {
  const rows = await store.query<{ id: string }>(
    `INSERT INTO visitor_follow_ups (visitor_id, owner_id, channel, due_on, outcome, created_by)
     VALUES ($1, $2, $3, $4::date, $5, $6)
     RETURNING id`,
    [input.visitorId, input.ownerId, input.channel, input.dueOn, input.note?.trim() || null, input.createdBy],
  );
  return rows[0] ?? null;
}

/**
 * Record what happened. Completing stamps the time once and keeps it; reopening
 * clears it, so `(status = 'completed') = (completed_at IS NOT NULL)` — the
 * table's own constraint — always holds.
 */
export async function recordFollowUpOutcome(
  input: { id: string; status: FollowUpTaskStatus; outcome: string | null },
  store: VisitorStore = liveStore,
): Promise<boolean> {
  const rows = await store.query<{ id: string }>(
    `UPDATE visitor_follow_ups
        SET status = $2,
            outcome = COALESCE($3, outcome),
            completed_at = CASE WHEN $2 = 'completed' THEN COALESCE(completed_at, now()) ELSE NULL END,
            updated_at = now()
      WHERE id = $1
      RETURNING id`,
    [input.id, input.status, input.outcome?.trim() || null],
  );
  return rows.length > 0;
}

export async function reassignFollowUp(
  input: { id: string; ownerId: string | null },
  store: VisitorStore = liveStore,
): Promise<boolean> {
  const rows = await store.query<{ id: string }>(
    `UPDATE visitor_follow_ups SET owner_id = $2, updated_at = now() WHERE id = $1 RETURNING id`,
    [input.id, input.ownerId],
  );
  return rows.length > 0;
}
