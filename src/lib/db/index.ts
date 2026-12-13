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
import {
  dbDriver,
  databaseUrl,
  databaseTlsConfig,
  deploymentEvidence,
  isLoopbackSiteUrl,
  pgliteDataDir,
  tlsPolicyRefusal,
} from "@/lib/env";
import { previewContentMode } from "@/lib/preview-mode";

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

type Driver = Queryable & {
  close(): Promise<void>;
  label: string;
  /**
   * Postgres only: run `fn` inside a real transaction on one reserved client.
   * PGlite omits this — a single connection serialises everything anyway, so
   * BEGIN/COMMIT around the queue is already atomic.
   */
  withTransaction?<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
};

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
    /*
     * Binary columns. A `Buffer` is an object, so the jsonb rule below would have
     * turned a file into `{"type":"Buffer","data":[…]}`, which PostgreSQL rejects
     * for `bytea`. Passing the bytes through untouched is what both drivers expect.
     */
    if (value instanceof Uint8Array) return value;
    // Plain objects are stored in jsonb columns; the query casts explicitly.
    if (value !== null && typeof value === "object") return JSON.stringify(value);
    return value;
  });
}

async function createPgDriver(url: string): Promise<Driver> {
  const { default: pg } = await import("pg");
  // A requested opt-out that was refused is worth stating plainly in the logs,
  // so nobody debugs a "certificate error" that is actually a hardened setting.
  const refusal = tlsPolicyRefusal();
  if (refusal) console.warn(`[db] ${refusal}`);
  /*
   * Built and validated BEFORE the pool exists, so an insecure configuration
   * throws here rather than at the first query. `databaseTlsConfig()` rejects
   * sslmode/ssl parameters outright — `pg` would otherwise let them override this
   * object (it merges the parsed connection string *over* the explicit config).
   */
  const ssl = databaseTlsConfig(url);
  /*
   * `ssl` is always a verification-on object. Plaintext is impossible: a URL
   * containing sslmode=disable throws above, in every environment. `pg` is never
   * handed `ssl: undefined`, which is the only thing it would read as "no TLS".
   */
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.PG_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    /*
     * Certificate verification stays on unless a developer explicitly opts out on
     * a local container, and an explicitly supplied CA (Supabase's private CA) is
     * added to the trust store for this pool only. Built by a shared helper so the
     * preflight check uses byte-identical TLS settings.
     */
    ssl,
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
    /**
     * A transaction MUST run on a single reserved client. Running BEGIN/COMMIT
     * through the pool could place them on different connections, so the
     * statements would not be atomic and a rollback could be a no-op.
     */
    async withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      const tx: Queryable = {
        async query(sql, params) {
          const result = await client.query(sql, normaliseParams(params));
          return result.rows as never;
        },
        async exec(sql) {
          await client.query(sql);
        },
      };
      try {
        await client.query("BEGIN");
        const result = await fn(tx);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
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

/**
 * Where this process is running, as far as the embedded database is concerned.
 *
 * PGlite is a single-writer embedded engine on local disk. On a serverless or
 * multi-instance host it loses writes and disappears with the container, so it
 * must never back the public site.
 *
 * `NODE_ENV` alone is the wrong test: `next start` sets `NODE_ENV=production`
 * even on a laptop, and the documented local production preview deliberately
 * runs against an isolated PGlite directory. The reliable distinction is whether
 * the process shows any sign of *actually being hosted* — see
 * `deploymentEvidence()` in `src/lib/env.ts`, which the TLS policy shares so the
 * two can never disagree.
 */
export type DatabaseLocation = "local" | "deployment";

export type DatabasePolicy = {
  location: DatabaseLocation;
  /** Whether the embedded PGlite engine may be used in this process. */
  pgliteAllowed: boolean;
  /** Human-readable justification, used verbatim in thrown errors and logs. */
  reason: string;
};

/**
 * Decide whether the embedded database may be used here.
 *
 * The ordering is the whole point, and it is deliberate:
 *
 *   1. Deployment evidence is checked **first** and is an **absolute veto**.
 *      `OECI_ALLOW_PGLITE=1` cannot override it. A flag intended for a laptop
 *      must never become a way to run the public site on an embedded database,
 *      so it is consulted only after the deployment question is settled.
 *   2. With no deployment evidence, a production-mode process (which is what
 *      `next start` looks like locally) still has to prove it is a *local*
 *      preview: an explicit `OECI_ALLOW_PGLITE=1` **and** a loopback
 *      `NEXT_PUBLIC_SITE_URL`. An unset or public URL is refused, so a server
 *      started with a stray flag cannot silently land on an embedded database.
 *   3. Everything else — `npm run dev`, tests — gets PGlite with no ceremony.
 */
export function databasePolicy(
  env: Readonly<Record<string, string | undefined>> = process.env,
): DatabasePolicy {
  const evidence = deploymentEvidence(env);
  if (evidence) {
    return {
      location: "deployment",
      pgliteAllowed: false,
      reason: `${evidence}, so embedded PGlite is refused`,
    };
  }
  if (env.NODE_ENV === "production") {
    /*
     * Production-mode default deny. PGlite needs TWO positive signals: an
     * explicit opt-in AND an explicitly local origin. Anything else — an unset
     * site URL, a public site URL, or a bare production process — is refused.
     *
     * Requiring the URL is what closes the old gap: a real server started with a
     * stray `OECI_ALLOW_PGLITE=1` and no site URL used to be indistinguishable
     * from a laptop, because both looked like "production with the flag". A
     * local preview always knows its own origin, so demanding it costs a genuine
     * preview nothing and makes an accidental server opt-in impossible.
     */
    const optedIn = env.OECI_ALLOW_PGLITE === "1";

    /*
     * Reaching this point already implies the site URL is either unset or a
     * loopback origin: anything else is caught by `deploymentEvidence()` above and
     * never gets here. So a loopback check is all that is needed to distinguish a
     * local preview from a bare server.
     */
    if (optedIn && isLoopbackSiteUrl(env.NEXT_PUBLIC_SITE_URL)) {
      return {
        location: "local",
        pgliteAllowed: true,
        reason:
          `local production-mode preview at ${env.NEXT_PUBLIC_SITE_URL?.trim()} ` +
          "with OECI_ALLOW_PGLITE=1",
      };
    }

    if (!optedIn) {
      return {
        location: "local",
        pgliteAllowed: false,
        reason:
          "NODE_ENV=production without OECI_ALLOW_PGLITE=1; set it only for a local preview " +
          "with a loopback NEXT_PUBLIC_SITE_URL",
      };
    }

    return {
      location: "local",
      pgliteAllowed: false,
      reason:
        "OECI_ALLOW_PGLITE=1 but NEXT_PUBLIC_SITE_URL is unset; a local preview must name " +
        "its own loopback origin",
    };
  }
  return { location: "local", pgliteAllowed: true, reason: "local development or test process" };
}

/** Convenience wrapper used by the driver factory. */
function pgliteAllowedHere(): boolean {
  return databasePolicy().pgliteAllowed;
}

export async function getDriver(): Promise<Driver> {
  if (!globalStore.driverPromise) {
    globalStore.driverPromise = (async () => {
      const url = databaseUrl();
      if (dbDriver() === "postgres" && url) {
        try {
          return await createPgDriver(url);
        } catch (error) {
          /*
           * A production deployment must NEVER quietly continue on an embedded
           * database. Doing so would 500 every page that touches the church's
           * real data, and — worse — would create an empty local database that
           * the site then presents as if it were the church's own. It would also
           * hide a misconfigured DATABASE_URL behind a site that appears to boot.
           *
           * So: fall back only outside production, where a developer who has not
           * started their local Postgres is helped rather than punished. In
           * production, fail loudly at the first query and say exactly why.
           */
          if (pgliteAllowedHere()) {
            console.warn("[db] Postgres connection failed, falling back to PGlite (local only)");
            return createPgliteDriver(pgliteDataDir());
          }
          const policy = databasePolicy();
          console.error(`[db] Postgres connection failed — PGlite refused: ${policy.reason}`);
          throw new Error(
            "Database unavailable: the configured PostgreSQL connection failed, and embedded " +
              `PGlite is not permitted here (${policy.reason}). Check DATABASE_URL and ` +
              "DB_DRIVER. Embedded PGlite is never used for a production deployment.",
          );
        }
      }

      /*
       * No DATABASE_URL. PGlite is the zero-config local default, but it must not
       * become the production database by omission — that would silently serve a
       * throwaway embedded database. See `pgliteAllowedHere()`.
       */
      const policy = databasePolicy();
      if (!policy.pgliteAllowed) {
        /*
         * A Preview deployment has no DATABASE_URL (it is scoped to Production)
         * and must not fall back to embedded PGlite. Public pages read from the
         * repository instead — see `src/lib/preview-mode.ts`. Anything that
         * reaches this point is a path that needs the database: authentication,
         * member data, administration, or a form that writes. Say so plainly
         * rather than describing it as a connection failure.
         */
        if (previewContentMode()) {
          throw new Error(
            "Preview deployments are read-only: no database is connected. Public pages render " +
              "approved repository content, but sign-in, member data, administration and any " +
              "form that saves data are unavailable on a preview. Deploy to Production for " +
              "those features.",
          );
        }
        throw new Error(
          "Database not configured: this deployment requires DATABASE_URL (managed PostgreSQL). " +
            `Embedded PGlite is not permitted here (${policy.reason}) and is restricted to local ` +
            "development and isolated tests.",
        );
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
  if (driver.withTransaction) return driver.withTransaction(fn);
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
