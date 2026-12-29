/**
 * The application's driver, expressed as the narrow interface the message store
 * expects. Keeping this adapter separate means `store.ts` can be tested against
 * PGlite without importing the Next.js database layer at all.
 */
import { q } from "@/lib/db";
import type { MessageStore } from "./store";

export const appStore: MessageStore = {
  query<T = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
    return q<T>(sql, params as never);
  },
};
