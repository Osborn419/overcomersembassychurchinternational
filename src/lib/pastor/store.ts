/**
 * Database reads for the biography. Writes live in `src/lib/actions/pastor.ts`,
 * where the permission check and the state machine are enforced together.
 */
import { q, queryOne } from "@/lib/db";
import type { BioState, SectionLike } from "./state";

export type Section = SectionLike & {
  kind: string;
  approvalNote: string | null;
  approvedBy: string | null;
  revision: number;
  updatedAt: string;
};

export type Fact = {
  code: string;
  label: string;
  detail: string;
  state: BioState;
  blocked: boolean;
  publishable: boolean;
  publicNote: string | null;
};

export type Revision = {
  id: string;
  sectionId: string;
  revision: number;
  heading: string;
  body: string;
  state: BioState;
  factRefs: string[];
  note: string | null;
  createdAt: string;
};

function mapSection(row: Record<string, unknown>): Section {
  return {
    id: String(row.id),
    key: String(row.key),
    kind: String(row.kind),
    heading: String(row.heading),
    body: String(row.body),
    sortOrder: Number(row.sortOrder),
    state: row.state as BioState,
    factRefs: (row.factRefs as string[]) ?? [],
    approvalNote: (row.approvalNote as string) ?? null,
    approvedBy: (row.approvedBy as string) ?? null,
    approvedAt: (row.approvedAt as string) ?? null,
    publishedAt: (row.publishedAt as string) ?? null,
    revision: Number(row.revision ?? 1),
    updatedAt: String(row.updatedAt),
  };
}

const SECTION_COLUMNS = `id, key, kind, heading, body, sort_order AS "sortOrder", state,
       fact_refs AS "factRefs", approval_note AS "approvalNote", approved_by AS "approvedBy",
       approved_at AS "approvedAt", published_at AS "publishedAt", revision, updated_at AS "updatedAt"`;

/** Every section, including the vision and mission statements, in display order. */
export async function listSections(): Promise<Section[]> {
  const rows = await q<Record<string, unknown>>(
    `SELECT ${SECTION_COLUMNS} FROM pastor_biography_sections ORDER BY sort_order ASC, heading ASC`,
  );
  return rows.map(mapSection);
}

/** Only what the Head Pastor approved and the church published. */
export async function listPublishedSections(): Promise<Section[]> {
  const rows = await q<Record<string, unknown>>(
    `SELECT ${SECTION_COLUMNS} FROM pastor_biography_sections
      WHERE state = 'published' ORDER BY sort_order ASC, heading ASC`,
  );
  return rows.map(mapSection);
}

export async function getSectionByKey(key: string): Promise<Section | null> {
  const row = await queryOne<Record<string, unknown>>(
    `SELECT ${SECTION_COLUMNS} FROM pastor_biography_sections WHERE key = $1`,
    [key],
  );
  return row ? mapSection(row) : null;
}

/** Normalise the driver's Date objects to ISO strings before they cross into React. */
function mapRevision(row: Record<string, unknown>): Revision {
  const createdAt = row.createdAt;
  return {
    id: String(row.id),
    sectionId: String(row.sectionId),
    revision: Number(row.revision),
    heading: String(row.heading),
    body: String(row.body),
    state: row.state as BioState,
    factRefs: (row.factRefs as string[]) ?? [],
    note: (row.note as string) ?? null,
    createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt ?? ""),
  };
}

export async function listRevisions(sectionId: string, limit = 20): Promise<Revision[]> {
  const rows = await q<Record<string, unknown>>(
    `SELECT id, section_id AS "sectionId", revision, heading, body, state,
            fact_refs AS "factRefs", note, created_at AS "createdAt"
       FROM pastor_biography_revisions
      WHERE section_id = $1
      ORDER BY revision DESC
      LIMIT $2`,
    [sectionId, limit],
  );
  return rows.map(mapRevision);
}

export async function getRevision(id: string): Promise<Revision | null> {
  const row = await queryOne<Record<string, unknown>>(
    `SELECT id, section_id AS "sectionId", revision, heading, body, state,
            fact_refs AS "factRefs", note, created_at AS "createdAt"
       FROM pastor_biography_revisions WHERE id = $1`,
    [id],
  );
  return row ? mapRevision(row) : null;
}

export async function listFacts(): Promise<Fact[]> {
  return q<Fact>(
    `SELECT code, label, detail, state, blocked, publishable, public_note AS "publicNote"
       FROM pastor_biography_facts ORDER BY code ASC`,
  );
}

/** The codes an editor must settle before a section quoting them may be published. */
export async function blockedFactCodes(): Promise<string[]> {
  const rows = await q<{ code: string }>(`SELECT code FROM pastor_biography_facts WHERE blocked = true`);
  return rows.map((row) => row.code);
}

export async function biographyCounts(): Promise<{
  total: number;
  published: number;
  awaitingApproval: number;
  blocked: number;
}> {
  const rows = await q<{ total: number; published: number; awaiting: number; blocked: number }>(
    `SELECT
       (SELECT COUNT(*)::int FROM pastor_biography_sections) AS total,
       (SELECT COUNT(*)::int FROM pastor_biography_sections WHERE state = 'published') AS published,
       (SELECT COUNT(*)::int FROM pastor_biography_sections WHERE state IN ('supplied','verified')) AS awaiting,
       (SELECT COUNT(*)::int FROM pastor_biography_facts WHERE blocked = true) AS blocked`,
  );
  const row = rows[0] ?? { total: 0, published: 0, awaiting: 0, blocked: 0 };
  return { total: row.total, published: row.published, awaitingApproval: row.awaiting, blocked: row.blocked };
}
