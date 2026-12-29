import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { dhakaToday } from "@/lib/dates";
import { makeOrg, type Org } from "@/lib/org";
import type { NoteKind, Rev } from "@/lib/types";
import type { Db } from "./db";
import { auditLog, notifications, revisions } from "./db/schema";
import { getRev, loadDirectory } from "./queries";

/** Something the person can put right. The message is shown to them. */
export class Refused extends Error {
  constructor(message: string, public code = "refused") { super(message); }
}
export const newId = () => randomUUID().replace(/-/g, "").slice(0, 16);

type NoteIn = { kind?: NoteKind; icon: string; title: string; text: string; link: string; action?: string; rev?: string; needs?: "review" | "edit" };
type RevChange = Partial<typeof revisions.$inferInsert>;

/** One change to the library: everything in it happens together or not at all, and one at a time. */
export class Work {
  org!: Org;
  private seq = 0;
  private touched = new Set<string>();
  constructor(readonly tx: Db, readonly meId: string | null, readonly now: Date) {}

  get today() { return dhakaToday(this.now.getTime()); }
  /** Call again after changing people or departments. */
  async reload() { this.org = makeOrg(await loadDirectory(this.tx), this.today); }
  get me() {
    const p = this.org.person(this.meId);
    if (!p?.active) throw new Refused("Log in again to continue.", "signed-out");
    return p;
  }
  needOwner() { if (!this.org.isOwner(this.me.id)) throw new Refused("Only the owner can do this.", "denied"); }

  /** Reads an SOP and holds it until this change is done, so an autosave can't slip in between. */
  async rev(id: string): Promise<Rev> {
    await this.tx.execute(sql`select 1 from revisions where id = ${id} for update`);
    const r = await getRev(this.tx, id);
    if (!r) throw new Refused("We can't find that SOP. It may have been discarded.", "missing");
    return r;
  }
  async setRev(id: string, change: RevChange) {
    this.touched.add(id);
    await this.tx.update(revisions).set({ ...change, updatedAt: this.now, rv: sql`${revisions.rv} + 1` }).where(eq(revisions.id, id));
  }

  /** Puts a notice in someone's Inbox. Nobody is asked to act on something they just did. */
  async notify(to: string | null | undefined, n: NoteIn) {
    const p = this.org.person(to), kind = n.kind ?? "info";
    if (!p?.active || (p.id === this.meId && kind === "action")) return;
    await this.tx.insert(notifications).values({
      id: newId(), personId: p.id, kind, icon: n.icon, title: n.title, body: n.text, link: n.link, action: n.action ?? "", revisionId: n.rev, needs: n.needs,
      createdAt: new Date(this.now.getTime() + this.seq++),
    });
  }
  async log(action: string, target: string, detail = "") {
    await this.tx.insert(auditLog).values({ personId: this.meId, action, target, detail, at: new Date(this.now.getTime() + this.seq++) });
  }

  /** A notice that asked for something is done once its SOP no longer needs that person. It stays in the Inbox as history. */
  async settle() {
    if (!this.touched.size) return;
    const open = await this.tx.select().from(notifications).where(and(inArray(notifications.revisionId, [...this.touched]), eq(notifications.kind, "action"), eq(notifications.done, false)));
    const done: string[] = [];
    for (const n of open) {
      const r = await getRev(this.tx, n.revisionId!);
      const needed = r && (n.needs === "review" ? this.org.canAct(n.personId, r) : r.state === "changes" && r.authorId === n.personId);
      if (!needed) done.push(n.id);
    }
    if (done.length) await this.tx.update(notifications).set({ done: true, read: true }).where(inArray(notifications.id, done));
  }
}

/** Runs one change in a transaction. A lock makes changes queue, so a decision and a role change can't cross. */
export async function change<T>(db: Db, meId: string | null, fn: (w: Work) => Promise<T>, now = new Date()): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(730100)`);
    const w = new Work(tx as unknown as Db, meId, now);
    await w.reload();
    const out = await fn(w);
    await w.settle();
    return out;
  });
}
