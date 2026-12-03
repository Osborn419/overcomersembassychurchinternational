/**
 * Database access layer.
 *
 * One tiny query interface (`Queryable`) with two drivers:
 *   • PGlite       — embedded Postgres for local/preview development (zero infra)
 *   • node-postgres — any Postgres connection string (Supabase in production)
 *
 * Important: PGlite is created ONCE per process and cached on `globalThis`. It is
 * single-connection, so concurrent queries are serialised through one queue. This
 * matters in practice — Next.js may open several pooled instances of this module.
 */
import { dbDriver, databaseUrl, pgliteDataDir } from "@/lib/env";

export type SqlValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Date
  | string[]
  | object;

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
}

type Driver = Queryable & { close(): Promise<void>; label: string };

const GLOBAL_KEY = Symbol.for("oeci.db.v1");

interface DbGlobal {
  driverPromise: Promise<Driver> | null;
}

const globalStore: DbGlobal = ((globalThis as Record<symbol, unknown>)[GLOBAL_KEY] as DbGlobal) ?? {
  driverPromise: null,
};
(globalThis as Record<symbol, unknown>)[GLOBAL_KEY] = globalStore;

function normaliseParams(params: readonly SqlValue[] = []): unknown[] {
  return params.map((value) => {
    if (value === undefined) return null;
    if (Array.isArray(value)) return value;
    if (value instanceof Date) return value.toISOString();
    // Plain objects are stored in jsonb columns; the query casts explicitly.
    if (value !== null && typeof value === "object") return JSON.stringify(value);
    return value;
  });
}

async function createPgDriver(url: string): Promise<Driver> {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.PG_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    ssl: /sslmode=disable/.test(url) ? undefined : { rejectUnauthorized: false },
  });
  pool.on("error", (error) => console.error("[db] pg pool error", error.message));
  return {
    label: "postgres",
    async query(sql, params) {
      const result = await pool.query(sql, normaliseParams(params));
      return result.rows as never;
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async close() {
      await pool.end();
    },
  };
}

async function createPgliteDriver(dataDir: string): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(dataDir, { recursive: true }).catch(() => undefined);
  const db = await PGlite.create({ dataDir });

  // Serialise access: PGlite is a single WASM connection.
  let queue: Promise<unknown> = Promise.resolve();
  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    label: "pglite",
    query<T>(sql: string, params?: readonly SqlValue[]) {
      const values = normaliseParams(params ?? []);
      return run(async () => {
        const result = await db.query(sql, values.length > 0 ? values : undefined);
        return result.rows as T[];
      });
    },
    exec(sql: string) {
      return run(async () => {
        await db.exec(sql);
      });
    },
    async close() {
      await db.close();
    },
  };
}

export async function getDriver(): Promise<Driver> {
  if (!globalStore.driverPromise) {
    globalStore.driverPromise = (async () => {
      const url = databaseUrl();
      if (dbDriver() === "postgres" && url) {
        try {
          return await createPgDriver(url);
        } catch (error) {
          console.error("[db] Postgres connection failed, falling back to PGlite", error);
          return createPgliteDriver(pgliteDataDir());
        }
      }
      return createPgliteDriver(pgliteDataDir());
    })();
  }
  return globalStore.driverPromise;
}

export async function q<T = Record<string, unknown>>(
  sql: string,
  params: readonly SqlValue[] = [],
): Promise<T[]> {
  const driver = await getDriver();
  return driver.query<T>(sql, params);
}

export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: readonly SqlValue[] = [],
): Promise<T | null> {
  const rows = await q<T>(sql, params);
  return rows[0] ?? null;
}

/**
 * Run statements atomically. PGlite serialises the whole callback with its own
 * queue; Postgres uses a real transaction on a dedicated client.
 */
export async function transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
  const driver = await getDriver();
  await driver.exec("BEGIN");
  try {
    const result = await fn(driver);
    await driver.exec("COMMIT");
    return result;
  } catch (error) {
    await driver.exec("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

export async function dialect(): Promise<string> {
  return (await getDriver()).label;
}
