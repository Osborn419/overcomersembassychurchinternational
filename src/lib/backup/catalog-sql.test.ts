import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG_SQL } from "./catalog-sql";

test("backup row digests use a fixed C collation", () => {
  assert.ok(
    CATALOG_SQL.includes('string_agg(x::text, \'\'|\'\' ORDER BY x::text COLLATE "C")'),
    "row serialization must be ordered with PostgreSQL's bytewise C collation, not the database default",
  );
});

test("backup row digests still cover every public ordinary table", () => {
  assert.match(CATALOG_SQL, /WHERE n\.nspname = 'public' AND c\.relkind = 'r'\) s\)/);
  assert.match(CATALOG_SQL, /md5\(coalesce\(string_agg\(/);
});
