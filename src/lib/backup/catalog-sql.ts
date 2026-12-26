/**
 * The catalog query the backup comparison is built on.
 *
 * It reads structure, permissions and a deterministic digest per table — never row
 * contents. It is one query so the source and the restored database are measured by
 * exactly the same instrument; two queries could drift and the comparison would be
 * meaningless.
 */
export const CATALOG_SQL = `
WITH tables AS (
  SELECT c.relname AS name, pg_get_userbyid(c.relowner) AS owner,
         c.relrowsecurity AS rls, c.relforcerowsecurity AS rls_forced
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r'
),
columns AS (
  SELECT table_name, column_name, data_type, is_nullable, column_default,
         is_identity, identity_generation, is_generated, generation_expression
    FROM information_schema.columns WHERE table_schema = 'public'
),
constraints AS (
  SELECT c.relname AS table_name, con.conname AS name, con.contype::text AS kind,
         pg_get_constraintdef(con.oid) AS definition, con.convalidated AS validated
    FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
),
indexes AS (
  SELECT tablename AS table_name, indexname AS name, indexdef AS definition
    FROM pg_indexes WHERE schemaname = 'public'
),
grants AS (
  SELECT table_schema AS schema_name, table_name, grantee,
         string_agg(privilege_type, ',' ORDER BY privilege_type) AS privileges
    FROM information_schema.role_table_grants WHERE table_schema = 'public'
   GROUP BY table_schema, table_name, grantee
),
schema_grants AS (
  SELECT n.nspname AS schema_name, pg_get_userbyid(n.nspowner) AS owner
    FROM pg_namespace n WHERE n.nspname = 'public'
),
sequence_grants AS (
  SELECT c.relname AS sequence_name, a.grantee::regrole::text AS grantee,
         string_agg(a.privilege_type, ',' ORDER BY a.privilege_type) AS privileges
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(c.relacl) a
   WHERE n.nspname = 'public' AND c.relkind = 'S'
   GROUP BY c.relname, a.grantee
),
policies AS (
  SELECT c.relname AS table_name, p.polname AS name, p.polcmd::text AS command,
         (SELECT string_agg(r.rolname, ',' ORDER BY r.rolname)
            FROM unnest(p.polroles) ro(oid) JOIN pg_roles r ON r.oid = ro.oid) AS roles,
         coalesce(pg_get_expr(p.polqual, p.polrelid), '') AS using_expression,
         coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') AS with_check_expression
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
),
sequences AS (
  SELECT c.relname AS name, format_type(s.seqtypid, NULL) AS data_type,
         s.seqstart AS start_value, s.seqincrement AS increment_by,
         s.seqmax AS max_value, s.seqmin AS min_value, s.seqcache AS cache_size,
         s.seqcycle AS cycle,
         (SELECT ps.last_value FROM pg_sequences ps
           WHERE ps.schemaname = 'public' AND ps.sequencename = c.relname) AS last_value
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_sequence s ON s.seqrelid = c.oid
   WHERE n.nspname = 'public' AND c.relkind = 'S'
)
SELECT json_build_object(
  'tables', (SELECT coalesce(json_agg(t ORDER BY t.name), '[]'::json) FROM tables t),
  'columns', (SELECT coalesce(json_agg(c ORDER BY c.table_name, c.column_name), '[]'::json) FROM columns c),
  'constraints', (SELECT coalesce(json_agg(c ORDER BY c.table_name, c.name), '[]'::json) FROM constraints c),
  'indexes', (SELECT coalesce(json_agg(i ORDER BY i.table_name, i.name), '[]'::json) FROM indexes i),
  'grants', (SELECT coalesce(json_agg(g ORDER BY g.table_name, g.grantee), '[]'::json) FROM grants g),
  'sequence_grants', (SELECT coalesce(json_agg(g ORDER BY g.sequence_name, g.grantee), '[]'::json) FROM sequence_grants g),
  'schema_grants', (SELECT coalesce(json_agg(s ORDER BY s.schema_name), '[]'::json) FROM schema_grants s),
  'policies', (SELECT coalesce(json_agg(p ORDER BY p.table_name, p.name), '[]'::json) FROM policies p),
  'sequences', (SELECT coalesce(json_agg(s ORDER BY s.name), '[]'::json) FROM sequences s),
  'ledger', (SELECT coalesce(json_agg(m ORDER BY m.name), '[]'::json) FROM (SELECT name FROM public.schema_migrations) m),
  'counts', (SELECT coalesce(json_object_agg(name, n), '{}'::json) FROM (
      SELECT c.relname AS name,
             (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', c.relname), false, true, '')))[1]::text::bigint AS n
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r') s),
  'digests', (SELECT coalesce(json_object_agg(name, d), '{}'::json) FROM (
      SELECT c.relname AS name,
             (xpath('/row/d/text()', query_to_xml(format('SELECT md5(coalesce(string_agg(x::text, ''|'' ORDER BY x::text), '''')) AS d FROM public.%I x', c.relname), false, true, '')))[1]::text AS d
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r') s)
)::text AS catalog;
`;
