import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { Db } from "@/server/db";
import * as schema from "@/server/db/schema";
import { change, type Work } from "@/server/work";
import { createDraft, saveDraft, submit } from "@/server/workflow";
import { getRev, notesFor } from "@/server/queries";

export const MONDAY = new Date("2026-11-02T04:00:00Z"); // 10:00 on a Monday in Dhaka
export const later = (days: number, from = MONDAY) => new Date(from.getTime() + days * 864e5);
export const BODY = "<h2>Purpose</h2><p>Give every pull request the same review before it is merged.</p><h2>Steps</h2><ul><li>Read it.</li><li>Test it.</li></ul>";

let shared: Promise<PGlite> | null = null;
async function start() {
  const pg = new PGlite();
  for (const f of readdirSync("drizzle").filter((x) => x.endsWith(".sql")).sort()) await pg.exec(readFileSync(`drizzle/${f}`, "utf8"));
  return pg;
}
/** An empty library in memory, with a CEO who owns it and four people in two departments. */
export async function library() {
  const pg = await (shared ??= start());
  await pg.exec("truncate audit_log, problem_reports, notifications, revisions, documents, invites, sessions, people, departments cascade; update settings set reading_styles = null, timers_day = null");
  const db = drizzle(pg, { schema }) as unknown as Db;
  await db.insert(schema.departments).values([["ceo", "CEO's Office"], ["dev", "Development"], ["des", "Design"]].map(([id, name]) => ({ id, name, slug: id })));
  await db.insert(schema.people).values([
    { id: "siam", name: "Siam CEO", deptId: "ceo", ceo: true, owner: true },
    { id: "lead", name: "Dev Lead", deptId: "dev" },
    { id: "ann", name: "Ann Dev", deptId: "dev" },
    { id: "bob", name: "Bob Dev", deptId: "dev" },
    { id: "zoe", name: "Zoe Design", deptId: "des" },
  ].map((p) => ({ ...p, email: `${p.id}@x.test`, joinedAt: MONDAY })));
  await pg.exec("update departments set lead_id = 'siam' where id = 'ceo'; update departments set lead_id = 'lead' where id = 'dev'");

  const as = <T>(who: string | null, fn: (w: Work) => Promise<T>, now = MONDAY) => change(db, who, fn, now);
  const rev = async (id: string) => (await getRev(db, id))!;
  const notes = async (who: string) => (await notesFor(db, who)).map((n) => n.title);
  /** Writes an SOP and sends it. */
  const send = async (who: string, title: string, now = MONDAY, html = BODY) => {
    const id = await as(who, (w) => createDraft(w, { source: "blank", title, html }), now);
    return as(who, (w) => submit(w, id), now);
  };
  const save = async (who: string, id: string, patch: Parameters<typeof saveDraft>[3]) => saveDraft(db, who, id, patch, (await rev(id)).rv);
  return { pg, db, as, rev, notes, send, save };
}
export type Lib = Awaited<ReturnType<typeof library>>;
