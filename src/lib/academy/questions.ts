/** Question-set rules shared by attempt display and server-side marking. */

export function parseQuestionOrder(value: unknown): string[] {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
}

/**
 * Return the questions belonging to an attempt, in its stored order.
 *
 * An empty order belongs to a legacy attempt and uses every currently approved
 * question. Otherwise every stored id must still be present and approved; new
 * questions added later do not join the attempt, and a removed/reverted question
 * returns null so the server can withhold a score instead of changing the test.
 */
export function questionsForAttempt<T extends { id: string }>(
  rows: readonly T[],
  storedOrder: unknown,
): T[] | null {
  const order = parseQuestionOrder(storedOrder);
  if (order.length === 0) return [...rows];
  if (new Set(order).size !== order.length) return null;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const questions: T[] = [];
  for (const id of order) {
    const question = byId.get(id);
    if (!question) return null;
    questions.push(question);
  }
  return questions;
}
