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

import { LOCKDOWN_MIGRATION_DEFAULT_VERIFICATION_QUERY } from "./lockdown";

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
 * Phase 1b — contact message delivery (MSG1–MSG10).
 *
 * Additive and idempotent, so it is safe on a live database and safe to re-run.
 * Nothing is dropped, renamed or rewritten: the one genuine message already in
 * `contact_messages` is given a reference and a default category and is left
 * otherwise untouched.
 */
const MESSAGE_DELIVERY = `
ALTER TABLE contact_messages
  ADD COLUMN IF NOT EXISTS reference     text,
  ADD COLUMN IF NOT EXISTS category      text,
  ADD COLUMN IF NOT EXISTS assigned_to   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS first_read_at timestamptz,
  ADD COLUMN IF NOT EXISTS responded_at  timestamptz,
  ADD COLUMN IF NOT EXISTS archived_at   timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at    timestamptz NOT NULL DEFAULT now();

-- Backfill only what is missing. Content, sender details and status are untouched.
-- Twenty characters, matching REFERENCE_LENGTH in src/lib/messages/types.ts.
--
-- Entropy, stated precisely: the id is a UUIDv4 and the first 20 hex characters
-- are its first 80 bits, but six of those bits are fixed by the format - the
-- version nibble is always '4' (4 bits) and the top two bits of the variant
-- nibble are always '10'. That leaves 74 random bits, not 80. New references
-- written by the application come from crypto.getRandomValues() and do carry a
-- full 80 random bits; only this migration backfill is 74. The backfill is kept
-- as it is because it is deterministic, needs no extension, and 2^74 is far more
-- than enough for the handful of pre-Phase-1b rows, whose collision space is
-- still guarded by the unique index and the writer's retry.
UPDATE contact_messages
   SET reference = upper(left(replace(id::text, '-', ''), 20))
 WHERE reference IS NULL;

-- A legacy reference shorter than the current length is left exactly as it is.
-- Rewriting it would break a reference a visitor may already be quoting.

UPDATE contact_messages
   SET category = 'general'
 WHERE category IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS contact_messages_reference_key
  ON contact_messages (reference) WHERE reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS contact_messages_status_idx
  ON contact_messages (status, created_at DESC);
CREATE INDEX IF NOT EXISTS contact_messages_category_idx
  ON contact_messages (category, created_at DESC);
CREATE INDEX IF NOT EXISTS contact_messages_unread_idx
  ON contact_messages (created_at DESC) WHERE first_read_at IS NULL;

-- Internal follow-up notes: never shown to the visitor, never emailed.
CREATE TABLE IF NOT EXISTS contact_message_notes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES contact_messages(id) ON DELETE CASCADE,
  author_id  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_message_notes_message_idx
  ON contact_message_notes (message_id, created_at);

-- Handling history: assignment, status, category and delivery events.
CREATE TABLE IF NOT EXISTS contact_message_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id  uuid NOT NULL REFERENCES contact_messages(id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  action      text NOT NULL,
  from_status text,
  to_status   text,
  detail      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_message_events_message_idx
  ON contact_message_events (message_id, created_at);

-- Durable notification queue. A saved message never depends on this succeeding.
CREATE TABLE IF NOT EXISTS message_outbox (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id          uuid NOT NULL REFERENCES contact_messages(id) ON DELETE CASCADE,
  channel             text NOT NULL DEFAULT 'email',
  kind                text NOT NULL DEFAULT 'notification',
  recipient           text NOT NULL,
  dedupe_key          text NOT NULL UNIQUE,
  state               text NOT NULL DEFAULT 'pending'
                      CHECK (state IN ('pending', 'sending', 'sent', 'failed', 'abandoned')),
  attempts            integer NOT NULL DEFAULT 0,
  max_attempts        integer NOT NULL DEFAULT 5,
  next_attempt_at     timestamptz NOT NULL DEFAULT now(),
  claimed_at          timestamptz,
  sent_at             timestamptz,
  provider_message_id text,
  last_error          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS message_outbox_due_idx
  ON message_outbox (state, next_attempt_at);
CREATE INDEX IF NOT EXISTS message_outbox_message_idx
  ON message_outbox (message_id);

-- Secondary-write failures, kept so a message that was saved can still be
-- trusted even when its handling history, queue row or audit entry was not.
--
-- Privacy: detail holds the error's class and code only — never the message,
-- the sender's name, email or phone. reference is a handle the visitor already
-- holds, and is safe to show an administrator.
CREATE TABLE IF NOT EXISTS contact_message_write_failures (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id  uuid REFERENCES contact_messages(id) ON DELETE CASCADE,
  reference   text,
  kind        text NOT NULL CHECK (kind IN ('timeline', 'queue', 'activity')),
  detail      text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid REFERENCES profiles(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS contact_message_write_failures_open_idx
  ON contact_message_write_failures (created_at DESC) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS contact_message_write_failures_message_idx
  ON contact_message_write_failures (message_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Security: contact messages and everything hanging off them are server-only.
--
-- The application connects with DATABASE_URL as the database role 'postgres'
-- (scripts/verify-connection-identity.ts proves it) and owns these tables. RLS
-- is therefore not enforced for the application, which is why no policy is
-- needed for it to keep working.
--
-- Supabase grants 'anon' and 'authenticated' broad privileges on public tables
-- by default. Without these statements an anon key could read private contact
-- messages, internal notes, the outbox and the failure records through the Data
-- API. Two independent barriers are installed:
--
--   1. RLS enabled with NO policy, so no row is visible to a non-owner even if
--      a grant is later re-added by hand or by a default privilege.
--   2. REVOKE of every privilege, so the grant itself is gone.
--
-- contact_messages is included because it holds the private messages. The other
-- public tables are deliberately untouched here: they are covered by the
-- table-by-table audit in docs/security/contact-message-rls.md.
--
-- service_role is deliberately left alone. It bypasses RLS by design, it is not
-- used by this application, and revoking from it would break other automations.
-- ---------------------------------------------------------------------------
ALTER TABLE contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_message_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_message_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_message_write_failures ENABLE ROW LEVEL SECURITY;

-- The REVOKE is guarded so this migration stays runnable on any PostgreSQL
-- engine: 'anon' and 'authenticated' are Supabase roles and do not exist on a
-- local PGlite database or a plain server. Nothing is created here.
DO $$
DECLARE
  client_role  text;
  target_table text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      FOREACH target_table IN ARRAY ARRAY[
        'contact_messages',
        'contact_message_notes',
        'contact_message_events',
        'message_outbox',
        'contact_message_write_failures'
      ] LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', target_table, client_role);
      END LOOP;
    END IF;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- Future tables: production's default privileges grant every table privilege
-- to 'anon' and 'authenticated' for tables created by 'postgres'. Without this
-- statement a table added in a later migration would be born exposed, exactly
-- as these five would have been.
--
-- Guarded twice: the roles must exist (PGlite, CI and plain PostgreSQL have no
-- Supabase roles) and the executing role must be able to speak for 'postgres'
-- (superusers and postgres itself can; a role with USAGE/inheritance can). If the roles
-- are present but the connection cannot alter 'postgres', this migration raises
-- instead of leaving future tables exposed. The runner checks the application
-- creator before any pending step. Hosted Supabase reserves supabase_admin; 014
-- blocks if it owns any object in public rather than trying to change its defaults.
--
-- Only the defaults of 'postgres' in 'public' are touched here. The internal
-- supabase_admin defaults are not changeable by a project owner, and
-- service_role is not mentioned anywhere.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
      OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated'))
     AND NOT (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
              AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')) THEN
    RAISE EXCEPTION '010_message_delivery: anon and authenticated must both exist; refusing to skip future-table protection';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)
       AND NOT pg_has_role(current_user, 'postgres', 'USAGE') THEN
      RAISE EXCEPTION '010_message_delivery: % cannot change default privileges for postgres; use a superuser or a role with USAGE/inheritance on postgres', current_user;
    END IF;
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, PUBLIC';
  END IF;
END
$$;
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

-- Born closed, like every table created after 010: RLS on, client-role grants
-- revoked where those roles exist (guarded so PGlite/plain Postgres run too).
ALTER TABLE audio_recordings ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON audio_recordings FROM anon, authenticated;
  END IF;
END
$$;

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

/**
 * Migration 012 — church operations: attendance, visitors, live, FAQ, testimonies
 * and the finance ledger.
 *
 * Everything here is additive and idempotent: new tables only, `IF NOT EXISTS`
 * throughout, no existing column touched, so the church's live data (members,
 * the one contact message, the published programme and sermon) is untouched and
 * the step is safe to re-run.
 *
 * Deliberate omissions:
 *   • No card or Mobile-Money credentials are stored. `giving_records` holds the
 *     ledger the church keeps by hand (a MoMo transfer recorded by the finance
 *     officer); provider-verified payments arrive later through a signed webhook
 *     and are marked `verified`, never inferred from a browser redirect.
 *   • No attendance check-in token is stored in the clear beyond the session id.
 *   • Testimonies carry their consent flags next to the body, so a public page
 *     can never publish one that was submitted without consent.
 */
const OPERATIONS = `
CREATE TABLE IF NOT EXISTS attendance_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL DEFAULT 'service',
  title       text NOT NULL,
  service_key text,
  occurs_on   date NOT NULL,
  starts_at   timestamptz,
  notes       text,
  created_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_sessions_kind CHECK (kind IN ('service', 'programme', 'other'))
);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_sessions_unique
  ON attendance_sessions (kind, occurs_on, lower(title));

CREATE TABLE IF NOT EXISTS attendance_records (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    uuid NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  profile_id    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  display_name  text NOT NULL,
  status        text NOT NULL DEFAULT 'present',
  is_guest      boolean NOT NULL DEFAULT false,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  recorded_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_records_status CHECK (status IN ('present', 'late', 'absent'))
);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_records_member_once
  ON attendance_records (session_id, profile_id) WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attendance_records_session_idx
  ON attendance_records (session_id, checked_in_at);

CREATE TABLE IF NOT EXISTS visitor_records (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name            text NOT NULL,
  phone                text,
  email                text,
  first_visit_on       date NOT NULL,
  gathering            text,
  invited_by           text,
  consent_follow_up    boolean NOT NULL DEFAULT false,
  follow_up_owner      uuid REFERENCES profiles(id) ON DELETE SET NULL,
  follow_up_status     text NOT NULL DEFAULT 'new',
  follow_up_note       text,
  follow_up_at         timestamptz,
  converted_profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_by           uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT visitor_records_status CHECK (follow_up_status IN ('new', 'contacted', 'visited_again', 'converted', 'closed'))
);
CREATE INDEX IF NOT EXISTS visitor_records_follow_up_idx
  ON visitor_records (follow_up_status, first_visit_on DESC);

-- How the guest prefers to be contacted, and how they found the church. Both are
-- optional: the register must be usable with a name and a date alone.
ALTER TABLE visitor_records ADD COLUMN IF NOT EXISTS contact_preference text NOT NULL DEFAULT 'either';
ALTER TABLE visitor_records ADD COLUMN IF NOT EXISTS heard_about text;
-- Constraint added only when absent, so the whole step re-runs cleanly the way
-- every other statement in this migration does (Postgres has no
-- "ADD CONSTRAINT IF NOT EXISTS").
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = to_regclass('public.visitor_records')
       AND conname = 'visitor_records_contact_preference'
  ) THEN
    ALTER TABLE visitor_records ADD CONSTRAINT visitor_records_contact_preference
      CHECK (contact_preference IN ('either', 'call', 'email', 'whatsapp', 'none'));
  END IF;
END
$$;

-- Every attendance after the first. first_visit_on on the register stays the
-- anchor; this table is what makes "came again" a fact rather than a free-text
-- status someone remembered to set. One row per visitor per day, so a
-- double-click cannot count one visit twice.
CREATE TABLE IF NOT EXISTS visitor_visits (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id  uuid NOT NULL REFERENCES visitor_records(id) ON DELETE CASCADE,
  visited_on  date NOT NULL,
  gathering   text,
  note        text,
  created_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT visitor_visits_once_per_day UNIQUE (visitor_id, visited_on)
);
CREATE INDEX IF NOT EXISTS visitor_visits_visitor_idx
  ON visitor_visits (visitor_id, visited_on DESC);
CREATE INDEX IF NOT EXISTS visitor_visits_recent_idx ON visitor_visits (visited_on DESC);

-- The follow-up log. A visitor can have several; the dashboard's pending and
-- overdue counts are derived from this table, not from a status someone typed.
CREATE TABLE IF NOT EXISTS visitor_follow_ups (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id   uuid NOT NULL REFERENCES visitor_records(id) ON DELETE CASCADE,
  owner_id     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  channel      text NOT NULL DEFAULT 'call',
  status       text NOT NULL DEFAULT 'pending',
  due_on       date,
  completed_at timestamptz,
  outcome      text,
  created_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT visitor_follow_ups_status CHECK (status IN ('pending', 'contacted', 'completed')),
  CONSTRAINT visitor_follow_ups_channel CHECK (channel IN ('call', 'whatsapp', 'email', 'visit', 'other')),
  CONSTRAINT visitor_follow_ups_completed_has_time
    CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS visitor_follow_ups_open_idx
  ON visitor_follow_ups (status, due_on) WHERE status <> 'completed';
CREATE INDEX IF NOT EXISTS visitor_follow_ups_visitor_idx
  ON visitor_follow_ups (visitor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_streams (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title           text NOT NULL,
  provider        text NOT NULL DEFAULT 'youtube',
  embed_url       text,
  watch_url       text,
  poster_url      text,
  recording_url   text,
  scheduled_start timestamptz,
  scheduled_end   timestamptz,
  state           text NOT NULL DEFAULT 'upcoming',
  is_published    boolean NOT NULL DEFAULT false,
  created_by      uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT live_streams_state CHECK (state IN ('upcoming', 'live', 'off_air', 'recorded'))
);
CREATE INDEX IF NOT EXISTS live_streams_schedule_idx
  ON live_streams (scheduled_start DESC);

CREATE TABLE IF NOT EXISTS faqs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question     text NOT NULL,
  answer       text NOT NULL,
  category     text NOT NULL DEFAULT 'general',
  sort_order   integer NOT NULL DEFAULT 100,
  status       text NOT NULL DEFAULT 'draft',
  reviewed_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT faqs_status CHECK (status IN ('draft', 'published'))
);
CREATE INDEX IF NOT EXISTS faqs_published_idx ON faqs (status, sort_order);

/*
 * Testimonies already exist from migration 003 as a simple published/approved
 * table (member_name, title, consent_given, is_published, approved_by).
 * Rather than create a second table and orphan whatever the church has recorded,
 * the existing one is widened in place. Existing rows are mapped by what they
 * already say: a published row whose author consented stays published; anything
 * else is held back as private, because consent is not inferred.
 */
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS author_name text;
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS author_profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS consent_public boolean NOT NULL DEFAULT false;
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS consent_contact boolean NOT NULL DEFAULT false;
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS published_at timestamptz;
ALTER TABLE testimonies ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
-- New testimonies carry no editorial title; the legacy column was mandatory.
ALTER TABLE testimonies ALTER COLUMN title DROP NOT NULL;

UPDATE testimonies
   SET consent_public = COALESCE(consent_given, false)
 WHERE consent_public = false AND consent_given = true;

UPDATE testimonies
   SET status = CASE
                  WHEN is_published IS TRUE AND consent_given IS TRUE THEN 'published'
                  WHEN approved_at IS NOT NULL THEN 'approved'
                  ELSE 'private'
                END
 WHERE status IS NULL;

UPDATE testimonies
   SET published_at = COALESCE(published_at, approved_at)
 WHERE status = 'published' AND published_at IS NULL;

UPDATE testimonies
   SET author_name = COALESCE(author_name, member_name, 'Member')
 WHERE author_name IS NULL;

ALTER TABLE testimonies ALTER COLUMN status SET DEFAULT 'submitted';
ALTER TABLE testimonies ALTER COLUMN status SET NOT NULL;
ALTER TABLE testimonies ALTER COLUMN author_name SET NOT NULL;
DO $$
BEGIN
  -- Scoped to testimonies: constraint names are per table, so a same-named
  -- constraint elsewhere must not make this step silently skip. A conflicting
  -- definition on testimonies itself is a release-check blocker, not a skip.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = to_regclass('public.testimonies') AND conname = 'testimonies_status'
  ) THEN
    ALTER TABLE testimonies ADD CONSTRAINT testimonies_status
      CHECK (status IN ('submitted', 'approved', 'published', 'private', 'rejected'));
  END IF;
END
$$;
CREATE INDEX IF NOT EXISTS testimonies_status_idx ON testimonies (status, created_at DESC);

CREATE TABLE IF NOT EXISTS giving_records (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donor_name      text,
  donor_phone     text,
  donor_profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  method          text NOT NULL DEFAULT 'momo',
  channel_ref     text,
  amount_pesewas  integer NOT NULL,
  currency        text NOT NULL DEFAULT 'GHS',
  category        text NOT NULL DEFAULT 'tithe',
  transaction_ref text,
  paid_on         date NOT NULL,
  status          text NOT NULL DEFAULT 'recorded',
  verified_by     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  verified_at     timestamptz,
  receipt_no      text,
  note            text,
  created_by      uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT giving_records_amount CHECK (amount_pesewas > 0),
  CONSTRAINT giving_records_method CHECK (method IN ('momo', 'bank_transfer', 'cash', 'provider')),
  CONSTRAINT giving_records_status CHECK (status IN ('recorded', 'pending', 'verified', 'failed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS giving_records_receipt_key
  ON giving_records (receipt_no) WHERE receipt_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS giving_records_paid_on_idx ON giving_records (paid_on DESC);

ALTER TABLE attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitor_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitor_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitor_follow_ups ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE faqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE testimonies ENABLE ROW LEVEL SECURITY;
ALTER TABLE giving_records ENABLE ROW LEVEL SECURITY;

-- Guarded so the step runs on PGlite and plain Postgres, where the Supabase
-- roles do not exist. Nothing is created here.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON attendance_sessions, attendance_records, visitor_records,
                  visitor_visits, visitor_follow_ups,
                  live_streams, faqs, testimonies, giving_records
      FROM anon, authenticated;
  END IF;
END
$$;
`;

/**
 * Migration 013 — the Head Pastor's biography.
 *
 * Three tables, because three different things are being recorded:
 *
 *   • `pastor_biography_facts` — the register of supplied personal facts, each with
 *     its verification state. This is where a fact that is not yet verified lives,
 *     so it can never be mistaken for approved public wording.
 *   • `pastor_biography_sections` — the drafted public wording: one row per
 *     section, with the state it has reached (supplied → verified → approved →
 *     published) and the facts it draws on.
 *   • `pastor_biography_revisions` — an append-only copy taken before every edit,
 *     so an approved version can be restored instead of retyped.
 *
 * The publication rule is enforced in SQL as well as in the app: a section may only
 * hold `published` when it is also marked `approved` (checked by the action layer)
 * and no fact it cites is flagged blocked. Editing approved wording drops the
 * section back to `supplied` — approval belongs to an exact revision, never to a
 * heading that later changed underneath it.
 */
const PASTOR_BIOGRAPHY = `
CREATE TABLE IF NOT EXISTS pastor_biography_facts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  label       text NOT NULL,
  detail      text NOT NULL,
  state       text NOT NULL DEFAULT 'supplied',
  blocked     boolean NOT NULL DEFAULT false,
  publishable boolean NOT NULL DEFAULT false,
  public_note text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pastor_biography_facts_state CHECK (state IN ('supplied', 'verified', 'approved', 'published'))
);

CREATE TABLE IF NOT EXISTS pastor_biography_sections (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key           text NOT NULL UNIQUE,
  kind          text NOT NULL DEFAULT 'chapter',
  heading       text NOT NULL,
  body          text NOT NULL,
  sort_order    integer NOT NULL DEFAULT 100,
  state         text NOT NULL DEFAULT 'supplied',
  fact_refs     text[] NOT NULL DEFAULT '{}',
  approval_note text,
  approved_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  approved_at   timestamptz,
  published_at  timestamptz,
  revision      integer NOT NULL DEFAULT 1,
  updated_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pastor_biography_sections_state CHECK (state IN ('supplied', 'verified', 'approved', 'published')),
  CONSTRAINT pastor_biography_sections_kind CHECK (kind IN ('chapter', 'vision', 'mission', 'emphasis', 'testimony', 'aspiration'))
);

CREATE TABLE IF NOT EXISTS pastor_biography_revisions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id uuid NOT NULL REFERENCES pastor_biography_sections(id) ON DELETE CASCADE,
  revision   integer NOT NULL,
  heading    text NOT NULL,
  body       text NOT NULL,
  state      text NOT NULL,
  fact_refs  text[] NOT NULL DEFAULT '{}',
  note       text,
  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pastor_biography_revisions_unique UNIQUE (section_id, revision)
);
CREATE INDEX IF NOT EXISTS pastor_biography_revisions_idx
  ON pastor_biography_revisions (section_id, revision DESC);

ALTER TABLE pastor_biography_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE pastor_biography_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pastor_biography_revisions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON pastor_biography_sections, pastor_biography_facts, pastor_biography_revisions
      FROM anon, authenticated;
  END IF;
END
$$;
`;

/**
 * 014 — close the client roles across the whole schema.
 *
 * The staging rehearsal found that only the tables created by the migration that
 * introduced them were closed to Supabase's `anon` and `authenticated` roles. Every
 * table from 002–009 still carried the broad grants a fresh Supabase project hands
 * out by default, so through the Data API those two roles could read `profiles`,
 * `sessions`, `owner_recovery_codes`, `giving_records` and thirty others.
 *
 * This step is deliberately blunt and idempotent: revoke on everything, stop future
 * tables inheriting the grants, and turn on row level security everywhere. The
 * application connects as the table owner (production's `postgres` role) and is not
 * subject to RLS, so nothing in the product changes — what changes is that the
 * publishable-key path can no longer reach the church's data at all.
 *
 * Hosted Supabase reserves `supabase_admin`; the project postgres role cannot
 * join it or change its default privileges. Do not try to grant membership or
 * claim those defaults are secured. Instead, the release preflight and this
 * migration fail closed if that protected role owns any object in `public`.
 * Supabase-managed extensions should live in the `extensions` (or another
 * required dedicated) schema, not `public`.
 *
 * Existing application tables, sequences and functions are revoked from both
 * client roles and PUBLIC. Defaults are changed for `postgres` and the connected
 * migration role in global and `public` scopes. Function defaults additionally
 * get an explicit owner-only EXECUTE grant: revoking the last function grant can
 * remove the catalog row and restore PostgreSQL's implicit PUBLIC EXECUTE default.
 * The final catalog query verifies direct grants, PUBLIC and grants inherited
 * through role membership before the migration can commit.
 *
 * `service_role`'s explicit grants are deliberately retained. On a plain
 * PostgreSQL/PGlite instance with neither client role, the Supabase
 * revoke/default section is skipped, while RLS is still enabled.
 */
const CLIENT_ROLE_LOCKDOWN = `
DO $$
DECLARE
  target record;
  creator text;
  scope text;
  schema_clause text;
BEGIN
  /* Never mistake a partial Supabase role set for a successful lockdown. */
  IF (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
      OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated'))
     AND NOT (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
              AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')) THEN
    RAISE EXCEPTION '014_client_role_lockdown: anon and authenticated must both exist; refusing to skip client-role protection';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) THEN
    /*
     * Supabase's reserved supabase_admin role cannot be joined by postgres and
     * its default ACLs cannot be changed by a project owner. Those defaults
     * only affect objects owned by that role, so block before any revoke if one
     * exists in public rather than claiming that object has been secured.
     */
    IF EXISTS (
      SELECT 1
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_roles owner_role ON owner_role.oid = c.relowner
       WHERE n.nspname = 'public'
         AND owner_role.rolname = 'supabase_admin'
         AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      UNION ALL
      SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        JOIN pg_roles owner_role ON owner_role.oid = p.proowner
       WHERE n.nspname = 'public'
         AND owner_role.rolname = 'supabase_admin'
    ) THEN
      RAISE EXCEPTION '014_client_role_lockdown: supabase_admin owns objects in public; move extension-owned objects to their required dedicated schema or contact Supabase Support before release';
    END IF;

    /* The migration identity must be able to change the postgres defaults. */
    FOREACH creator IN ARRAY ARRAY['postgres', current_user] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = creator)
         AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)
         AND NOT pg_has_role(current_user, creator, 'USAGE') THEN
        RAISE EXCEPTION '014_client_role_lockdown: % cannot change default privileges for %; use the owner connection or a migration role with USAGE/inheritance on postgres', current_user, creator;
      END IF;
    END LOOP;

    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated, PUBLIC;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated, PUBLIC;

    /*
     * Supabase-managed objects are not app-owned. Close the defaults that
     * govern new application objects created by postgres and the exact
     * migration identity, in both global and public-specific scopes.
     */
    FOREACH creator IN ARRAY ARRAY['postgres', current_user] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = creator) THEN
        FOREACH scope IN ARRAY ARRAY['global', 'public'] LOOP
          schema_clause := CASE WHEN scope = 'public' THEN ' IN SCHEMA public' ELSE '' END;
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I%s REVOKE ALL ON TABLES FROM anon, authenticated, PUBLIC', creator, schema_clause);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I%s REVOKE ALL ON SEQUENCES FROM anon, authenticated, PUBLIC', creator, schema_clause);
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I%s REVOKE ALL ON FUNCTIONS FROM anon, authenticated, PUBLIC', creator, schema_clause);
          /* Keep an explicit owner-only row; otherwise PUBLIC EXECUTE returns. */
          EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I%s GRANT EXECUTE ON FUNCTIONS TO %I', creator, schema_clause, creator);
        END LOOP;
      END IF;
    END LOOP;

    /* The same effective-ACL query is used by the read-only release gate. */
    IF EXISTS (${LOCKDOWN_MIGRATION_DEFAULT_VERIFICATION_QUERY}) THEN
      RAISE EXCEPTION '014_client_role_lockdown: default-privilege verification failed; future objects are not fully closed';
    END IF;
  END IF;

  FOR target IN
    SELECT c.relname AS name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target.name);
  END LOOP;
END
$$;
`;

const ACADEMY_AI_AND_BEST_SCORES = `
-- Teaching Academy: AI generation metadata & review workflow on questions --
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS difficulty text NOT NULL DEFAULT 'medium';
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'manual';
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'approved';
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS source_excerpt text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = to_regclass('public.questions') AND conname = 'questions_difficulty_check') THEN
    ALTER TABLE questions ADD CONSTRAINT questions_difficulty_check
      CHECK (difficulty IN ('easy', 'medium', 'hard'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = to_regclass('public.questions') AND conname = 'questions_origin_check') THEN
    ALTER TABLE questions ADD CONSTRAINT questions_origin_check
      CHECK (origin IN ('manual', 'ai_generated'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = to_regclass('public.questions') AND conname = 'questions_review_status_check') THEN
    ALTER TABLE questions ADD CONSTRAINT questions_review_status_check
      CHECK (review_status IN ('draft', 'approved'));
  END IF;
END
$$;

-- Teaching Academy: authoritative best score per (participant, quiz) -------
CREATE TABLE IF NOT EXISTS quiz_best_scores (
  profile_id           uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  quiz_id              uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  best_attempt_id      uuid REFERENCES attempts(id) ON DELETE SET NULL,
  best_score_points    integer NOT NULL DEFAULT 0 CHECK (best_score_points >= 0),
  best_score_possible  integer NOT NULL DEFAULT 0 CHECK (best_score_possible >= 0),
  best_score_percent   integer NOT NULL DEFAULT 0 CHECK (best_score_percent >= 0 AND best_score_percent <= 100),
  passed               boolean NOT NULL DEFAULT false,
  best_achieved_at     timestamptz NOT NULL DEFAULT now(),
  attempt_count        integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  first_attempt_passed boolean NOT NULL DEFAULT false,
  first_completed_at   timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, quiz_id)
);

CREATE INDEX IF NOT EXISTS quiz_best_scores_quiz_rank_idx
  ON quiz_best_scores (quiz_id, best_score_percent DESC, best_achieved_at ASC, profile_id ASC);

-- Idempotent backfill from finalised historical attempts (never deletes attempts).
INSERT INTO quiz_best_scores (
  profile_id,
  quiz_id,
  best_attempt_id,
  best_score_points,
  best_score_possible,
  best_score_percent,
  passed,
  best_achieved_at,
  attempt_count,
  first_attempt_passed,
  first_completed_at,
  updated_at
)
SELECT
  best.profile_id,
  best.quiz_id,
  best.id,
  GREATEST(0, COALESCE(best.score_points, 0)),
  GREATEST(0, COALESCE(best.score_possible, 0)),
  LEAST(100, GREATEST(0, COALESCE(best.score_percent, 0))),
  agg.any_passed,
  COALESCE(best.submitted_at, best.created_at),
  agg.attempt_count,
  COALESCE(first_att.passed, false),
  agg.first_completed_at,
  now()
FROM (
  SELECT DISTINCT ON (profile_id, quiz_id)
    id, profile_id, quiz_id, score_points, score_possible, score_percent,
    submitted_at, created_at
  FROM attempts
  WHERE status IN ('submitted', 'expired')
    AND score_percent IS NOT NULL
  ORDER BY profile_id, quiz_id,
           score_percent DESC,
           COALESCE(submitted_at, created_at) ASC,
           attempt_no ASC,
           id ASC
) best
JOIN (
  SELECT
    profile_id,
    quiz_id,
    COUNT(*)::int AS attempt_count,
    BOOL_OR(COALESCE(passed, false)) AS any_passed,
    MIN(COALESCE(submitted_at, created_at)) AS first_completed_at
  FROM attempts
  WHERE status IN ('submitted', 'expired')
    AND score_percent IS NOT NULL
  GROUP BY profile_id, quiz_id
) agg
  ON agg.profile_id = best.profile_id AND agg.quiz_id = best.quiz_id
LEFT JOIN (
  SELECT DISTINCT ON (profile_id, quiz_id)
    profile_id, quiz_id, passed
  FROM attempts
  WHERE status IN ('submitted', 'expired')
    AND score_percent IS NOT NULL
  ORDER BY profile_id, quiz_id,
           attempt_no ASC,
           COALESCE(submitted_at, created_at) ASC,
           id ASC
) first_att
  ON first_att.profile_id = best.profile_id AND first_att.quiz_id = best.quiz_id
ON CONFLICT (profile_id, quiz_id) DO NOTHING;

ALTER TABLE quiz_best_scores ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON quiz_best_scores FROM anon, authenticated;
  END IF;
END
$$;
`;

/**
 * 017 — the announcement revision.
 *
 * The public site shows each published announcement as a centred modal once per
 * browser. To remember that honestly across visits, the dismissal must be tied to
 * the announcement's identity *and* to its current wording:
 *
 *   - a different announcement is a different identity, so a newly published one
 *     still appears;
 *   - an edited announcement is the same identity with a new revision, so it can
 *     be shown again as an updated announcement.
 *
 * `announcements` has no `updated_at` column, and adding one would not be enough:
 * a database-level `now()` default changes whenever the row is written for any
 * reason, including an unrelated metadata edit. The application already owns the
 * write path (`saveAnnouncement`), so the revision is an explicit integer that
 * that action increments on every update. It is `NOT NULL DEFAULT 0` so existing
 * rows are valid with no backfill and nothing is rewritten.
 *
 * Read-only on purpose: no trigger, no row rewrite, no data change. Nothing in
 * this step touches an existing announcement's content.
 */
const ANNOUNCEMENT_REVISION = `
ALTER TABLE announcements
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = to_regclass('public.announcements')
                    AND conname = 'announcements_revision_check') THEN
    ALTER TABLE announcements ADD CONSTRAINT announcements_revision_check
      CHECK (revision >= 0);
  END IF;
END
$$;
`;

/**
 * Migration 018 — online payments, Google sign-in identities and password reset.
 * ---------------------------------------------------------------------------
 * Deliberately separate from the media and church-management migrations: this
 * step is the payments/auth workstream (branch arena/053e2848-…), and keeping
 * it additive and self-contained means it can be reviewed, applied or held
 * back without touching programme/media tables.
 *
 * It is additive only:
 *   • `profiles.password_hash` becomes nullable so a Google-created member can
 *     exist with no password until they set one (password sign-in refuses a
 *     null hash; see src/lib/auth/actions.ts). Existing rows are untouched.
 *   • `giving_records.status` widens to cancelled/expired/refunded for online
 *     transactions. Manual recording is unchanged.
 *   • New tables: giving_categories (administrator-configured purposes),
 *     payment_transactions (one row per online attempt, linked 1:1 to the
 *     giving ledger), payment_webhook_events (idempotency/audit — payload
 *     hashes only, never raw payloads), external_identities (Google `sub`
 *     anchored to a profile — provider-independent shape), oauth_transactions
 *     (state+nonce hashes for the Google flow), password_reset_tokens
 *     (hashed, single-use) and mfa_pending_logins (second-factor step after
 *     an external sign-in).
 *
 * No provider account, credential or live checkout is created by this step.
 * RLS is enabled and Supabase client roles revoked, matching 014's posture
 * for tables created after it.
 */
const PAYMENTS_GOOGLE_AUTH_PASSWORD_RESET = `
ALTER TABLE profiles ALTER COLUMN password_hash DROP NOT NULL;

DO $$
BEGIN
  ALTER TABLE giving_records DROP CONSTRAINT IF EXISTS giving_records_status;
  ALTER TABLE giving_records ADD CONSTRAINT giving_records_status
    CHECK (status IN ('recorded', 'pending', 'verified', 'failed', 'cancelled', 'expired', 'refunded'));
EXCEPTION WHEN undefined_table THEN
  RAISE NOTICE 'giving_records missing; 018 run out of order';
END
$$;

CREATE TABLE IF NOT EXISTS giving_categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  value       text NOT NULL UNIQUE,
  label       text NOT NULL,
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  sort_order  integer NOT NULL DEFAULT 100,
  created_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT giving_categories_value_check CHECK (value ~ '^[a-z][a-z0-9_-]{1,39}$')
);
CREATE INDEX IF NOT EXISTS giving_categories_active_idx
  ON giving_categories (is_active, sort_order, label);

INSERT INTO giving_categories (value, label, sort_order) VALUES
  ('tithe', 'Tithe', 10),
  ('offering', 'Offering', 20),
  ('donation', 'Donation', 30),
  ('seed', 'Seed', 40),
  ('building', 'Building fund', 50),
  ('welfare', 'Welfare', 60),
  ('missions', 'Missions', 70),
  ('other', 'Other', 80)
ON CONFLICT (value) DO NOTHING;

CREATE TABLE IF NOT EXISTS payment_transactions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giving_record_id      uuid NOT NULL REFERENCES giving_records(id) ON DELETE CASCADE,
  provider              text NOT NULL,
  our_reference         text NOT NULL,
  provider_reference    text,
  provider_transaction_id text,
  amount_pesewas        integer NOT NULL,
  fee_pesewas           integer,
  currency              text NOT NULL DEFAULT 'GHS',
  status                text NOT NULL DEFAULT 'pending',
  channel               text,
  failure_code          text,
  donor_email           text,
  expires_at            timestamptz,
  verified_at           timestamptz,
  receipt_issued_at     timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_transactions_provider_check
    CHECK (provider IN ('paystack', 'flutterwave', 'mock')),
  CONSTRAINT payment_transactions_amount_check CHECK (amount_pesewas > 0),
  CONSTRAINT payment_transactions_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT payment_transactions_status_check
    CHECK (status IN ('pending', 'processing', 'succeeded', 'failed', 'cancelled',
                      'expired', 'needs_review', 'refunded', 'partially_refunded'))
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_our_ref_key
  ON payment_transactions (our_reference);
CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_provider_ref_key
  ON payment_transactions (provider, provider_reference)
  WHERE provider_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_giving_key
  ON payment_transactions (giving_record_id);
CREATE INDEX IF NOT EXISTS payment_transactions_status_idx
  ON payment_transactions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_transactions_expiry_idx
  ON payment_transactions (expires_at)
  WHERE status IN ('pending', 'processing');

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider          text NOT NULL,
  provider_event_id text,
  payment_reference text,
  event_type        text,
  signature_valid   boolean NOT NULL DEFAULT false,
  payload_hash      text NOT NULL,
  outcome           text NOT NULL DEFAULT 'received',
  received_at       timestamptz NOT NULL DEFAULT now(),
  processed_at      timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_webhook_events_key
  ON payment_webhook_events (provider, provider_event_id)
  WHERE provider_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payment_webhook_events_received_idx
  ON payment_webhook_events (received_at DESC);

CREATE TABLE IF NOT EXISTS external_identities (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id       uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider         text NOT NULL,
  provider_subject text NOT NULL,
  provider_email   text,
  email_verified   boolean NOT NULL DEFAULT false,
  linked_at        timestamptz NOT NULL DEFAULT now(),
  last_seen_at     timestamptz,
  revoked_at       timestamptz,
  CONSTRAINT external_identities_provider_check CHECK (provider IN ('google'))
);
CREATE UNIQUE INDEX IF NOT EXISTS external_identities_subject_key
  ON external_identities (provider, provider_subject);
CREATE UNIQUE INDEX IF NOT EXISTS external_identities_profile_provider_key
  ON external_identities (profile_id, provider);
CREATE INDEX IF NOT EXISTS external_identities_profile_idx
  ON external_identities (profile_id);

CREATE TABLE IF NOT EXISTS oauth_transactions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_hash  text NOT NULL,
  nonce_hash  text NOT NULL,
  provider    text NOT NULL DEFAULT 'google',
  mode        text NOT NULL DEFAULT 'sign_in',
  profile_id  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  next_url    text,
  ip_hash     text,
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT oauth_transactions_mode_check CHECK (mode IN ('sign_in', 'link'))
);
CREATE UNIQUE INDEX IF NOT EXISTS oauth_transactions_state_key
  ON oauth_transactions (state_hash);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash    text NOT NULL,
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  ip_hash       text,
  created_by_admin_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS password_reset_tokens_hash_key
  ON password_reset_tokens (token_hash);
CREATE INDEX IF NOT EXISTS password_reset_tokens_profile_idx
  ON password_reset_tokens (profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS mfa_pending_logins (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id  uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash  text NOT NULL,
  provider    text NOT NULL DEFAULT 'google',
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mfa_pending_logins_hash_key
  ON mfa_pending_logins (token_hash);

ALTER TABLE giving_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE external_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE mfa_pending_logins ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON giving_categories, payment_transactions, payment_webhook_events,
                  external_identities, oauth_transactions, password_reset_tokens,
                  mfa_pending_logins
      FROM anon, authenticated;
  END IF;
END
$$;
`;

/**
 * 019 — church-schedule and visitor-intake integration.
 * Numbering is coordinated with audio/media (015) and payments PR #39 (018).
 *
 * The application's weekday vocabulary is Sunday=1 through Saturday=7. The
 * original seed used JavaScript's Sunday=0 convention, so known seeded rows could
 * render as an empty day. Only rows that exactly match the two approved services
 * are normalised; times, timezone, labels and any unrelated/custom rows are left
 * untouched. No production data is changed by this file until an operator runs the
 * explicit migration command.
 *
 * Visit requests also need to record the visitor's own follow-up choice and the
 * later link to the actual visitor register. An expected visit is not an actual
 * attendance, so this migration deliberately does not create visitor rows.
 */
const SERVICE_AND_VISITOR_INTEGRATION = `
UPDATE service_times SET day_of_week = 1
 WHERE day_of_week = 0
   AND label IN ('Sunday Service', 'Sunday Morning Service')
   AND start_time = '08:20' AND end_time = '10:30'
   AND timezone = 'Africa/Accra';

UPDATE service_times SET day_of_week = 4
 WHERE day_of_week = 3
   AND label IN ('Midweek Service', 'Wednesday Midweek Service')
   AND start_time = '19:20' AND end_time = '21:00'
   AND timezone = 'Africa/Accra';

ALTER TABLE visit_requests
  ADD COLUMN IF NOT EXISTS consent_follow_up boolean NOT NULL DEFAULT false;
ALTER TABLE visit_requests
  ADD COLUMN IF NOT EXISTS contact_preference text NOT NULL DEFAULT 'none';
UPDATE visit_requests SET contact_preference = 'none' WHERE consent_follow_up = false;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = to_regclass('public.visit_requests')
       AND conname = 'visit_requests_contact_consent'
  ) THEN
    ALTER TABLE visit_requests ADD CONSTRAINT visit_requests_contact_consent
      CHECK (
        contact_preference IN ('either', 'call', 'email', 'whatsapp', 'none')
        AND (
          (consent_follow_up = true AND contact_preference <> 'none')
          OR (consent_follow_up = false AND contact_preference = 'none')
        )
      );
  END IF;
END
$$;
ALTER TABLE visit_requests
  ADD COLUMN IF NOT EXISTS visitor_record_id uuid REFERENCES visitor_records(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS visit_requests_visitor_record_idx
  ON visit_requests (visitor_record_id);
`;

/**
 * 020_media_promotions — campaigns, fixed placements and approval metadata.
 *
 * This is deliberately a new step, not a change to 015/018/019. Campaigns are
 * drafted and submitted by media/events administrators; only the Super Admin
 * approves them. The public read model derives live/scheduled/expired from the
 * approval state and the clock, so an expired row cannot remain visible because
 * a cached page was rendered earlier. Placement rows reuse the existing media
 * asset store; no new storage service or credential is introduced.
 */
const MEDIA_PROMOTIONS = `
CREATE TABLE IF NOT EXISTS promotion_campaigns (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text NOT NULL UNIQUE,
  title            text NOT NULL,
  description      text,
  destination_url  text NOT NULL,
  media_asset_id   uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  starts_at        timestamptz,
  ends_at          timestamptz,
  approval_status  text NOT NULL DEFAULT 'draft',
  created_by       uuid REFERENCES profiles(id) ON DELETE SET NULL,
  submitted_by     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  submitted_at     timestamptz,
  reviewed_by      uuid REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at      timestamptz,
  review_note      text,
  archived_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promotion_campaigns_approval CHECK (
    approval_status IN ('draft', 'pending', 'approved', 'rejected')
  ),
  CONSTRAINT promotion_campaigns_schedule CHECK (
    starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at
  )
);

CREATE TABLE IF NOT EXISTS promotion_placements (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES promotion_campaigns(id) ON DELETE CASCADE,
  slot        text NOT NULL,
  position    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promotion_placements_slot CHECK (
    slot IN ('homepage_hero', 'homepage_secondary', 'events_sidebar', 'audio_library', 'sermons_sidebar')
  ),
  CONSTRAINT promotion_placements_position CHECK (position >= 0),
  UNIQUE (campaign_id, slot)
);

CREATE INDEX IF NOT EXISTS promotion_campaigns_publication_idx
  ON promotion_campaigns (approval_status, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS promotion_campaigns_submission_idx
  ON promotion_campaigns (approval_status, submitted_at);
CREATE INDEX IF NOT EXISTS promotion_placements_slot_idx
  ON promotion_placements (slot, campaign_id);

ALTER TABLE promotion_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE promotion_placements ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON promotion_campaigns FROM anon, authenticated;
    REVOKE ALL ON promotion_placements FROM anon, authenticated;
  END IF;
END
$$;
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
  { name: "010_message_delivery", sql: MESSAGE_DELIVERY },
  { name: "011_programme_confirmation", sql: PROGRAMME_CONFIRMATION },
  { name: "012_church_operations", sql: OPERATIONS },
  { name: "013_pastor_biography", sql: PASTOR_BIOGRAPHY },
  { name: "014_client_role_lockdown", sql: CLIENT_ROLE_LOCKDOWN },
  { name: "015_programme_promotion_audio", sql: PROGRAMME_PROMOTION_AUDIO },
  { name: "016_academy_ai_and_best_scores", sql: ACADEMY_AI_AND_BEST_SCORES },
  { name: "017_announcement_revision", sql: ANNOUNCEMENT_REVISION },
  { name: "018_payments_google_auth_password_reset", sql: PAYMENTS_GOOGLE_AUTH_PASSWORD_RESET },
  { name: "019_service_and_visitor_integration", sql: SERVICE_AND_VISITOR_INTEGRATION },
  { name: "020_media_promotions", sql: MEDIA_PROMOTIONS },
];
