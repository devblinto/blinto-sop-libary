import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import * as schema from "./schema";

/** The database, or a transaction on it. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const store = globalThis as unknown as { sopDb?: Db };

export function getDb(): Db {
  if (!store.sopDb) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    // Neon's address says "require". Checking the server's certificate too is what we want, so say so.
    const connectionString = process.env.DATABASE_URL.replace(/sslmode=(require|prefer|verify-ca)\b/, "sslmode=verify-full");
    const pool = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
    pool.on("error", (e) => console.error("Database connection dropped", e.message));
    store.sopDb = drizzle(pool, { schema }) as unknown as Db;
  }
  return store.sopDb;
}
