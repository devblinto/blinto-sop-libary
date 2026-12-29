import { and, desc, eq, getTableColumns, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DocMeta, Directory, Invite, Note, Rev } from "@/lib/types";
import type { CheckContext, TitleRow } from "@/lib/checks";
import { isEditable } from "@/lib/labels";
import type { Org } from "@/lib/org";
import { titleOf } from "@/lib/text";
import { normStyles } from "@/lib/styles";
import type { Db } from "./db";
import { departments, documents, invites, notifications, people, revisions, settings } from "./db/schema";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export async function loadDirectory(db: Db): Promise<Directory> {
  // One after the other: this also runs inside a transaction, which is a single connection.
  const ps = await db.select({ id: people.id, name: people.name, deptId: people.deptId, alsoIn: people.alsoIn, tint: people.tint, picture: people.picture, active: people.active, admin: people.admin, ceo: people.ceo, owner: people.owner }).from(people).orderBy(people.createdAt);
  const ds = await db.select({ id: departments.id, name: departments.name, slug: departments.slug, leadId: departments.leadId }).from(departments).orderBy(departments.name);
  return { people: ps, depts: ds };
}
export async function loadStyles(db: Db) {
  const [s] = await db.select({ styles: settings.readingStyles }).from(settings);
  return normStyles(s?.styles);
}

const { html: _html, importReport: _report, askedPrint: _print, notices: _notices, ...cols } = getTableColumns(revisions);
const revCols = { ...cols, docAuthor: documents.authorId };
type RevRow = Omit<typeof revisions.$inferSelect, "html" | "importReport" | "askedPrint" | "notices"> & { docAuthor: string | null };

export function toRev({ docAuthor, ...r }: RevRow): Rev {
  return { ...r, ownerId: docAuthor ?? r.authorId, createdAt: iso(r.createdAt)!, updatedAt: iso(r.updatedAt)!, submittedAt: iso(r.submittedAt), publishedAt: iso(r.publishedAt) };
}
const selectRevs = (db: Db) => db.select(revCols).from(revisions).leftJoin(documents, eq(documents.slug, revisions.slug)).$dynamic();

export async function getRev(db: Db, id: string) {
  const [r] = await selectRevs(db).where(eq(revisions.id, id));
  return r ? toRev(r) : null;
}
export async function getHtml(db: Db, id: string) {
  const [r] = await db.select({ html: revisions.html }).from(revisions).where(eq(revisions.id, id));
  return r?.html ?? "";
}
/** Every published version, newest first. */
export async function versionsOf(db: Db, slug: string) {
  const rows = await selectRevs(db).where(and(eq(revisions.slug, slug), inArray(revisions.state, ["published", "superseded"])));
  return rows.map(toRev).sort((a, b) => b.version!.localeCompare(a.version!, undefined, { numeric: true }));
}
export async function openRev(db: Db, slug: string) {
  const [r] = await selectRevs(db).where(and(eq(revisions.slug, slug), inArray(revisions.state, ["draft", "changes", "pending-lm", "pending-final"]), eq(revisions.untouched, false)));
  return r ? toRev(r) : null;
}
export async function myRevs(db: Db, pid: string) {
  const rows = await selectRevs(db).where(and(eq(revisions.authorId, pid), eq(revisions.untouched, false))).orderBy(desc(revisions.updatedAt));
  return rows.map(toRev);
}
/** SOPs waiting for this person's decision, oldest first. */
export async function queueFor(db: Db, org: Org, pid: string) {
  if (!org.isApprover(pid)) return [];
  const rows = await selectRevs(db).where(inArray(revisions.state, ["pending-lm", "pending-final"])).orderBy(revisions.submittedAt);
  return rows.map(toRev).filter((r) => org.canAct(pid, r));
}

const live = alias(revisions, "live"), open = alias(revisions, "open");
/** forId: whose open updates to include. Nobody is told about other people's here. */
export async function listDocs(db: Db, forId?: string): Promise<DocMeta[]> {
  const rows = await db.select({
    slug: documents.slug, ownerId: documents.authorId, revId: live.id, title: live.title, type: live.type, deptId: live.deptId, support: live.support, tags: live.tags,
    version: live.version, excerpt: live.excerpt, summary: live.summary, publishedAt: live.publishedAt,
    updated: sql<boolean>`exists (select 1 from revisions older where older.document_slug = ${documents.slug} and older.state = 'superseded')`,
    openId: open.id, openState: open.state, openAuthor: open.authorId,
  }).from(documents)
    .innerJoin(live, and(eq(live.slug, documents.slug), eq(live.state, "published")))
    .leftJoin(open, and(eq(open.slug, documents.slug), inArray(open.state, ["draft", "changes", "pending-lm", "pending-final"]), eq(open.untouched, false)))
    .orderBy(live.title);
  return rows.map(({ openId, openState, openAuthor, publishedAt, version, deptId, ...r }) => ({
    ...r, deptId: deptId!, version: version!, publishedAt: iso(publishedAt)!, open: openId && openAuthor === forId ? { id: openId, state: openState!, authorId: openAuthor! } : null,
  }));
}

/** Titles that are taken. Those in review are private, so only the server's own check asks for them. */
export async function takenTitles(db: Db, inReview = false): Promise<TitleRow[]> {
  return db.select({ id: revisions.id, slug: revisions.slug, title: revisions.title, state: revisions.state }).from(revisions)
    .where(inArray(revisions.state, inReview ? ["published", "pending-lm", "pending-final"] : ["published"]));
}
/** Everything the checks need to know about a draft besides the draft itself. */
export async function checkContext(db: Db, org: Org, r: Rev, inReview = false): Promise<CheckContext> {
  const titles = await takenTitles(db, inReview);
  const [base] = r.baseId ? await db.select({ html: revisions.html, title: revisions.title }).from(revisions).where(eq(revisions.id, r.baseId)) : [];
  const [asked] = await db.select({ print: revisions.askedPrint }).from(revisions).where(eq(revisions.id, r.id));
  return { titles, base: base ?? null, asked: r.state === "changes" && asked?.print ? { print: asked.print, by: org.name(r.decision?.by) } : null };
}

export async function notesFor(db: Db, pid: string): Promise<Note[]> {
  const rows = await db.select().from(notifications).where(and(eq(notifications.personId, pid), eq(notifications.cleared, false))).orderBy(desc(notifications.createdAt)).limit(300);
  return rows.map((n) => ({ id: n.id, kind: n.kind, icon: n.icon, title: n.title, text: n.body, link: n.link, action: n.done ? "" : n.action, at: iso(n.createdAt)!, read: n.read, done: n.done }));
}
/** Counts for the sidebar: unread notices, and SOPs sent back to this person. */
export async function navCounts(db: Db, pid: string) {
  const [[n], [c]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.personId, pid), eq(notifications.cleared, false), eq(notifications.read, false))),
    db.select({ n: sql<number>`count(*)::int` }).from(revisions).where(and(eq(revisions.authorId, pid), eq(revisions.state, "changes"))),
  ]);
  return { unread: n.n, changes: c.n };
}

export async function listInvites(db: Db): Promise<Invite[]> {
  const rows = await db.select().from(invites).orderBy(desc(invites.createdAt));
  return rows.map((i) => ({ id: i.id, email: i.email, deptId: i.deptId, alsoIn: i.alsoIn, at: iso(i.createdAt)! }));
}
export async function emailsOf(db: Db) {
  return Object.fromEntries((await db.select({ id: people.id, email: people.email }).from(people).where(eq(people.active, true))).map((p) => [p.id, p.email]));
}
export type AuthorRow = { id: string; title: string; ownerId: string; deptId: string | null; state: Rev["state"]; href: string };
/** For Settings > SOP authors: live SOPs, new SOPs in review, and the owner's own drafts. Other people's drafts stay private,
    and so does what's in an SOP the owner can't open. */
export async function authorRows(db: Db, org: Org, ownerId: string): Promise<AuthorRow[]> {
  const rows = await selectRevs(db).where(and(eq(revisions.untouched, false), or(
    eq(revisions.state, "published"),
    and(sql`${revisions.slug} is null`, inArray(revisions.state, ["pending-lm", "pending-final"])),
    and(sql`${revisions.slug} is null`, inArray(revisions.state, ["draft", "changes"]), or(eq(revisions.authorId, ownerId), eq(revisions.addedBy, ownerId))),
  )));
  return rows.map(toRev).sort((a, b) => a.title.localeCompare(b.title)).map((r) => ({
    id: r.id, title: titleOf(r), ownerId: r.ownerId, deptId: r.deptId, state: r.state,
    href: r.state === "published" ? `/sop/${r.slug}` : isEditable(r.state) && r.authorId === ownerId ? `/edit/${r.id}` : org.canView(ownerId, r) ? `/review/${r.id}` : "",
  }));
}
/** How much each department holds, for Settings > Departments. */
export async function deptUse(db: Db) {
  const rows = await db.select({ dept: revisions.deptId, home: revisions.homeDeptId, state: revisions.state, n: sql<number>`count(*)::int` }).from(revisions)
    .where(eq(revisions.untouched, false)).groupBy(revisions.deptId, revisions.homeDeptId, revisions.state);
  const use: Record<string, { docs: number; drafts: number; waiting: number; inReview: number; any: boolean }> = {};
  const of = (id: string) => (use[id] ??= { docs: 0, drafts: 0, waiting: 0, inReview: 0, any: false });
  for (const r of rows) {
    if (r.dept) {
      const u = of(r.dept);
      u.any = true;
      if (r.state === "published") u.docs += r.n;
      if (["draft", "changes", "pending-lm", "pending-final"].includes(r.state)) u.drafts += r.n;
    }
    if (r.home) {
      const u = of(r.home);
      u.any = true;
      if (r.state === "pending-lm") u.waiting += r.n;
      if (r.state === "pending-lm" || r.state === "pending-final") u.inReview += r.n;
    }
  }
  return use;
}
export type DeptUse = Awaited<ReturnType<typeof deptUse>>;
/** What importing a file or paste changed, if the draft started that way. */
export async function getImport(db: Db, id: string) {
  const [r] = await db.select({ report: revisions.importReport }).from(revisions).where(eq(revisions.id, id));
  return r?.report ?? null;
}
