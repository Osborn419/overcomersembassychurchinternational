/**
 * Small helpers for the "the important thing already happened" case.
 *
 * A visitor's message is saved first. Everything after it — a timeline event, a
 * queue row, an activity-log entry — is *secondary*: worth doing, worth
 * recording when it fails, never worth telling the visitor their message was
 * not accepted when it was.
 */

/** Did the database refuse this write because a unique value already exists? */
export function isUniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /duplicate key|unique constraint|unique_violation|already exists/i.test(message);
}

/**
 * Run a secondary write, swallowing its failure.
 *
 * Returns `true` when it succeeded and `false` when it did not — the caller may
 * log the boolean, but must not turn it into a visitor-facing error. This is
 * deliberately not a silent `catch {}`: the result is a value the caller can
 * record.
 */
export async function bestEffort(task: () => Promise<unknown>): Promise<boolean> {
  try {
    await task();
    return true;
  } catch {
    return false;
  }
}
