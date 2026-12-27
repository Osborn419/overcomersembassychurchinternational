/** Shared server-side read models for the members' portal. */
import { q, queryOne } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { periodKey } from "@/lib/academy/periods";
import { rankScores } from "@/lib/academy/scoring";

export interface PortalProfile {
  id: string;
  email: string;
  fullName: string;
  displayName: string | null;
  phone: string | null;
  city: string | null;
  country: string | null;
  branchId: string | null;
  leaderboardConsent: boolean;
  mfaEnabled: boolean;
  createdAt: string;
  role: string;
}

export async function getProfile(id: string): Promise<PortalProfile | null> {
  const row = await queryOne(
    `SELECT id, email, full_name, display_name, phone, city, country, branch_id,
            leaderboard_consent, mfa_enabled, created_at, role
       FROM profiles WHERE id = $1`,
    [id],
  );
  if (!row) return null;
  const profile = readRows<{
    id: string;
    email: string;
    full_name: string;
    display_name: string | null;
    phone: string | null;
    city: string | null;
    country: string | null;
    branch_id: string | null;
    leaderboard_consent: boolean;
    mfa_enabled: boolean;
    created_at: string;
    role: string;
  }>([row])[0];
  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    displayName: profile.display_name,
    phone: profile.phone,
    city: profile.city,
    country: profile.country,
    branchId: profile.branch_id,
    leaderboardConsent: profile.leaderboard_consent,
    mfaEnabled: profile.mfa_enabled,
    createdAt: profile.created_at,
    role: profile.role,
  };
}

export interface MyAttempt {
  id: string;
  quizTitle: string;
  teachingSlug: string | null;
  teachingTitle: string | null;
  attemptNo: number;
  scorePercent: number | null;
  passed: boolean | null;
  status: string;
  submittedAt: string | null;
}

export async function getMyAttempts(profileId: string, limit = 20): Promise<MyAttempt[]> {
  const rows = await q(
    `SELECT a.id, qz.title AS quiz_title, t.slug AS teaching_slug, t.title AS teaching_title,
            a.attempt_no, a.score_percent, a.passed, a.status, a.submitted_at
       FROM attempts a
       JOIN quizzes qz ON qz.id = a.quiz_id
       LEFT JOIN teachings t ON t.id = qz.teaching_id
      WHERE a.profile_id = $1
      ORDER BY a.created_at DESC
      LIMIT $2`,
    [profileId, limit],
  );
  return readRows<{
    id: string;
    quiz_title: string;
    teaching_slug: string | null;
    teaching_title: string | null;
    attempt_no: number;
    score_percent: number | null;
    passed: boolean | null;
    status: string;
    submitted_at: string | null;
  }>(rows).map((row) => ({
    id: row.id,
    quizTitle: row.quiz_title,
    teachingSlug: row.teaching_slug,
    teachingTitle: row.teaching_title,
    attemptNo: row.attempt_no,
    scorePercent: row.score_percent == null ? null : Number(row.score_percent),
    passed: row.passed,
    status: row.status,
    submittedAt: row.submitted_at,
  }));
}

export interface MyAchievement {
  id: string;
  code: string;
  label: string;
  period: string | null;
  awardedAt: string;
  certificateNo: string | null;
}

export async function getMyAchievements(profileId: string): Promise<MyAchievement[]> {
  const rows = await q(
    `SELECT id, code, label, period, awarded_at, certificate_no
       FROM achievements WHERE profile_id = $1 ORDER BY awarded_at DESC`,
    [profileId],
  );
  return readRows<{
    id: string;
    code: string;
    label: string;
    period: string | null;
    awarded_at: string;
    certificate_no: string | null;
  }>(rows).map((row) => ({
    id: row.id,
    code: row.code,
    label: row.label,
    period: row.period,
    awardedAt: row.awarded_at,
    certificateNo: row.certificate_no,
  }));
}

export interface PortalNotification {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}

export async function getNotifications(profileId: string, limit = 30): Promise<PortalNotification[]> {
  const rows = await q(
    `SELECT id, kind, title, body, href, read_at, created_at
       FROM notifications WHERE profile_id = $1
      ORDER BY created_at DESC LIMIT $2`,
    [profileId, limit],
  );
  return readRows<{
    id: string;
    kind: string;
    title: string;
    body: string | null;
    href: string | null;
    read_at: string | null;
    created_at: string;
  }>(rows).map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    href: row.href,
    readAt: row.read_at,
    createdAt: row.created_at,
  }));
}

export async function getUnreadCount(profileId: string): Promise<number> {
  const row = await queryOne<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM notifications WHERE profile_id = $1 AND read_at IS NULL",
    [profileId],
  );
  return Number(row?.count ?? 0);
}

export interface MyLearning {
  completed: number;
  started: number;
  totalPublished: number;
  monthPoints: number;
  monthQuizzes: number;
  bestPercent: number;
  rank: number | null;
  totalRanked: number;
}

export async function getMyLearning(profileId: string): Promise<MyLearning> {
  const period = periodKey(new Date());
  const [progress, totals, monthly, boardRows] = await Promise.all([
    queryOne<{ completed: number; started: number }>(
      `SELECT COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
              COUNT(*)::int AS started
         FROM teaching_progress WHERE profile_id = $1`,
      [profileId],
    ),
    queryOne<{ total: number }>("SELECT COUNT(*)::int AS total FROM teachings WHERE is_published = true"),
    queryOne<{ points: number; quizzes: number; best: number }>(
      `SELECT points, quizzes_completed AS quizzes, best_percent AS best
         FROM monthly_scores WHERE period = $1 AND profile_id = $2`,
      [period, profileId],
    ),
    q<{
      profile_id: string;
      points: number;
      quizzes_completed: number;
      perfect_scores: number;
      best_percent: number;
      first_completion: string | null;
    }>(
      `SELECT ms.profile_id, ms.points, ms.quizzes_completed, ms.perfect_scores, ms.best_percent,
              MIN(a.submitted_at) AS first_completion
         FROM monthly_scores ms
         LEFT JOIN attempts a
           ON a.profile_id = ms.profile_id
          AND a.status IN ('submitted', 'expired')
          AND a.score_percent IS NOT NULL
          AND a.period = $2
        WHERE ms.period = $1
        GROUP BY ms.profile_id, ms.points, ms.quizzes_completed, ms.perfect_scores, ms.best_percent`,
      [period, period],
    ),
  ]);

  const ranked = rankScores(boardRows);
  const myRank = ranked.find((row) => row.profile_id === profileId)?.rank ?? null;

  return {
    completed: Number(progress?.completed ?? 0),
    started: Number(progress?.started ?? 0),
    totalPublished: Number(totals?.total ?? 0),
    monthPoints: Number(monthly?.points ?? 0),
    monthQuizzes: Number(monthly?.quizzes ?? 0),
    bestPercent: Number(monthly?.best ?? 0),
    rank: myRank,
    totalRanked: ranked.length,
  };
}

export async function getMyPrayerRequests(profileId: string) {
  const rows = await q(
    `SELECT id, body, visibility, status, created_at, pastoral_note
       FROM prayer_requests WHERE profile_id = $1 ORDER BY created_at DESC`,
    [profileId],
  );
  return readRows<{
    id: string;
    body: string;
    visibility: string;
    status: string;
    created_at: string;
    pastoral_note: string | null;
  }>(rows).map((row) => ({
    id: row.id,
    body: row.body,
    visibility: row.visibility,
    status: row.status,
    createdAt: row.created_at,
    pastoralNote: row.pastoral_note,
  }));
}

export async function getMyEventRegistrations(profileId: string) {
  const rows = await q(
    `SELECT r.id, r.guests, r.status, r.created_at, e.title, e.slug, e.starts_at, e.venue, e.timezone
       FROM event_registrations r
       JOIN events e ON e.id = r.event_id
      WHERE r.profile_id = $1 ORDER BY e.starts_at ASC NULLS LAST`,
    [profileId],
  );
  return readRows<{
    id: string;
    guests: number;
    status: string;
    created_at: string;
    title: string;
    slug: string;
    starts_at: string | null;
    venue: string | null;
    timezone: string;
  }>(rows).map((row) => ({
    id: row.id,
    guests: row.guests,
    status: row.status,
    createdAt: row.created_at,
    title: row.title,
    slug: row.slug,
    startsAt: row.starts_at,
    venue: row.venue,
    timezone: row.timezone,
  }));
}
