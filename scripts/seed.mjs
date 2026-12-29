// Sets up an empty library: the departments and the first account, who is the CEO and the owner.
// Safe to run again: it does nothing once someone is in the people table.
import { randomUUID } from "node:crypto";
import pg from "pg";
import { need } from "./env.mjs";

const DEPARTMENTS = ["People & Culture", "Operations & Finance", "Growth", "Development", "Design", "Project Management", "Product", "CEO's Office"];
const slug = (s) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const email = need("OWNER_EMAIL").trim().toLowerCase(), name = need("OWNER_NAME").trim();

const db = new pg.Client({ connectionString: need("DATABASE_URL") });
await db.connect();
try {
  await db.query("begin");
  if ((await db.query("select 1 from people limit 1")).rowCount) { console.log("People already exist. Nothing to do."); await db.query("rollback"); }
  else {
    const ids = {};
    for (const d of DEPARTMENTS) { ids[d] = randomUUID(); await db.query("insert into departments (id, name, slug) values ($1, $2, $3)", [ids[d], d, slug(d)]); }
    const id = randomUUID();
    await db.query("insert into people (id, email, name, department_id, is_ceo, is_owner) values ($1, $2, $3, $4, true, true)", [id, email, name, ids["CEO's Office"]]);
    await db.query("update departments set lead_id = $1 where id = $2", [id, ids["CEO's Office"]]);
    await db.query("commit");
    console.log(`Added ${DEPARTMENTS.length} departments and the owner.`);
  }
} catch (e) { await db.query("rollback"); throw e; } finally { await db.end(); }
