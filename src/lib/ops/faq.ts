/**
 * Public FAQ.
 *
 * Answers are written and reviewed by an administrator — never generated, never
 * inferred from a question a visitor typed. The public page only shows rows that
 * have been published, so a draft cannot leak an unfinished answer.
 */
import { q } from "@/lib/db";
import { previewContentMode } from "@/lib/preview-mode";
import { FAQ_CATEGORIES } from "./catalogue";

export { FAQ_CATEGORIES };

export type FaqStatus = "draft" | "published";

export type Faq = {
  id: string;
  question: string;
  answer: string;
  category: string;
  sortOrder: number;
  status: FaqStatus;
  publishedAt: string | null;
  updatedAt: string;
};

export function categoryLabel(value: string): string {
  return FAQ_CATEGORIES.find((entry) => entry.value === value)?.label ?? "General";
}

export function validateFaqInput(input: { question: string; answer: string; category: string }) {
  const errors: Record<string, string> = {};
  if (input.question.trim().length < 8) errors.question = "Write the question as a visitor would ask it.";
  if (input.question.trim().length > 200) errors.question = "Keep the question under 200 characters.";
  if (input.answer.trim().length < 20) errors.answer = "An answer needs at least a sentence or two.";
  if (input.answer.trim().length > 2000) errors.answer = "Keep the answer under 2000 characters.";
  if (!FAQ_CATEGORIES.some((entry) => entry.value === input.category)) {
    errors.category = "Choose a category.";
  }
  return errors;
}

export function groupByCategory(rows: Faq[]): { category: string; label: string; items: Faq[] }[] {
  const groups = new Map<string, Faq[]>();
  for (const row of rows) {
    const list = groups.get(row.category) ?? [];
    list.push(row);
    groups.set(row.category, list);
  }
  return [...groups.entries()]
    .map(([category, items]) => ({ category, label: categoryLabel(category), items }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

const SELECT = `SELECT id, question, answer, category, sort_order AS "sortOrder", status,
       published_at AS "publishedAt", updated_at AS "updatedAt"
  FROM faqs`;

export async function listPublishedFaqs(): Promise<Faq[]> {
  // A preview deployment has no database; the public page renders its empty state
  // instead of a 500. See `src/lib/preview-mode.ts`.
  if (previewContentMode()) return [];
  return q<Faq>(`${SELECT} WHERE status = 'published' ORDER BY sort_order ASC, question ASC`);
}

export async function listAllFaqs(): Promise<Faq[]> {
  return q<Faq>(`${SELECT} ORDER BY status ASC, sort_order ASC, question ASC`);
}
