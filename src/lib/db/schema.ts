/**
 * Database schema for Overcomers Embassy Church International.
 *
 * Written as ordered, idempotent migration steps so the exact same SQL runs on
 * Supabase (production Postgres) and PGlite (local/preview). The runner in
 * src/lib/db/migrate.ts records applied steps in `schema_migrations`.
 *
 * Design notes
 * ------------
 * • UUID primary keys everywhere — safe for offline/PWA sync and multi-branch expansion.
 * • `content_status` distinguishes verified church data from clearly-labelled placeholders.
 * • Scores are never trusted from the browser: quiz attempts store the marked result
 *   computed on the server (see src/lib/academy/marking.ts) and `quiz_answers` holds the
 *   per-question audit trail.
 * • Leaderboards read from `monthly_scores`, a materialised aggregate that is rebuilt
 *   from attempts by src/lib/academy/scoring.ts. Public exposure is gated by
 *   `profiles.leaderboard_consent` and the winner approval workflow in `recognition_cycles`.
 */

export type MigrationStep = { name: string; sql: string };

/**
 * No extensions are required: `gen_random_uuid()` is built into PostgreSQL 13+
 * (Supabase runs 17) and PGlite. Password hashing uses Node's scrypt, not pgcrypto.
 */

const CORE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  name        text PRIMARY KEY,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- People -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS profiles (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email               text NOT NULL,
  email_normalised    text GENERATED ALWAYS AS (lower(email)) STORED,
  password_hash       text NOT NULL,
  full_name           text NOT NULL,
  phone               text,
  country             text DEFAULT 'Ghana',
  city                text,
  branch_id           uuid,
  role                text NOT NULL DEFAULT 'member',
  status              text NOT NULL DEFAULT 'active',
  avatar_color        text,
  bio                 text,
  date_of_birth       date,
  gender              text,
  occupation          text,
  how_heard           text,
  leaderboard_consent boolean NOT NULL DEFAULT false,
  display_name        text,
  email_verified_at   timestamptz,
  mfa_enabled         boolean NOT NULL DEFAULT false,
  mfa_secret          text,
  last_login_at       timestamptz,
  must_change_password boolean NOT NULL DEFAULT false,
  failed_login_count  integer NOT NULL DEFAULT 0,
  locked_until        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_key ON profiles (email_normalised);
CREATE INDEX IF NOT EXISTS profiles_role_idx ON profiles (role);
CREATE INDEX IF NOT EXISTS profiles_status_idx ON profiles (status);

CREATE TABLE IF NOT EXISTS sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash    text NOT NULL,
  user_agent    text,
  ip_hash       text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_key ON sessions (token_hash);
CREATE INDEX IF NOT EXISTS sessions_profile_idx ON sessions (profile_id);

-- Role based access control ----------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  key         text PRIMARY KEY,
  label       text NOT NULL,
  description text,
  permissions text[] NOT NULL DEFAULT '{}',
  is_system   boolean NOT NULL DEFAULT false,
  sort_order  integer NOT NULL DEFAULT 100
);

CREATE TABLE IF NOT EXISTS permissions_catalogue (
  key         text PRIMARY KEY,
  label       text NOT NULL,
  group_label text NOT NULL,
  description text,
  sensitive   boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS activity_log (
  id           bigserial PRIMARY KEY,
  actor_id     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  actor_email  text,
  action       text NOT NULL,
  entity_type  text,
  entity_id    text,
  summary      text,
  metadata     jsonb,
  ip_hash      text,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_log_created_idx ON activity_log (created_at DESC);
CREATE INDEX IF NOT EXISTS activity_log_actor_idx ON activity_log (actor_id);

-- Church structure ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS branches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text NOT NULL UNIQUE,
  name          text NOT NULL,
  kind          text NOT NULL DEFAULT 'branch',
  city          text,
  region        text,
  country       text NOT NULL DEFAULT 'Ghana',
  address_line  text,
  latitude      numeric(9,6),
  longitude     numeric(9,6),
  phone         text,
  email         text,
  is_headquarters boolean NOT NULL DEFAULT false,
  is_published  boolean NOT NULL DEFAULT false,
  content_status text NOT NULL DEFAULT 'placeholder',
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS service_times (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id    uuid REFERENCES branches(id) ON DELETE CASCADE,
  label        text NOT NULL,
  day_of_week  integer,
  start_time   time,
  end_time     time,
  timezone     text NOT NULL DEFAULT 'Africa/Accra',
  description  text,
  is_published boolean NOT NULL DEFAULT false,
  content_status text NOT NULL DEFAULT 'placeholder',
  sort_order   integer NOT NULL DEFAULT 100,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ministries (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         text NOT NULL UNIQUE,
  name         text NOT NULL,
  summary      text,
  body         text,
  leader_name  text,
  contact_email text,
  icon         text,
  is_published boolean NOT NULL DEFAULT false,
  content_status text NOT NULL DEFAULT 'placeholder',
  sort_order   integer NOT NULL DEFAULT 100,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Content ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         text NOT NULL UNIQUE,
  title        text NOT NULL,
  excerpt      text,
  body         jsonb NOT NULL DEFAULT '[]'::jsonb,
  content_status text NOT NULL DEFAULT 'verified',
  is_published boolean NOT NULL DEFAULT true,
  updated_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS testimonies (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_name  text,
  title        text NOT NULL,
  body         text NOT NULL,
  consent_given boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT false,
  approved_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  approved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Teaching Academy ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS teachings (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug           text NOT NULL UNIQUE,
  title          text NOT NULL,
  summary        text,
  body           text,
  scripture_refs text[] NOT NULL DEFAULT '{}',
  series         text,
  speaker        text,
  level          text NOT NULL DEFAULT 'foundations',
  estimated_minutes integer,
  content_status text NOT NULL DEFAULT 'verified',
  is_published   boolean NOT NULL DEFAULT false,
  published_at   timestamptz,
  created_by     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  updated_by     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS teachings_published_idx ON teachings (is_published, published_at DESC);

CREATE TABLE IF NOT EXISTS quizzes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teaching_id   uuid REFERENCES teachings(id) ON DELETE CASCADE,
  slug          text NOT NULL UNIQUE,
  title         text NOT NULL,
  instructions  text,
  pass_mark     integer NOT NULL DEFAULT 70,
  time_limit_minutes integer,
  max_attempts  integer,
  shuffle_questions boolean NOT NULL DEFAULT true,
  content_status text NOT NULL DEFAULT 'verified',
  is_published  boolean NOT NULL DEFAULT false,
  created_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS questions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id      uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  prompt       text NOT NULL,
  type         text NOT NULL DEFAULT 'single_choice',
  options      jsonb NOT NULL DEFAULT '[]'::jsonb,
  correct      jsonb,
  explanation  text,
  points       integer NOT NULL DEFAULT 1,
  sort_order   integer NOT NULL DEFAULT 100,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS questions_quiz_idx ON questions (quiz_id, sort_order);

CREATE TABLE IF NOT EXISTS attempts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id     uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  quiz_id        uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  attempt_no     integer NOT NULL DEFAULT 1,
  status         text NOT NULL DEFAULT 'in_progress',
  question_order jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at     timestamptz NOT NULL DEFAULT now(),
  submitted_at   timestamptz,
  deadline_at    timestamptz,
  score_points   integer,
  score_possible integer,
  score_percent  integer,
  passed         boolean,
  period         text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS attempts_profile_quiz_no_key ON attempts (profile_id, quiz_id, attempt_no);
CREATE INDEX IF NOT EXISTS attempts_period_idx ON attempts (period);

CREATE TABLE IF NOT EXISTS attempt_answers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id   uuid NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id  uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected     jsonb,
  is_correct   boolean NOT NULL DEFAULT false,
  points_awarded integer NOT NULL DEFAULT 0,
  answered_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS attempt_answers_key ON attempt_answers (attempt_id, question_id);

CREATE TABLE IF NOT EXISTS monthly_scores (
  period       text NOT NULL,
  profile_id   uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  points       integer NOT NULL DEFAULT 0,
  quizzes_completed integer NOT NULL DEFAULT 0,
  perfect_scores integer NOT NULL DEFAULT 0,
  study_minutes integer NOT NULL DEFAULT 0,
  best_percent integer NOT NULL DEFAULT 0,
  computed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (period, profile_id)
);
CREATE INDEX IF NOT EXISTS monthly_scores_rank_idx ON monthly_scores (period, points DESC);

CREATE TABLE IF NOT EXISTS recognition_cycles (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period        text NOT NULL UNIQUE,
  timezone      text NOT NULL DEFAULT 'Africa/Accra',
  status        text NOT NULL DEFAULT 'collecting',
  award_points  boolean NOT NULL DEFAULT false,
  winners       jsonb,
  approved_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  approved_at   timestamptz,
  published_at  timestamptz,
  announcement  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS achievements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id   uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  code         text NOT NULL,
  label        text NOT NULL,
  period       text,
  awarded_at   timestamptz NOT NULL DEFAULT now(),
  certificate_no text
);
CREATE UNIQUE INDEX IF NOT EXISTS achievements_unique_key
  ON achievements (profile_id, code, COALESCE(period, ''));
`;

const ENGAGEMENT = `
-- Media -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sermon_series (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         text NOT NULL UNIQUE,
  title        text NOT NULL,
  description  text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sermons (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         text NOT NULL UNIQUE,
  title        text NOT NULL,
  preacher     text,
  series_id    uuid REFERENCES sermon_series(id) ON DELETE SET NULL,
  preached_on  date,
  summary      text,
  notes        text,
  scripture_refs text[] NOT NULL DEFAULT '{}',
  audio_url    text,
  video_url    text,
  media_status text NOT NULL DEFAULT 'awaiting_asset',
  is_published boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS media_links (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label        text NOT NULL,
  platform     text NOT NULL,
  url          text,
  handle       text,
  is_official  boolean NOT NULL DEFAULT false,
  verified_at  timestamptz,
  content_status text NOT NULL DEFAULT 'placeholder',
  sort_order   integer NOT NULL DEFAULT 100
);

-- Programmes --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text NOT NULL UNIQUE,
  title         text NOT NULL,
  summary       text,
  description   text,
  category      text NOT NULL DEFAULT 'service',
  starts_at     timestamptz,
  ends_at       timestamptz,
  timezone      text NOT NULL DEFAULT 'Africa/Accra',
  venue         text,
  branch_id     uuid REFERENCES branches(id) ON DELETE SET NULL,
  requires_registration boolean NOT NULL DEFAULT false,
  capacity      integer,
  is_published  boolean NOT NULL DEFAULT false,
  content_status text NOT NULL DEFAULT 'placeholder',
  created_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_start_idx ON events (is_published, starts_at);

CREATE TABLE IF NOT EXISTS event_registrations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  profile_id   uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  guests       integer NOT NULL DEFAULT 0,
  notes        text,
  status       text NOT NULL DEFAULT 'confirmed',
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS event_registrations_key ON event_registrations (event_id, profile_id);

CREATE TABLE IF NOT EXISTS announcements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL,
  body         text,
  importance   text NOT NULL DEFAULT 'normal',
  category     text NOT NULL DEFAULT 'general',
  audience     text NOT NULL DEFAULT 'members',
  is_published boolean NOT NULL DEFAULT false,
  publish_at   timestamptz,
  expires_at   timestamptz,
  created_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id   uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  title        text NOT NULL,
  body         text,
  href         text,
  read_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_profile_idx ON notifications (profile_id, created_at DESC);

-- Visitation, prayer & giving ----------------------------------------------
CREATE TABLE IF NOT EXISTS visit_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     text NOT NULL,
  email         text,
  phone         text,
  branch_id     uuid REFERENCES branches(id) ON DELETE SET NULL,
  service_label text,
  visit_date    date,
  party_size    integer NOT NULL DEFAULT 1,
  needs_prayer  boolean NOT NULL DEFAULT false,
  notes         text,
  status        text NOT NULL DEFAULT 'new',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS prayer_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  requester_label text,
  body          text NOT NULL,
  visibility    text NOT NULL DEFAULT 'pastoral_team',
  consent_publish boolean NOT NULL DEFAULT false,
  status        text NOT NULL DEFAULT 'open',
  assigned_to   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  pastoral_note text,
  -- Set when the Head Pastor alone reads an especially-private request. The
  -- content of the prayer is never copied here; the audit trail is activity_log.
  last_private_read_at timestamptz,
  last_private_read_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS giving_channels (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label         text NOT NULL,
  method        text NOT NULL,
  instructions  text,
  is_published  boolean NOT NULL DEFAULT false,
  content_status text NOT NULL DEFAULT 'placeholder',
  approved_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  approved_at   timestamptz,
  sort_order    integer NOT NULL DEFAULT 100
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name    text NOT NULL,
  email        text NOT NULL,
  phone        text,
  subject      text,
  message      text NOT NULL,
  status       text NOT NULL DEFAULT 'new',
  handled_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Learning progress --------------------------------------------------------
CREATE TABLE IF NOT EXISTS teaching_progress (
  profile_id     uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  teaching_id    uuid NOT NULL REFERENCES teachings(id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'started',
  progress_percent integer NOT NULL DEFAULT 0,
  last_viewed_at timestamptz NOT NULL DEFAULT now(),
  completed_at   timestamptz,
  PRIMARY KEY (profile_id, teaching_id)
);
`;

/**
 * 005_content_integrity — withdraw the Lausanne Covenant from our statement of
 * belief.
 *
 * The Covenant is a public ecumenical document from the Lausanne Movement. It
 * was published on the "What We Believe" page as a summary of our doctrine,
 * which it is not: this church has never formally adopted it, and presenting it
 * as church doctrine misrepresents our confession.
 *
 * This migration therefore:
 *   1. unpublishes the page (a neutral "pending" notice is rendered instead);
 *   2. replaces the body with a pending notice — no replacement doctrine is
 *      invented, because only the Head Pastor may issue the church's statement;
 *   3. strips any older Lausanne wording so an archived revision cannot
 *      re-publish the document;
 *   4. marks the page unverified so it appears in the admin review queue.
 *
 * Deliberately narrow: it touches only `pages`/`slug = 'beliefs'`. It does not
 * alter profiles, permissions, or any other content.
 */
const CONTENT_INTEGRITY = `
WITH withdrawn AS (
  SELECT jsonb_build_array(
    jsonb_build_object('type', 'note', 'text',
      'Our statement of faith is being reviewed and approved by the Head Pastor. Nothing here has been withdrawn from the church''s confession; the wording that previously appeared on this page was a general summary and is no longer displayed. The approved statement will be published here once it has been confirmed.'),
    jsonb_build_object('type', 'h2', 'text', 'Status'),
    jsonb_build_object('type', 'p', 'text',
      'This page is intentionally unpublished while the church''s own statement of faith is confirmed. Please contact the church office if you have a question about our beliefs in the meantime.')
  ) AS body
)
UPDATE pages p
   SET body = withdrawn.body,
       is_published = false,
       content_status = 'pending',
       excerpt = 'Our statement of faith is being reviewed and approved by the Head Pastor.',
       updated_at = now()
  FROM withdrawn
 WHERE p.slug = 'beliefs'
   AND (
     p.body::text ILIKE '%Lausanne%'
     OR p.is_published = true
     OR p.content_status = 'verified'
   );
`;

/**
 * 006_prayer_privacy — make "especially private" enforceable.
 *
 * Adds the columns that record when the Head Pastor read a private request.
 * Reads themselves are written to activity_log by src/lib/prayer.ts, without
 * any prayer text. No request content is modified by this migration.
 */
const PRAYER_PRIVACY = `
ALTER TABLE prayer_requests ADD COLUMN IF NOT EXISTS last_private_read_at timestamptz;
ALTER TABLE prayer_requests ADD COLUMN IF NOT EXISTS last_private_read_by uuid REFERENCES profiles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS prayer_requests_visibility_idx ON prayer_requests (visibility);
`;

/** Forward-only additions made after the initial launch schema. */
const ADDENDA = `
ALTER TABLE sermons ADD COLUMN IF NOT EXISTS notes text;
`;

/**
 * 007_owner_recovery — make the owner's recovery path real.
 *
 * `markOwnerSetupComplete()` was documented as requiring "MFA enrolled and
 * recovery codes issued" but only checked MFA. Without recovery codes, a lost
 * authenticator means permanent lockout of the protected owner, who by design
 * cannot be reset by anyone else. This migration provides the storage that
 * `src/lib/security/recovery-codes.ts` uses.
 *
 * Only hashes are stored: there is no column for a plaintext code, so the
 * database cannot leak one.
 */
const OWNER_RECOVERY = `
CREATE TABLE IF NOT EXISTS owner_recovery_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id  uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS owner_recovery_codes_profile_idx
  ON owner_recovery_codes (profile_id) WHERE used_at IS NULL;
`;

/**
 * Event and programme media.
 *
 * Why the bytes live here rather than in a bucket
 * -----------------------------------------------
 * This project's only approved, already-provisioned storage is the managed
 * PostgreSQL database it already runs on. There is no Vercel Blob token and no
 * Supabase Storage service key in the deployment environment, and inventing a
 * dependency on either would mean shipping an upload button that fails in
 * production. Storing the file in the database makes uploads work with the
 * configuration the church actually has, keeps the media inside the same backup
 * and access-control boundary as the record it belongs to, and needs no new
 * secret. `src/lib/media/store.ts` is the only module that reads these tables,
 * so moving to object storage later is a one-file change.
 *
 * Sizes are enforced server-side before a single byte is written (see
 * MEDIA_LIMITS); `byte_size` is stored so a future export can audit usage.
 */
const EVENT_MEDIA = `
CREATE TABLE IF NOT EXISTS media_assets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename      text NOT NULL,
  mime_type     text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('image', 'video')),
  byte_size     integer NOT NULL CHECK (byte_size > 0),
  checksum      text NOT NULL,
  bytes         bytea NOT NULL,
  uploaded_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS event_media (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  asset_id     uuid REFERENCES media_assets(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('poster', 'photo', 'video')),
  external_url text,
  caption      text,
  is_primary   boolean NOT NULL DEFAULT false,
  sort_order   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_media_source CHECK (
    (kind = 'video' AND (asset_id IS NOT NULL OR external_url IS NOT NULL))
    OR (kind <> 'video' AND asset_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS event_media_event_idx ON event_media (event_id, kind, sort_order);

-- One poster and one video per event: the poster is the primary image, and two
-- competing videos would make the public page ambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS event_media_one_poster
  ON event_media (event_id) WHERE kind = 'poster';
CREATE UNIQUE INDEX IF NOT EXISTS event_media_one_video
  ON event_media (event_id) WHERE kind = 'video';
`;

/**
 * Resumable, session-bound uploads.
 *
 * Why this exists
 * ---------------
 * A Vercel Function cannot receive a large request body: the platform rejects
 * requests above roughly 4.5 MB before the function runs. A 6 MB poster and a
 * 40 MB video therefore cannot be sent in one request on the production host,
 * however well they work against a local server. The browser now sends a file in
 * chunks of at most 3 MB, each its own request, and the database assembles them.
 *
 * Each session is bound to one profile, one kind and one declared size, and
 * expires after two hours. A chunk can only be written into a session its owner
 * created, so one administrator cannot append to, complete or cancel another's
 * upload — and an abandoned upload cannot leave a file behind, because nothing
 * becomes a `media_assets` row until completion and the session rows are purged.
 */
const MEDIA_UPLOAD_SESSIONS = `
CREATE TABLE IF NOT EXISTS media_upload_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('image', 'video')),
  filename      text NOT NULL,
  declared_size integer NOT NULL CHECK (declared_size > 0),
  chunk_size    integer NOT NULL CHECK (chunk_size > 0 AND chunk_size <= 4194304),
  total_chunks  integer NOT NULL CHECK (total_chunks > 0 AND total_chunks <= 64),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL DEFAULT now() + interval '2 hours'
);
CREATE INDEX IF NOT EXISTS media_upload_sessions_owner_idx
  ON media_upload_sessions (profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS media_upload_sessions_expiry_idx
  ON media_upload_sessions (expires_at);

CREATE TABLE IF NOT EXISTS media_upload_chunks (
  session_id  uuid NOT NULL REFERENCES media_upload_sessions(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  byte_size   integer NOT NULL CHECK (byte_size > 0),
  digest      text NOT NULL,
  bytes       bytea NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, chunk_index)
);
`;

/**
 * Programme confirmation — who may publish, and who must ask first.
 *
 * A programme created by anyone other than the Super Admin is a submission: it
 * waits in the confirmation queue and is invisible to the public until the Super
 * Admin approves it. These columns are what makes that visible to the church
 * afterwards — who submitted it, who reviewed it, on what grounds, and who put it
 * on the public site.
 *
 * Additive and idempotent. Every existing row is backfilled to the state it is
 * already in: a published programme was approved by the church before this queue
 * existed, so it becomes `approved` (with its creator recorded as publisher where
 * nothing better is known). An unpublished row stays a draft. Nothing is dropped,
 * renamed or rewritten, so the church's existing programmes are untouched.
 *
 * The step is numbered 011 rather than 010 on purpose: 010 is the contact-message
 * block on the separate inbox branch, and reusing that number would collide the
 * day the two are applied to the same database. It creates no table, so the RLS
 * hardening that follows every table in this schema still covers everything.
 */
const PROGRAMME_CONFIRMATION = `
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS submitted_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submitted_at    timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at     timestamptz,
  ADD COLUMN IF NOT EXISTS review_note     text,
  ADD COLUMN IF NOT EXISTS published_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS published_at    timestamptz;

UPDATE events
   SET approval_status = 'approved',
       published_by    = COALESCE(published_by, created_by),
       published_at    = COALESCE(published_at, updated_at, created_at)
 WHERE is_published = true
   AND approval_status = 'draft';

CREATE INDEX IF NOT EXISTS events_approval_idx
  ON events (approval_status, submitted_at DESC);
`;

/**
 * 015_programme_promotion_audio — featured programme promotion + audio library.
 *
 * Numbered 015 (not 012) because 010-014 belong to the whole-platform branch
 * (PR #22) this work targets; reusing a number would collide on the same
 * database when the two are applied together.
 *
 * Programme promotion: `is_featured` plus an optional display window and
 * headline, all administrator-set on the existing `events` row. No second
 * programme source: promotion is a property of the one programme record.
 *
 * Audio: recordings reuse the existing `media_assets` byte storage (the only
 * provisioned storage — see 008). The kind checks gain `audio`, upload
 * sessions may carry audio, and `audio_recordings` holds the publishable
 * metadata. A recording may link to at most one sermon, teaching or
 * programme. The unpublished bytes stay in the same table; the media route
 * refuses them to the public (see src/app/media/[id]/[name]/route.ts).
 *
 * The 31st Night Service is seeded here as an ordinary published `events`
 * row with the church's confirmed details, so it is editable in
 * /admin/events like every other programme. INSERT ... ON CONFLICT DO
 * NOTHING keeps this idempotent and never overwrites an administrator's
 * later edits to that row.
 */
const PROGRAMME_PROMOTION_AUDIO = `
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS promotion_starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS promotion_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS promotion_headline text;

ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_kind_check;
ALTER TABLE media_assets ADD CONSTRAINT media_assets_kind_check
  CHECK (kind IN ('image', 'video', 'audio'));

ALTER TABLE media_upload_sessions DROP CONSTRAINT IF EXISTS media_upload_sessions_kind_check;
ALTER TABLE media_upload_sessions ADD CONSTRAINT media_upload_sessions_kind_check
  CHECK (kind IN ('image', 'video', 'audio'));

CREATE TABLE IF NOT EXISTS audio_recordings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug              text NOT NULL UNIQUE,
  title             text NOT NULL,
  description       text,
  speaker           text,
  recorded_on       date,
  category          text NOT NULL DEFAULT 'sermon',
  asset_id          uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  cover_asset_id    uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  sermon_id         uuid REFERENCES sermons(id) ON DELETE SET NULL,
  teaching_id       uuid REFERENCES teachings(id) ON DELETE SET NULL,
  event_id          uuid REFERENCES events(id) ON DELETE SET NULL,
  duration_seconds  integer,
  is_published      boolean NOT NULL DEFAULT false,
  sort_order        integer NOT NULL DEFAULT 100,
  created_by        uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audio_recordings_one_link CHECK (
    (sermon_id IS NOT NULL)::int + (teaching_id IS NOT NULL)::int + (event_id IS NOT NULL)::int <= 1
  )
);
CREATE INDEX IF NOT EXISTS audio_recordings_published_idx
  ON audio_recordings (is_published, recorded_on DESC NULLS LAST, sort_order);
CREATE INDEX IF NOT EXISTS audio_recordings_sermon_idx ON audio_recordings (sermon_id);
CREATE INDEX IF NOT EXISTS audio_recordings_teaching_idx ON audio_recordings (teaching_id);
CREATE INDEX IF NOT EXISTS audio_recordings_event_idx ON audio_recordings (event_id);

INSERT INTO events (slug, title, summary, description, category, starts_at, ends_at, timezone,
                    venue, requires_registration, is_published, content_status, approval_status,
                    is_featured, promotion_headline)
VALUES ('31st-night-service-2026-12-31', '31st Night Service',
        'The church''s watch-night service to close the year.',
        'The church''s watch-night service to close the year, from 7:20 PM until midnight at the beginning of 1 January 2027.',
        'service',
        '2026-12-31T19:20:00+00:00', '2027-01-01T00:00:00+00:00', 'Africa/Accra',
        'JWPW+398, Sakumono, Greater Accra Region, Ghana',
        false, true, 'verified', 'approved', true, 'Close the year with us — 31st Night Service.')
ON CONFLICT (slug) DO NOTHING;
`;

export const MIGRATIONS: MigrationStep[] = [
  { name: "002_core", sql: CORE },
  { name: "003_engagement", sql: ENGAGEMENT },
  { name: "004_addenda", sql: ADDENDA },
  { name: "005_content_integrity", sql: CONTENT_INTEGRITY },
  { name: "006_prayer_privacy", sql: PRAYER_PRIVACY },
  { name: "007_owner_recovery", sql: OWNER_RECOVERY },
  { name: "008_event_media", sql: EVENT_MEDIA },
  { name: "009_media_upload_sessions", sql: MEDIA_UPLOAD_SESSIONS },
  { name: "011_programme_confirmation", sql: PROGRAMME_CONFIRMATION },
  { name: "015_programme_promotion_audio", sql: PROGRAMME_PROMOTION_AUDIO },
];
