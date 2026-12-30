"use server";

/**
 * Biography workflow actions.
 *
 * Two permissions, split deliberately:
 *
 *   • `biography.manage` — create and edit sections, verify fact references, reorder,
 *     restore revisions and maintain wording that is already published. Held by the
 *     Content Administrator and Super Admin.
 *   • `biography.approve` — approve the exact wording for first publication and
 *     unpublish it. Held by the Super Admin alone, because the Head Pastor is the only
 *     person who can approve the first public version of his biography.
 *
 * The state machine is enforced here, not in the interface: a hand-crafted POST that
 * jumps straight from `supplied` to `published` is refused.
 */
import { revalidatePath } from "next/cache";
import { q, queryOne, transaction } from "@/lib/db";
import { getActor, requestContext } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { recordActivity } from "@/lib/audit";
import { type PermissionKey, requirePermission } from "@/lib/rbac";
import {
  type BioState,
  canApprove,
  canPublishSection,
  canVerify,
  isBioKind,
  isBioState,
  publishBlockedReason,
  sectionKeyFrom,
  stateAfterEdit,
  validateSectionInput,
} from "@/lib/pastor/state";
import { getSectionByKey, getRevision } from "@/lib/pastor/store";
import { FIRST_PUBLICATION_PACKAGE, FIRST_PUBLICATION_FACT_CODES } from "@/lib/pastor/first-publication-package";

export interface PastorState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
}

async function guard(permission: PermissionKey) {
  const actor = await getActor();
  return requirePermission(actor, permission);
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();

function revalidateBiography() {
  revalidatePath("/admin/pastor");
  revalidatePath("/about/pastor");
  revalidatePath("/about");
  revalidatePath("/sitemap.xml");
}


/**
 * First publication of the approved biography package.
 *
 * Only the Super Admin/Head Pastor can run this action. The admin page presents
 * the exact package text and requires an explicit confirmation checkbox. All
 * section updates, revision snapshots and the publication audit entry happen in
 * one database transaction. The separate proposed vision/mission records are
 * intentionally excluded from this biography package.
 */
export async function publishApprovedBiographyPackage(
  _prev: PastorState | null,
  formData: FormData,
): Promise<PastorState> {
  try {
    const actor = await guard("biography.approve");
    if (text(formData, "confirmed") !== "yes") {
      return { ok: false, message: "Confirm that the Head Pastor has approved the exact wording shown before publishing." };
    }

    const context = await requestContext();
    const result = await transaction(async (tx) => {
      const keys = FIRST_PUBLICATION_PACKAGE.map((section) => section.key);
      const existing = await tx.query<{
        id: string;
        key: string;
        heading: string;
        body: string;
        kind: string;
        state: string;
        factRefs: string[];
        revision: number;
      }>(
        `SELECT id, key, heading, body, kind, state,
                fact_refs AS "factRefs", revision
           FROM pastor_biography_sections
          WHERE key = ANY($1::text[])
          FOR UPDATE`,
        [keys],
      );
      type ExistingSection = (typeof existing)[number];
      const byKey = new Map<string, ExistingSection>();
      for (const section of existing) byKey.set(section.key, section);
      const missing = keys.filter((key) => !byKey.has(key));
      if (missing.length > 0) {
        throw new Error(`Biography sections are missing from production: ${missing.join(", ")}. Nothing was published.`);
      }

      const alreadyPublished = existing.filter((section) => section.state === "published");
      if (alreadyPublished.length > 0) {
        const matches = FIRST_PUBLICATION_PACKAGE.every((entry) => {
          const section = byKey.get(entry.key);
          return section?.state === "published" &&
            section.heading === entry.heading &&
            section.body === entry.body &&
            section.kind === entry.kind &&
            JSON.stringify(section.factRefs ?? []) === JSON.stringify([...entry.factRefs]);
        });
        if (matches) return { alreadyPublished: true, publishedCount: 0 };
        throw new Error("Some biography sections have already been published or edited. Review the public version before using first publication again. Nothing was changed.");
      }

      const eligible = await tx.query<{ code: string }>(
        `SELECT code FROM pastor_biography_facts
          WHERE code = ANY($1::text[])
            AND state = 'verified'
            AND blocked = false
            AND publishable = true
          FOR SHARE`,
        [[...FIRST_PUBLICATION_FACT_CODES]],
      );
      const eligibleCodes = new Set(eligible.map((row) => row.code));
      const unresolved = [...FIRST_PUBLICATION_FACT_CODES].filter((code) => !eligibleCodes.has(code));
      if (unresolved.length > 0) {
        throw new Error(`These facts are not cleared for public use: ${unresolved.join(", ")}. Nothing was published.`);
      }

      const publishedAt = new Date().toISOString();
      for (const entry of FIRST_PUBLICATION_PACKAGE) {
        const section = byKey.get(entry.key)!;
        const nextRevision = section.revision + 1;
        await tx.query(
          `INSERT INTO pastor_biography_revisions
             (section_id, revision, heading, body, state, fact_refs, note, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (section_id, revision) DO NOTHING`,
          [
            section.id,
            nextRevision,
            section.heading,
            section.body,
            section.state,
            section.factRefs,
            "Snapshot before Head Pastor-approved first publication",
            actor.id,
          ],
        );
        await tx.query(
          `UPDATE pastor_biography_sections
              SET heading = $2, body = $3, kind = $4, sort_order = $5,
                  fact_refs = $6, state = 'published', revision = $7,
                  approved_by = $8, approved_at = $9, published_at = $9,
                  approval_note = $10, updated_by = $8, updated_at = now()
            WHERE id = $1`,
          [
            section.id,
            entry.heading,
            entry.body,
            entry.kind,
            entry.sortOrder,
            [...entry.factRefs],
            nextRevision,
            actor.id,
            publishedAt,
            "Head Pastor-approved wording confirmed at first publication by the Super Admin.",
          ],
        );
      }

      await tx.query(
        `INSERT INTO activity_log
           (actor_id, actor_email, action, entity_type, entity_id, summary, metadata, ip_hash, user_agent)
         VALUES ($1, $2, 'biography.package_published', 'pastor_biography_package',
                 NULL, $3, $4, $5, $6)`,
        [
          actor.id,
          actor.email,
          `Head Pastor biography first-published (${FIRST_PUBLICATION_PACKAGE.length} sections)`,
          {
            sectionKeys: keys,
            factCodes: [...FIRST_PUBLICATION_FACT_CODES],
            approvedBy: actor.id,
          },
          context.ipHash,
          context.userAgent,
        ],
      );

      return { alreadyPublished: false, publishedCount: FIRST_PUBLICATION_PACKAGE.length };
    });

    revalidateBiography();
    return {
      ok: true,
      message: result.alreadyPublished
        ? "The approved biography package is already published."
        : `Published ${result.publishedCount} biography sections. The previous wording is retained in revision history, and the approval is recorded in the audit log.`,
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * Save the wording. A change to approved or published text drops the section back to
 * `supplied`, because approval applies to an exact revision — never to a heading that
 * was edited afterwards.
 */
export async function saveBiographySection(
  _prev: PastorState | null,
  formData: FormData,
): Promise<PastorState> {
  try {
    const actor = await guard("biography.manage");
    const key = text(formData, "key");
    const heading = text(formData, "heading");
    const body = text(formData, "body");
    const kind = text(formData, "kind");
    const note = text(formData, "note") || null;
    const factRefs = formData
      .getAll("factRefs")
      .map((value) => String(value).trim())
      .filter(Boolean);

    const fieldErrors = validateSectionInput({ heading, body, kind });
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };
    if (!isBioKind(kind)) return { ok: false, message: "Unknown section kind." };

    if (!key) {
      const newKey = sectionKeyFrom(heading);
      if (!newKey) return { ok: false, fieldErrors: { heading: "The heading needs letters or numbers." } };
      const exists = await queryOne<{ id: string }>(
        `SELECT id FROM pastor_biography_sections WHERE key = $1`,
        [newKey],
      );
      if (exists) return { ok: false, message: "A section with that key already exists." };
      const max = await queryOne<{ next: number }>(
        `SELECT COALESCE(MAX(sort_order), 0) + 10 AS next FROM pastor_biography_sections`,
      );
      await q(
        `INSERT INTO pastor_biography_sections (key, kind, heading, body, sort_order, state, fact_refs, updated_by)
         VALUES ($1, $2, $3, $4, $5, 'supplied', $6, $7)`,
        [newKey, kind, heading, body, max?.next ?? 100, factRefs, actor.id],
      );
      await recordActivity(actor, {
        action: "biography.section_created",
        entityType: "pastor_biography_section",
        summary: `Biography section “${heading}” drafted`,
      });
      revalidateBiography();
      return { ok: true, message: "Section drafted. It is not public until it is verified, approved and published." };
    }

    const section = await getSectionByKey(key);
    if (!section) return { ok: false, message: "Section not found." };

    const changed = section.heading !== heading || section.body !== body || section.kind !== kind ||
      JSON.stringify(section.factRefs) !== JSON.stringify(factRefs);
    // A live edit can only cite facts that are verified, unblocked and explicitly
    // marked publishable. New or unapproved wording cannot inherit live status.
    if (changed && section.state === "published") {
      const eligible = await q<{ code: string }>(
        `SELECT code FROM pastor_biography_facts
          WHERE code = ANY($1::text[]) AND state = 'verified'
            AND blocked = false AND publishable = true`,
        [factRefs],
      );
      if (eligible.length !== new Set(factRefs).size) {
        return {
          ok: false,
          message: "A live biography edit can cite only verified, unblocked and publishable facts. Remove or resolve the ineligible facts before saving.",
        };
      }
    }

    // Snapshot what is being replaced, so an approved version can always be restored.
    const nextRevision = section.revision + 1;
    if (changed) {
      await q(
        `INSERT INTO pastor_biography_revisions (section_id, revision, heading, body, state, fact_refs, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (section_id, revision) DO NOTHING`,
        [section.id, nextRevision, section.heading, section.body, section.state, section.factRefs, note, actor.id],
      );
    }

    const state = changed ? stateAfterEdit(section.state) : section.state;
    await q(
      `UPDATE pastor_biography_sections
          SET heading = $2, body = $3, kind = $4, fact_refs = $5, state = $6, revision = $7,
              approved_by = CASE WHEN $6 IN ('supplied','verified') THEN NULL ELSE approved_by END,
              approved_at = CASE WHEN $6 IN ('supplied','verified') THEN NULL ELSE approved_at END,
              published_at = CASE WHEN $6 = 'published' AND $7 > revision THEN now() WHEN $6 = 'published' THEN published_at ELSE NULL END,
              updated_by = $8, updated_at = now()
        WHERE id = $1`,
      [section.id, heading, body, kind, factRefs, state, changed ? nextRevision : section.revision, actor.id],
    );

    await recordActivity(actor, {
      action: changed && section.state === "published"
        ? "biography.section_updated_live"
        : "biography.section_saved",
      entityType: "pastor_biography_section",
      entityId: section.id,
      summary: changed
        ? section.state === "published"
          ? `Live biography section “${heading}” updated immediately (revision ${nextRevision})`
          : `Biography section “${heading}” edited; state reset to ${state}`
        : `Biography section “${heading}” saved without change`,
    });
    revalidateBiography();
    return {
      ok: true,
      message: changed && section.state === "published"
        ? "Saved and published. The change is live now, and the previous wording remains in revision history."
        : changed && section.state !== "supplied"
          ? "Saved. Because this section was not yet published, the wording must be verified and approved before it goes live."
          : "Saved.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * Move a section forward: verify (editor) or approve/publish (Super Admin only).
 * Blocked facts stop publication, and the refusal names them.
 */
export async function advanceBiographySection(
  _prev: PastorState | null,
  formData: FormData,
): Promise<PastorState> {
  try {
    const id = text(formData, "id");
    const target = text(formData, "target");
    const note = text(formData, "note") || null;
    if (!isBioState(target)) return { ok: false, message: "Unknown target state." };

    // Verification is editorial; approval and publication are the Head Pastor's call.
    const actor = await guard(target === "verified" ? "biography.manage" : "biography.approve");

    const section = await queryOne<{
      id: string;
      key: string;
      heading: string;
      state: string;
      factRefs: string[];
    }>(
      `SELECT id, key, heading, state, fact_refs AS "factRefs" FROM pastor_biography_sections WHERE id = $1`,
      [id],
    );
    if (!section) return { ok: false, message: "Section not found." };

    const current = section.state as Exclude<typeof section.state, never>;
    if (target === "verified" && !canVerify(current as never)) {
      return { ok: false, message: "Only a freshly drafted section can be verified." };
    }
    if (target === "approved" && !canApprove(current as never)) {
      return { ok: false, message: "Verify the wording before approving it." };
    }
    if (target === "published") {
      if (!canPublishSection(current as never)) {
        return { ok: false, message: "Approve the wording before publishing it." };
      }
      const blocked = await q<{ code: string }>(
        `SELECT code FROM pastor_biography_facts WHERE blocked = true AND code = ANY($1::text[])`,
        [section.factRefs],
      );
      const reason = publishBlockedReason(section.factRefs, blocked.map((row) => row.code));
      if (reason) return { ok: false, message: reason };

      const eligible = await q<{ code: string }>(
        `SELECT code FROM pastor_biography_facts
          WHERE code = ANY($1::text[]) AND state = 'verified'
            AND blocked = false AND publishable = true`,
        [section.factRefs],
      );
      if (section.factRefs.length === 0 || eligible.length !== new Set(section.factRefs).size) {
        const cleared = new Set(eligible.map((row) => row.code));
        const unresolved = section.factRefs.filter((code) => !cleared.has(code));
        return {
          ok: false,
          message: `Resolve these fact references before publication: ${unresolved.join(", ") || "add at least one verified fact reference"}. Only verified, unblocked and publishable facts may appear.`,
        };
      }
    }

    await q(
      `UPDATE pastor_biography_sections
          SET state = $2,
              approved_by = CASE WHEN $2 IN ('approved','published') THEN $5 ELSE approved_by END,
              approved_at = CASE WHEN $2 IN ('approved','published') THEN COALESCE(approved_at, now()) ELSE approved_at END,
              published_at = CASE WHEN $2 = 'published' THEN now() ELSE NULL END,
              approval_note = COALESCE($3, approval_note),
              updated_by = $5, updated_at = now()
        WHERE id = $1`,
      [id, target, note, section.heading, actor.id],
    );

    await recordActivity(actor, {
      action: `biography.section_${target}`,
      entityType: "pastor_biography_section",
      entityId: id,
      summary: `“${section.heading}” moved to ${target}`,
    });
    revalidateBiography();
    return {
      ok: true,
      message:
        target === "published"
          ? "Published. The section is now live on /about/pastor."
          : target === "approved"
            ? "Approved. Publishing is a separate decision."
            : "Verified.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Unpublish keeps the approval: the wording was approved, it is simply not live. */
export async function unpublishBiographySection(
  _prev: PastorState | null,
  formData: FormData,
): Promise<PastorState> {
  try {
    const actor = await guard("biography.approve");
    const id = text(formData, "id");
    const section = await queryOne<{ heading: string }>(
      `SELECT heading FROM pastor_biography_sections WHERE id = $1`,
      [id],
    );
    if (!section) return { ok: false, message: "Section not found." };
    await q(
      `UPDATE pastor_biography_sections SET state = 'approved', published_at = NULL, updated_by = $2, updated_at = now()
        WHERE id = $1 AND state = 'published'`,
      [id, actor.id],
    );
    await recordActivity(actor, {
      action: "biography.section_unpublished",
      entityType: "pastor_biography_section",
      entityId: id,
      summary: `“${section.heading}” taken off the public page`,
    });
    revalidateBiography();
    return { ok: true, message: "Unpublished. The approval is kept." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Reorder by swapping with the neighbour — no free-text ordering to get wrong. */
export async function moveBiographySection(
  _prev: PastorState | null,
  formData: FormData,
): Promise<PastorState> {
  try {
    const actor = await guard("biography.manage");
    const id = text(formData, "id");
    const direction = text(formData, "direction");
    if (!["up", "down"].includes(direction)) return { ok: false, message: "Unknown direction." };

    const rows = await q<{ id: string; sortOrder: number; heading: string }>(
      `SELECT id, sort_order AS "sortOrder", heading FROM pastor_biography_sections ORDER BY sort_order ASC, heading ASC`,
    );
    const index = rows.findIndex((row) => row.id === id);
    if (index === -1) return { ok: false, message: "Section not found." };
    const swapWith = direction === "up" ? index - 1 : index + 1;
    if (swapWith < 0 || swapWith >= rows.length) {
      return { ok: false, message: direction === "up" ? "Already first." : "Already last." };
    }
    const a = rows[index];
    const b = rows[swapWith];
    await q(`UPDATE pastor_biography_sections SET sort_order = $2, updated_at = now() WHERE id = $1`, [a.id, b.sortOrder]);
    await q(`UPDATE pastor_biography_sections SET sort_order = $2, updated_at = now() WHERE id = $1`, [b.id, a.sortOrder]);
    await recordActivity(actor, {
      action: "biography.section_reordered",
      entityType: "pastor_biography_section",
      entityId: a.id,
      summary: `“${a.heading}” moved ${direction}`,
    });
    revalidateBiography();
    return { ok: true, message: "Order updated." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * Restore an earlier revision. If the section is already live, restore it as a
 * live edit after checking its facts. Otherwise it returns to supplied and must
 * complete the normal first-publication approval path.
 */
export async function restoreBiographyRevision(
  _prev: PastorState | null,
  formData: FormData,
): Promise<PastorState> {
  try {
    const actor = await guard("biography.manage");
    const revisionId = text(formData, "revisionId");
    const revision = await getRevision(revisionId);
    if (!revision) return { ok: false, message: "Revision not found." };

    const section = await queryOne<{
      id: string;
      heading: string;
      body: string;
      state: string;
      factRefs: string[];
      revision: number;
    }>(
      `SELECT id, heading, body, state, fact_refs AS "factRefs", revision
         FROM pastor_biography_sections WHERE id = $1`,
      [revision.sectionId],
    );
    if (!section) return { ok: false, message: "Section not found." };

    if (section.state === "published" && revision.state !== "published") {
      return {
        ok: false,
        message: "That revision was never published. Choose a previously published revision to restore live, or save this wording through the first-publication approval process.",
      };
    }

    const restoredState = stateAfterEdit(section.state as BioState);
    if (restoredState === "published") {
      const eligible = await q<{ code: string }>(
        `SELECT code FROM pastor_biography_facts
          WHERE code = ANY($1::text[]) AND state = 'verified'
            AND blocked = false AND publishable = true`,
        [revision.factRefs],
      );
      if (revision.factRefs.length === 0 || eligible.length !== new Set(revision.factRefs).size) {
        return {
          ok: false,
          message: "This revision cites facts that are no longer cleared for publication, so it cannot replace the live wording.",
        };
      }
    }

    // Keep the current text in the history before overwriting it.
    await q(
      `INSERT INTO pastor_biography_revisions (section_id, revision, heading, body, state, fact_refs, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (section_id, revision) DO NOTHING`,
      [
        section.id,
        section.revision + 1,
        section.heading,
        section.body,
        section.state,
        section.factRefs,
        `Replaced by restore of revision ${revision.revision}`,
        actor.id,
      ],
    );

    await q(
      `UPDATE pastor_biography_sections
          SET heading = $2, body = $3, fact_refs = $4, state = $7, revision = $5,
              approved_by = CASE WHEN $7 = 'published' THEN approved_by ELSE NULL END,
              approved_at = CASE WHEN $7 = 'published' THEN approved_at ELSE NULL END,
              published_at = CASE WHEN $7 = 'published' THEN now() ELSE NULL END,
              updated_by = $6, updated_at = now()
        WHERE id = $1`,
      [section.id, revision.heading, revision.body, revision.factRefs, section.revision + 1, actor.id, restoredState],
    );
    await recordActivity(actor, {
      action: restoredState === "published"
        ? "biography.revision_restored_live"
        : "biography.revision_restored",
      entityType: "pastor_biography_section",
      entityId: section.id,
      summary: restoredState === "published"
        ? `Revision ${revision.revision} restored to the live biography`
        : `Revision ${revision.revision} restored as supplied; first-publication approval remains required`,
    });
    revalidateBiography();
    return {
      ok: true,
      message: restoredState === "published"
        ? `Revision ${revision.revision} restored and published immediately.`
        : `Revision ${revision.revision} restored. It needs verifying and approval before first publication.`,
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * The facts register: mark a fact verified, or lift/apply a publication block.
 * `publishable` records the Head Pastor's decision about a personal detail (whether
 * his date of birth or school grades may appear at all).
 */
export async function updateBiographyFact(
  _prev: PastorState | null,
  formData: FormData,
): Promise<PastorState> {
  try {
    const actor = await guard("biography.manage");
    const code = text(formData, "code");
    const action = text(formData, "field");
    const publicNote = text(formData, "publicNote") || null;

    const fact = await queryOne<{ code: string; label: string; blocked: boolean; publishable: boolean; state: string }>(
      `SELECT code, label, blocked, publishable, state FROM pastor_biography_facts WHERE code = $1`,
      [code],
    );
    if (!fact) return { ok: false, message: "Fact not found." };

    if (action === "verify") {
      await q(
        `UPDATE pastor_biography_facts SET state = 'verified', updated_at = now() WHERE code = $1`,
        [code],
      );
    } else if (action === "unblock") {
      await q(`UPDATE pastor_biography_facts SET blocked = false, updated_at = now() WHERE code = $1`, [code]);
    } else if (action === "block") {
      await q(`UPDATE pastor_biography_facts SET blocked = true, updated_at = now() WHERE code = $1`, [code]);
    } else if (action === "publishable") {
      await q(
        `UPDATE pastor_biography_facts SET publishable = NOT publishable, updated_at = now() WHERE code = $1`,
        [code],
      );
    } else if (action === "note") {
      await q(`UPDATE pastor_biography_facts SET public_note = $2, updated_at = now() WHERE code = $1`, [code, publicNote]);
    } else {
      return { ok: false, message: "Unknown fact action." };
    }

    await recordActivity(actor, {
      action: `biography.fact_${action}`,
      entityType: "pastor_biography_fact",
      entityId: code,
      summary: `Fact ${code} updated (${action})`,
    });
    revalidateBiography();
    return { ok: true, message: "Fact updated." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
