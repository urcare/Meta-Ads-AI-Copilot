/**
 * Database access. Uses PostgreSQL (node-postgres) when DATABASE_URL is set,
 * otherwise an embedded PGlite instance in ./.data/pglite for local development.
 * Both speak the same SQL, including pgvector.
 */
import path from "node:path";
import fs from "node:fs";
import { SCHEMA_SQL } from "./schema";
import { seedDefaults, syncEnvAdmin } from "./seed";

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Database extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  kind: "postgres" | "pglite";
}

async function createPostgres(url: string): Promise<Database> {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString: url,
    max: 10,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
  return {
    kind: "postgres",
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(sql, params as unknown[]);
      return res.rows as T[];
    },
    async transaction<T>(fn: (tx: Queryable) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn({
          async query<R>(sql: string, params: unknown[] = []) {
            const res = await client.query(sql, params as unknown[]);
            return res.rows as R[];
          },
        });
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

async function createPglite(): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  const dir = process.env.PGLITE_DIR?.trim() || path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir, { extensions: { vector } });
  // PGlite is single-connection; serialise access so transactions never interleave.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  };
  return {
    kind: "pglite",
    query<T>(sql: string, params: unknown[] = []) {
      return serial(async () => {
        if (params.length === 0 && sql.includes(";") && sql.trim().split(";").filter((s) => s.trim()).length > 1) {
          await db.exec(sql);
          return [] as T[];
        }
        const res = await db.query<T>(sql, params as unknown[]);
        return res.rows;
      });
    },
    transaction<T>(fn: (tx: Queryable) => Promise<T>) {
      return serial(() =>
        db.transaction(async (tx) =>
          fn({
            async query<R>(sql: string, params: unknown[] = []) {
              const res = await tx.query<R>(sql, params as unknown[]);
              return res.rows;
            },
          }),
        ),
      );
    },
  };
}

async function init(): Promise<Database> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url && process.env.VERCEL) {
    throw new Error("DATABASE_URL is not set. On Vercel the embedded database cannot be used: add a PostgreSQL database with pgvector (e.g. Neon or Supabase) and set DATABASE_URL.");
  }
  const db = url ? await createPostgres(url) : await createPglite();
  try {
    if (db.kind === "postgres") {
      await db.transaction(async (tx) => {
        await tx.query("SELECT pg_advisory_xact_lock(727001)");
        await tx.query(SCHEMA_SQL);
        await seedDefaults(tx);
        await syncEnvAdmin(tx);
      });
    } else {
      await db.query(SCHEMA_SQL);
      await db.transaction(async (tx) => {
        await seedDefaults(tx);
        await syncEnvAdmin(tx);
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/extension "vector"/i.test(msg)) {
      throw new Error(
        'The database does not have the pgvector extension. Use PostgreSQL with pgvector (see docker-compose.yml), Supabase, or leave DATABASE_URL empty to use the embedded development database.',
      );
    }
    throw err;
  }
  return db;
}

const globalForDb = globalThis as unknown as { __copilotDb?: Promise<Database>; __copilotSchema?: string };

export function getDb(): Promise<Database> {
  if (!globalForDb.__copilotDb) {
    globalForDb.__copilotSchema = SCHEMA_SQL;
    globalForDb.__copilotDb = init().catch((err) => {
      globalForDb.__copilotDb = undefined;
      throw err;
    });
  } else if (globalForDb.__copilotSchema !== SCHEMA_SQL) {
    // The connection survives hot reloads in development: apply a changed schema
    // (new tables or columns) without needing a server restart. It is idempotent.
    globalForDb.__copilotSchema = SCHEMA_SQL;
    globalForDb.__copilotDb = globalForDb.__copilotDb.then(async (db) => {
      await db.query(SCHEMA_SQL);
      return db;
    }).catch((err) => {
      globalForDb.__copilotDb = undefined;
      throw err;
    });
  }
  return globalForDb.__copilotDb;
}

export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await getDb();
  return db.query<T>(sql, params);
}

export async function queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

export async function transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
  const db = await getDb();
  return db.transaction(fn);
}

/** Format a JS number array as a pgvector literal. */
export function toVector(values: number[]): string {
  return `[${values.map((v) => (Number.isFinite(v) ? v.toFixed(6) : "0")).join(",")}]`;
}
