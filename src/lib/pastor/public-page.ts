/**
 * The one decision the public biography page has to make before it reads anything.
 *
 * A Vercel Preview deployment has no database (`DATABASE_URL` is scoped to
 * Production) and the repository deliberately refuses to fall back to embedded
 * PGlite there — see `src/lib/preview-mode.ts` and the refusal in
 * `src/lib/db/index.ts`. Asking PGlite-backed reads on such a deployment threw
 * "Preview deployments are read-only: no database is connected" straight out of
 * `/about/pastor` as a 500, which is not an honest state for a public page.
 *
 * So the page asks this module first. In database-free Preview mode it answers
 * with an empty list and lets the page render its existing "awaiting approval"
 * panel, with one extra sentence saying the preview has no database. It does
 * **not** fall back to `DRAFT_SECTIONS`: unapproved wording about a living person
 * must never be served from a code path that skipped approval, and a preview
 * deployment is exactly where that mistake would be easiest to make.
 *
 * Everywhere else — Production, local development on PGlite, any environment with
 * a database — the read goes through `listPublishedSections()` unchanged and any
 * error it raises is left alone. A production failure must still fail loudly;
 * swallowing it would turn a database outage into a quiet empty biography.
 */
import { previewContentMode } from "@/lib/preview-mode";
import { listPublishedSections, type Section } from "./store";

export type PublicBiography = {
  /** True when this deployment has no database and is therefore read-only. */
  preview: boolean;
  /** Published sections only — never drafts, never `DRAFT_SECTIONS`. */
  sections: Section[];
};

export type LoadOptions = {
  /**
   * Overrides the Preview decision. The page passes `previewContentMode()`
   * explicitly so the two functions that need it cannot drift apart; tests pass
   * it directly so no environment variable has to be mutated.
   */
  preview?: boolean;
  /** Injected for tests. Defaults to the real published-sections query. */
  list?: () => Promise<Section[]>;
  /** Only read when `preview` is not supplied. */
  env?: Readonly<Record<string, string | undefined>>;
};

export async function loadPublicBiography(options: LoadOptions = {}): Promise<PublicBiography> {
  const preview = options.preview ?? previewContentMode(options.env ?? process.env);

  // Database-free Preview: answer without touching the database at all. No query,
  // no migration, no throw — and no drafts.
  if (preview) return { preview: true, sections: [] };

  const list = options.list ?? (() => listPublishedSections());
  // Deliberately uncaught: a database error in Production is a failure, not an empty page.
  const sections = await list();
  return { preview: false, sections };
}
