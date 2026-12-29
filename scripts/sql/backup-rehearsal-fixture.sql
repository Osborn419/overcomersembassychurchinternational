-- Synthetic data for the backup rehearsal (docs/OPERATIONS.md, Stage 0).
-- Shape and volume mirror the real tables closely enough to exercise the whole
-- dump -> encrypt -> restore -> count path. Nothing here is real, and nothing
-- here ever touches production.
--
-- Safe to run more than once in the same rehearsal database: it drops and
-- recreates only its own tables.

DROP TABLE IF EXISTS contact_message_notes, contact_messages, prayer_requests, profiles CASCADE;

-- The Supabase roles the dump refers to. Created only if missing, because the
-- rehearsal cluster is a plain PostgreSQL server.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN
    CREATE ROLE supabase_admin NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    CREATE ROLE supabase_auth_admin NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dashboard_user') THEN
    CREATE ROLE dashboard_user NOLOGIN;
  END IF;
END
$$;

CREATE TABLE contact_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name   text NOT NULL,
  email       text NOT NULL,
  subject     text,
  message     text NOT NULL,
  reference   text,
  category    text NOT NULL DEFAULT 'general',
  status      text NOT NULL DEFAULT 'new',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX contact_messages_reference_key
  ON contact_messages (reference) WHERE reference IS NOT NULL;

CREATE TABLE contact_message_notes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid REFERENCES contact_messages(id) ON DELETE CASCADE,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE prayer_requests (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  body       text NOT NULL,
  is_private boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE profiles (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  email     text NOT NULL
);

-- Two of the four closed to the client roles, exactly as production is after 010.
ALTER TABLE contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE prayer_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON contact_messages FROM anon, authenticated;
REVOKE ALL ON prayer_requests FROM anon, authenticated;

-- These synthetic ACLs make the restore discover principals beyond the original
-- three-role preparation. In particular, pg_restore emits a DEFAULT ACL statement
-- for supabase_admin, which is the production failure shape under repair.
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  GRANT SELECT ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_auth_admin IN SCHEMA public
  GRANT SELECT ON TABLES TO dashboard_user;
CREATE POLICY synthetic_dashboard_read ON contact_messages
  FOR SELECT TO dashboard_user USING (true);

INSERT INTO contact_messages (full_name, email, subject, message, reference) VALUES
  ('Ama Mensah',    'ama@example.test',   'General', 'Please pray for my family — ünïcode ✓ 🙂', 'AAAAAAAAAAAAAAAAAAAA'),
  ('Kwesi Boateng', 'kwesi@example.test', 'General', 'Hello',                                   'BBBBBBBBBBBBBBBBBBBB'),
  ('Yaa Asantewaa', 'yaa@example.test',   'General', repeat('x', 20000),                       'CCCCCCCCCCCCCCCCCCCC');

INSERT INTO contact_message_notes (message_id, body)
  SELECT id, 'Synthetic note' FROM contact_messages ORDER BY reference LIMIT 2;

INSERT INTO prayer_requests (body) VALUES ('Synthetic private request 1'), ('Synthetic private request 2'), ('Synthetic private request 3');
INSERT INTO profiles (full_name, email) VALUES ('Ama Mensah', 'ama@example.test'), ('Kwesi Boateng', 'kwesi@example.test');
