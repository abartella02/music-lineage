import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type Sql = ReturnType<typeof postgres>;
type Db = PostgresJsDatabase<typeof schema>;

/**
 * Lazily created so import order never matters: `DATABASE_URL` only has to be
 * present by the time the first query runs. The instance is cached on
 * `globalThis` so Next's dev-mode hot reload does not leak connections.
 */
const globalForDb = globalThis as unknown as {
  __lineageDb?: { sql: Sql; db: Db };
};

export function getDb(): Db {
  if (globalForDb.__lineageDb) return globalForDb.__lineageDb.db;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env.local, or run `docker compose up -d`.",
    );
  }

  const sql = postgres(connectionString, { max: 5, onnotice: () => {} });
  const db = drizzle(sql, { schema });
  globalForDb.__lineageDb = { sql, db };
  return db;
}

/** Close the pool. Only scripts need this; the app keeps one connection open. */
export async function closeDb(): Promise<void> {
  const entry = globalForDb.__lineageDb;
  if (!entry) return;
  globalForDb.__lineageDb = undefined;
  await entry.sql.end({ timeout: 5 });
}
