/**
 * Load the Head Pastor's biography draft from the supplied facts.
 *
 * Safe to re-run: facts and sections are inserted only when their code or key is
 * absent, and an existing section is never overwritten — editorial work must not be
 * destroyed by a seed. Everything it writes is at state `supplied`: drafted, not
 * verified, not approved, not public.
 *
 *   npm run seed:biography            (uses whatever database the environment selects)
 *   PGLITE_DATA_DIR=/tmp/x DB_DRIVER=pglite npx tsx scripts/seed-pastor-biography.ts
 */
import { q, queryOne } from "../src/lib/db";
import { ensureMigrated } from "../src/lib/db/migrate";
import { BIOGRAPHY_FACTS, DRAFT_SECTIONS } from "../src/lib/pastor/source";

await ensureMigrated();

let factsAdded = 0;
for (const fact of BIOGRAPHY_FACTS) {
  const existing = await queryOne<{ code: string }>(
    `SELECT code FROM pastor_biography_facts WHERE code = $1`,
    [fact.code],
  );
  if (existing) continue;
  await q(
    `INSERT INTO pastor_biography_facts (code, label, detail, blocked, public_note)
     VALUES ($1, $2, $3, $4, $5)`,
    [fact.code, fact.label, fact.detail, fact.blocked ?? false, fact.publicNote ?? null],
  );
  factsAdded += 1;
}

let sectionsAdded = 0;
for (const section of DRAFT_SECTIONS) {
  const existing = await queryOne<{ key: string }>(
    `SELECT key FROM pastor_biography_sections WHERE key = $1`,
    [section.key],
  );
  if (existing) continue;
  await q(
    `INSERT INTO pastor_biography_sections (key, kind, heading, body, sort_order, state, fact_refs)
     VALUES ($1, $2, $3, $4, $5, 'supplied', $6)`,
    [section.key, section.kind, section.heading, section.body, section.sortOrder, section.factRefs],
  );
  sectionsAdded += 1;
}

console.log(
  `Biography seed complete: ${factsAdded} facts added, ${sectionsAdded} sections added. ` +
    `Nothing is public — every section is at state "supplied" until it is verified, approved and published in /admin/pastor.`,
);
process.exit(0);
