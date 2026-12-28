/**
 * Administrator-configured giving categories (migration 018).
 *
 * The catalogue constants in src/lib/ops/catalogue.ts remain the fallback for
 * environments where the table is absent/empty (and for client forms), but
 * online checkout validates against the database rows so an administrator can
 * add a purpose (e.g. a missions appeal) or deactivate one without a deploy.
 */
import { GIVING_CATEGORIES } from "@/lib/ops/catalogue";
import type { Queryable } from "@/lib/db";

export interface GivingCategoryRow {
  value: string;
  label: string;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
}

export function catalogueCategories(): GivingCategoryRow[] {
  return GIVING_CATEGORIES.map((entry, index) => ({
    value: entry.value,
    label: entry.label,
    description: null,
    isActive: true,
    sortOrder: (index + 1) * 10,
  }));
}

/** Active categories ordered for display. Falls back to the catalogue. */
export async function listActiveGivingCategories(
  query: Queryable,
): Promise<GivingCategoryRow[]> {
  try {
    const rows = await query.query<GivingCategoryRow>(
      `SELECT value, label, description,
              is_active AS "isActive", sort_order AS "sortOrder"
         FROM giving_categories
        WHERE is_active = true
        ORDER BY sort_order ASC, label ASC`,
    );
    return rows.length > 0 ? rows : catalogueCategories();
  } catch {
    return catalogueCategories();
  }
}

export async function listAllGivingCategories(
  query: Queryable,
): Promise<GivingCategoryRow[]> {
  try {
    const rows = await query.query<GivingCategoryRow>(
      `SELECT value, label, description,
              is_active AS "isActive", sort_order AS "sortOrder"
         FROM giving_categories
        ORDER BY sort_order ASC, label ASC`,
    );
    return rows.length > 0 ? rows : catalogueCategories();
  } catch {
    return catalogueCategories();
  }
}

/** A category may be used for a new online payment only if it is active. */
export async function isUsableGivingCategory(
  query: Queryable,
  value: string,
): Promise<boolean> {
  const active = await listActiveGivingCategories(query);
  return active.some((entry) => entry.value === value);
}

const VALUE_PATTERN = /^[a-z][a-z0-9_-]{1,39}$/;

export function validateCategoryInput(input: {
  value: string;
  label: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!VALUE_PATTERN.test(input.value)) {
    errors.value = "Use lowercase letters, digits, hyphens or underscores, starting with a letter (2–40 characters).";
  }
  if (input.label.trim().length < 2) errors.label = "Give the category a label.";
  if (input.label.trim().length > 80) errors.label = "Keep the label under 80 characters.";
  return errors;
}
