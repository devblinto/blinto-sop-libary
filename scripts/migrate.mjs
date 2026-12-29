// Runs the SQL files in drizzle/ that this database hasn't had yet, each in its own transaction.
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";
import { need } from "./env.mjs";

const db = new pg.Client({ connectionString: need("DATABASE_URL") });
await db.connect();
try {
  await db.query("create table if not exists schema_migrations (name text primary key, run_at timestamptz not null default now())");
  const done = new Set((await db.query("select name from schema_migrations")).rows.map((r) => r.name));
  const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((x) => !done.has(x))) {
    await db.query("begin");
    try {
      await db.query(readFileSync(`drizzle/${f}`, "utf8"));
      await db.query("insert into schema_migrations (name) values ($1)", [f]);
      await db.query("commit");
      console.log(`Applied ${f}`);
    } catch (e) { await db.query("rollback"); throw e; }
  }
  console.log("Database is up to date.");
} finally { await db.end(); }
