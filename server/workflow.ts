// An SOP's life: draft, sent, decided, published, updated.
import "./dom";
import { and, eq, inArray, lt } from "drizzle-orm";
import { askedPrint, runChecks } from "@/lib/checks";
import { ESCALATE_DAYS, isEditable, isPending } from "@/lib/labels";
import { fmt } from "@/lib/dates";
import { bump, clampWords, plural, slugify, squash, titleOf } from "@/lib/text";
import type { DocType, Rev, Source, ThreadItem } from "@/lib/types";
import { stripMarkers } from "@/lib/html/clean";
import { excerptOf, storedHtml } from "./content";
import type { Db } from "./db";
import { departments, documents, notifications, problemReports, revisions, settings } from "./db/schema";
import { checkContext, getHtml, getRev, openRev, versionsOf } from "./queries";
import { Refused, change, newId, type Work } from "./work";

const MAX_HTML = 3_000_000;
const DECIDED = "This has already been decided.";
const reviewLink = (id: string) => `/review/${id}`;
const thread = (r: Rev, w: Work, kind: ThreadItem["kind"], text = ""): ThreadItem[] => [...r.thread, { at: w.now.toISOString(), by: w.me.id, kind, text }];
const quote = (s: string, n = 80) => `“${clampWords(s, n)}”`;

async function mine(w: Work, id: string) {
  const r = await w.rev(id);
  if (r.authorId !== w.me.id) throw new Refused("Only the author can do this.", "denied");
  return r;
}
async function liveOf(w: Work, slug: string) {
  const cur = (await versionsOf(w.tx, slug)).find((v) => v.state === "published");
  if (!cur) throw new Refused("We can't find that SOP. It may have been renamed or removed.", "missing");
  return cur;
}

/* ---------- Drafts ---------- */
export type NewDraft = { title?: string; type?: DocType; deptId?: string | null; tags?: string[]; source: Exclude<Source, "update">; html?: string; report?: Record<string, unknown> | null; fileName?: string };
const cleanTitle = (s: unknown) => squash(String(s ?? "")).slice(0, 120);
export const cleanTags = (t: unknown) => [...new Set((Array.isArray(t) ? t : []).map(slugify).filter(Boolean))];
function cleanBody(html: unknown) {
  const s = String(html ?? "");
  if (s.length > MAX_HTML) throw new Refused("This SOP is too long to save. Split it into several SOPs.", "long");
  return storedHtml(s, { markers: true });
}

export async function createDraft(w: Work, o: NewDraft) {
  const id = newId(), html = cleanBody(o.html), dept = w.org.dept(o.deptId) ?? w.org.dept(w.me.deptId);
  await w.tx.insert(revisions).values({
    id, title: cleanTitle(o.title), type: o.type === "policy" ? "policy" : "sop", deptId: dept?.id ?? null, tags: cleanTags(o.tags).slice(0, 8),
    source: ["paste", "upload"].includes(o.source) ? o.source : "blank", html, excerpt: excerptOf(html), importReport: o.report ?? null, fileName: String(o.fileName ?? "").slice(0, 200),
    authorId: w.me.id, createdAt: w.now, updatedAt: w.now,
  });
  await w.log("Created draft", cleanTitle(o.title) || "Untitled SOP");
  return id;
}

export type Proposal = { id: string; blocked?: undefined } | { id: string; blocked: Rev };
/** Opens a copy of the live SOP for changes. Only one update can be open at a time. */
export async function proposeUpdate(w: Work, slug: string): Promise<Proposal> {
  const cur = await liveOf(w, slug);
  if (!w.org.canUpdate(w.me.id, cur)) throw new Refused("Only people in the department that owns this document can update it.", "denied");
  // An update someone opened and left unchanged doesn't hold the SOP.
  const isIdle = and(eq(revisions.slug, slug), eq(revisions.untouched, true), eq(revisions.state, "draft"));
  const [idle] = await w.tx.select({ id: revisions.id, authorId: revisions.authorId }).from(revisions).where(isIdle);
  if (idle?.authorId === w.me.id) return { id: idle.id };
  if (idle) await w.tx.delete(revisions).where(isIdle);
  const open = await openRev(w.tx, slug);
  if (open) {
    // Someone who has left, or moved to another department, can't finish theirs.
    const stuck = !w.org.person(open.authorId)?.active || !w.org.canUpdate(open.authorId, cur);
    if (stuck && isEditable(open.state)) await w.setRev(open.id, { state: "discarded" });
    else return { id: open.id, blocked: open };
  }
  const id = newId(), html = await getHtml(w.tx, cur.id);
  await w.tx.insert(revisions).values({
    id, slug, baseId: cur.id, title: cur.title, type: cur.type, deptId: cur.deptId, support: cur.support, tags: cur.tags, html, excerpt: cur.excerpt,
    source: "update", authorId: w.me.id, untouched: true, createdAt: w.now, updatedAt: w.now,
  });
  return { id };
}

export type Patch = Partial<{ title: string; html: string; type: DocType; deptId: string; support: string[]; tags: string[]; summary: string }>;
export type Saved = { rv: number; conflict?: undefined } | { conflict: { at: string } };
/** Autosave. The version number catches a change made in another tab or window. */
export async function saveDraft(db: Db, meId: string, id: string, patch: Patch, rv: number, now = new Date()): Promise<Saved> {
  // Once the author has worked on it, it's theirs, whoever added it.
  const set: Partial<typeof revisions.$inferInsert> = { updatedAt: now, rv: rv + 1, untouched: false, addedBy: null };
  if (patch.title !== undefined) set.title = cleanTitle(patch.title);
  if (patch.html !== undefined) { set.html = cleanBody(patch.html); set.excerpt = excerptOf(set.html); }
  if (patch.type !== undefined) set.type = patch.type === "policy" ? "policy" : "sop";
  // A department can be removed while someone is writing. Then the checks ask for another one.
  if (patch.deptId !== undefined) set.deptId = (await db.select({ id: departments.id }).from(departments).where(eq(departments.id, String(patch.deptId))))[0]?.id ?? null;
  if (patch.support !== undefined) set.support = [...new Set(patch.support.map(String))].slice(0, 100);
  if (patch.tags !== undefined) {
    set.tags = cleanTags(patch.tags);
    if (set.tags.length > 8) throw new Refused("Use 8 tags or fewer.");
  }
  if (patch.summary !== undefined) set.summary = String(patch.summary).trim().slice(0, 280);
  const [ok] = await db.update(revisions).set(set)
    .where(and(eq(revisions.id, id), eq(revisions.authorId, meId), inArray(revisions.state, ["draft", "changes"]), eq(revisions.rv, rv))).returning({ rv: revisions.rv });
  if (ok) return { rv: ok.rv };
  const r = await getRev(db, id);
  if (!r) throw new Refused("This draft isn't there any more. It was discarded, or someone else started an update to the same SOP.", "missing");
  if (r.authorId !== meId) throw new Refused("You're no longer the author of this SOP, so you can't change it.", "denied");
  if (!isEditable(r.state)) throw new Refused("This SOP has been sent, so it can't be changed now.", "sent");
  // The same save, sent twice because the first answer got lost, isn't a conflict.
  const saved: Record<string, unknown> = { ...r, html: await getHtml(db, id) };
  if ((["title", "html", "type", "deptId", "support", "tags", "summary"] as const).every((k) => set[k] === undefined || JSON.stringify(set[k]) === JSON.stringify(saved[k]))) return { rv: r.rv };
  return { conflict: { at: r.updatedAt } };
}
/** An update that was opened and never changed is hidden and holds nothing up. It's cleared away after a week. */
export const sweepUntouched = (db: Db, now = new Date()) =>
  db.delete(revisions).where(and(eq(revisions.untouched, true), lt(revisions.updatedAt, new Date(now.getTime() - 7 * 864e5))));

export async function discard(w: Work, id: string) {
  const r = await mine(w, id);
  if (!isEditable(r.state)) throw new Refused("Only a draft can be discarded.");
  if (r.untouched) { await w.tx.delete(revisions).where(eq(revisions.id, id)); return; }
  await w.setRev(id, { state: "discarded" });
  await w.log("Discarded draft", titleOf(r));
}
/** Takes a discarded SOP off its author's list for good, with the notices that open it. */
export async function deleteDiscarded(w: Work, id: string) {
  const r = await mine(w, id);
  if (r.state !== "discarded") throw new Refused("Only a discarded SOP can be deleted.");
  await w.tx.delete(notifications).where(inArray(notifications.link, [reviewLink(id), `/edit/${id}`]));
  await w.tx.delete(revisions).where(and(eq(revisions.id, id), eq(revisions.state, "discarded")));
  await w.log("Deleted a discarded SOP", titleOf(r));
}
export async function copyToDraft(w: Work, id: string): Promise<Proposal> {
  const r = await mine(w, id), html = await getHtml(w.tx, id);
  if (!r.slug) return { id: await createDraft(w, { source: "blank", html, title: r.title, type: r.type, deptId: r.deptId, tags: r.tags }) };
  const p = await proposeUpdate(w, r.slug);
  if (!p.blocked) await w.setRev(p.id, { html, excerpt: r.excerpt, title: r.title, summary: r.summary, untouched: false });
  return p;
}

/* ---------- Sending ---------- */
export async function submit(w: Work, id: string, note = ""): Promise<Rev> {
  const r = await mine(w, id), resub = r.state === "changes", org = w.org;
  if (!isEditable(r.state)) throw new Refused("This SOP has already been sent.", "sent");
  const html = stripMarkersStored(await getHtml(w.tx, id));
  if (r.slug && !org.canUpdate(r.authorId, await liveOf(w, r.slug))) throw new Refused("You're not in the department that owns this SOP any more, so you can't update it. Ask someone there to make the change.", "denied");
  const errs = runChecks({ ...r, html }, await checkContext(w.tx, org, r, true)).filter((c) => c.kind === "error");
  if (errs.length) throw new Refused(errs[0].text, "checks");
  note = squash(note).slice(0, 2000);
  if (resub && !note) throw new Refused("Say what you changed, in a sentence.");
  if (r.support.some((s) => s !== "all" && !org.dept(s))) await w.setRev(id, { support: r.support.filter((s) => s === "all" || org.dept(s)) });

  let route = org.routeFor(r.authorId, r.addedBy);
  // After changes it goes back to whoever asked, unless they no longer approve for this department.
  if (resub && r.approverId && r.approverId !== r.authorId) {
    const asked = org.person(r.approverId), lm = r.reason === "line-manager" || r.reason === "ceo-is-lead";
    const still = lm ? route.kind === "lm" && org.dept(r.homeDeptId)?.leadId === r.approverId : org.isCEO(r.approverId);
    if (asked?.active && still && route.kind !== "direct") route = { kind: lm ? "lm" : "final", approverId: asked.id, reason: r.reason!, homeDeptId: r.homeDeptId };
  }
  const base = { html, excerpt: excerptOf(html), thread: thread(r, w, resub ? "resubmit" : "submit", note), approverId: route.approverId, reason: route.reason, homeDeptId: route.homeDeptId, decision: null, submittedAt: w.now, untouched: false };
  if (route.kind === "direct") {
    await w.setRev(id, base);
    return publish(w, await w.rev(id), { direct: true });
  }
  if (!route.approverId) throw new Refused("There's no one to approve this yet. Ask the owner to check the people list.");
  await w.setRev(id, { ...base, state: route.kind === "lm" ? "pending-lm" : "pending-final", notices: {} });
  const me = w.me, to = route.approverId, title = r.title;
  await w.notify(to, {
    kind: "action", icon: "tasks", action: "Review", link: reviewLink(id), rev: id, needs: "review",
    title: resub ? "Sent again after changes" : route.kind === "final" ? "Approval needed" : r.slug ? "Update waiting for your approval" : "New SOP waiting for your approval",
    text: resub ? `${me.name} made the changes you asked for in ${title}: ${quote(note, 90)}` : `${me.name} ${r.slug ? "updated" : "wrote"} ${title}.${note ? ` ${quote(note, 90)}` : ""}`,
  });
  const role = route.kind === "final" ? "CEO" : `Line manager, ${org.deptName(route.homeDeptId)}`;
  await w.notify(me.id, { icon: "send", title: route.kind === "final" ? "Sent to the CEO" : "Sent for approval", text: `${title} is with ${org.name(to)} (${role}).`, link: "/mine" });
  await w.log(resub ? "Resubmitted" : "Submitted for approval", title, `To ${org.name(to)} (${role})`);
  return w.rev(id);
}
const stripMarkersStored = (html: string) => storedHtml(stripMarkers(html));

export async function withdraw(w: Work, id: string) {
  const r = await mine(w, id);
  if (!isPending(r.state)) throw new Refused(DECIDED, "decided");
  await w.setRev(id, { state: "draft", thread: thread(r, w, "withdraw") });
  await w.notify(r.approverId, { icon: "info", title: "Withdrawn", text: `${w.me.name} took back ${r.title}. Nothing to review now.`, link: "/approvals" });
  await w.log("Withdrew", r.title);
}

/* ---------- Deciding ---------- */
/** seen: when the SOP on the approver's screen was sent. It may have been taken back, changed and sent again since. */
async function deciding(w: Work, id: string, seen?: string) {
  const r = await w.rev(id), as = w.org.actingAs(w.me.id, r);
  if (!as) throw new Refused(isPending(r.state) ? "You can't decide on this SOP." : DECIDED, "decided");
  if (seen !== undefined && seen !== r.submittedAt) throw new Refused("The author changed this since you opened it. Here's the new version: read it, then decide.", "changed");
  return { r, behalf: as === "behalf" ? r.approverId : null };
}
const onBehalf = (w: Work, behalf: string | null) => (behalf ? ` on behalf of ${w.org.name(behalf)}` : "");
async function tellBehalf(w: Work, r: Rev, behalf: string | null, title: string, verb: string) {
  if (behalf) await w.notify(behalf, { icon: "info", title, text: `${w.me.name} ${verb} ${r.title} for you after it waited ${plural(w.org.waitingDays(r), "working day")}.`, link: reviewLink(r.id) });
}

export async function approve(w: Work, id: string, note = "", seen?: string) {
  const { r, behalf } = await deciding(w, id, seen);
  note = squash(note).slice(0, 2000);
  await w.setRev(id, { decision: { by: w.me.id, at: w.now.toISOString(), action: "approve", comment: note, behalf }, thread: thread(r, w, "approve", note) });
  await w.log("Approved" + onBehalf(w, behalf), r.title, note);
  await tellBehalf(w, r, behalf, "Approved on your behalf", "approved");
  return publish(w, await w.rev(id), { note });
}
function reason(text: string, empty: string) {
  const s = String(text ?? "").trim().slice(0, 4000);
  if (!s) throw new Refused(empty);
  if (s.length < 10) throw new Refused("Add a little more detail, at least 10 characters, so the author knows what to do.");
  return s;
}
export async function requestChanges(w: Work, id: string, comment: string, seen?: string) {
  const { r, behalf } = await deciding(w, id, seen), text = reason(comment, "Say what the author should change.");
  if (!w.org.person(r.authorId)?.active) throw new Refused(`${w.org.name(r.authorId)} has left, so they can't make changes. Approve or reject it instead${r.slug ? "" : ", or ask the owner to change its author"}.`);
  await w.setRev(id, {
    state: "changes", decision: { by: w.me.id, at: w.now.toISOString(), action: "changes", comment: text, behalf }, thread: thread(r, w, "changes", text),
    askedPrint: askedPrint({ ...r, html: await getHtml(w.tx, id) }),
  });
  await w.notify(r.authorId, { kind: "action", icon: "edit", title: "Changes requested", text: `${w.me.name} asked for changes to ${r.title}: ${quote(text)}`, link: `/edit/${id}`, action: "Make changes", rev: id, needs: "edit" });
  await tellBehalf(w, r, behalf, "Decided on your behalf", "asked for changes to");
  await w.log("Requested changes" + onBehalf(w, behalf), r.title, text);
  return r;
}
export async function reject(w: Work, id: string, why: string, seen?: string) {
  const { r, behalf } = await deciding(w, id, seen), text = reason(why, "Give a reason. The author will see it.");
  await w.setRev(id, { state: "rejected", decision: { by: w.me.id, at: w.now.toISOString(), action: "reject", comment: text, behalf }, thread: thread(r, w, "reject", text) });
  await w.notify(r.authorId, { icon: "error", title: "Rejected", text: `${w.me.name} rejected ${r.title}: ${quote(text)}`, link: reviewLink(id) });
  await tellBehalf(w, r, behalf, "Decided on your behalf", "rejected");
  await w.log("Rejected" + onBehalf(w, behalf), r.title, text);
  return r;
}

async function publish(w: Work, r: Rev, o: { direct?: boolean; note?: string }) {
  let slug = r.slug, version = "1.0";
  if (slug) {
    const old = await liveOf(w, slug);
    version = bump(old.version!);
    await w.tx.update(revisions).set({ state: "superseded" }).where(eq(revisions.id, old.id));
  } else {
    // A file from the old library, such as payroll-processing.md, keeps its address, so links to it still work.
    const base = r.fileName.match(/^([a-z0-9]+(?:-[a-z0-9]+)+)\.md$/)?.[1].slice(0, 80) ?? (slugify(r.title) || "sop");
    slug = base;
    for (let n = 2; (await w.tx.select({ s: documents.slug }).from(documents).where(eq(documents.slug, slug))).length; n++) slug = `${base}-${n}`;
    await w.tx.insert(documents).values({ slug, authorId: r.authorId, createdAt: w.now });
  }
  await w.setRev(r.id, { state: "published", slug, version, publishedAt: w.now, ...(o.direct ? { thread: thread(r, w, "publish", "Published without a second approval.") } : {}) });
  if (o.direct) {
    await w.log("Published without a second approval", r.title, `Version ${version}`);
    const lead = w.org.dept(r.deptId)?.leadId;
    if (lead !== w.me.id) await w.notify(lead, { icon: "document", title: `${w.me.name} published an SOP your department owns`, text: `${r.title}, version ${version}. Published by the CEO without a second approval.`, link: `/sop/${slug}` });
  } else {
    await w.log("Published", r.title, `Version ${version}`);
    await w.notify(r.authorId, { icon: "done", title: "Your SOP is published", text: `${r.title} is live as version ${version}.${o.note ? ` ${w.me.name} wrote: ${quote(o.note, 120)}` : ""}`, link: `/sop/${slug}` });
  }
  return w.rev(r.id);
}

/* ---------- Authors and problems ---------- */
/* The owner adds SOPs for other people, then gives each one its author. A published SOP stays published, a draft moves to the
   new author, and an SOP that's waiting goes to the new author's own approver. */
export async function setAuthor(w: Work, ids: string[], pid: string) {
  w.needOwner();
  const p = w.org.person(pid);
  if (!p?.active) throw new Refused("Choose someone who has joined.");
  const picked: Rev[] = [];
  for (const id of [...new Set(ids)].slice(0, 500)) {
    const r = await w.rev(id);
    // Other people's drafts are private, and updates follow their SOP.
    if (!(r.state === "published" || (!r.slug && (isPending(r.state) || (isEditable(r.state) && [r.authorId, r.addedBy].includes(w.me.id)))))) throw new Refused("You can't change the author of that SOP.", "denied");
    if (!w.org.canBeAuthor(pid, r)) throw new Refused(`${p.name} is the CEO, so they can't be the author of an SOP that's waiting for approval.`);
    if (r.ownerId !== pid) picked.push(r);
  }
  for (const r of picked) {
    const was = r.ownerId;
    if (r.slug) {
      await w.tx.update(documents).set({ authorId: pid }).where(eq(documents.slug, r.slug));
      for (const v of await versionsOf(w.tx, r.slug)) if (v.authorId === was) await w.setRev(v.id, { authorId: pid, addedBy: v.addedBy ?? was });
    } else {
      const route = w.org.routeFor(pid, r.addedBy ?? was), moved = route.approverId !== r.approverId;
      const reroute = isPending(r.state) ? { ...(moved ? { notices: {} } : {}), approverId: route.approverId, reason: route.reason, homeDeptId: route.homeDeptId, state: route.kind === "lm" ? "pending-lm" as const : "pending-final" as const } : {};
      await w.setRev(r.id, { authorId: pid, addedBy: r.addedBy ?? was, ...reroute });
      if (isPending(r.state) && moved) await w.notify(route.approverId, { kind: "action", icon: "tasks", title: "New SOP waiting for your approval", text: `${p.name} wrote ${r.title}.`, link: reviewLink(r.id), action: "Review", rev: r.id, needs: "review" });
    }
    await w.log("Changed author", titleOf(r), `${w.org.name(was)} -> ${p.name}`);
  }
  if (picked.length && pid !== w.me.id) await w.notify(pid, {
    icon: "document", title: picked.length === 1 ? "You're the author of an SOP" : `You're the author of ${picked.length} SOPs`,
    text: `${w.me.name} added ${picked.length === 1 ? titleOf(picked[0]) : "them"} for you.`, link: "/mine",
  });
  return picked.length;
}

export async function reportProblem(w: Work, slug: string, text: string) {
  const r = await liveOf(w, slug), body = String(text ?? "").trim().slice(0, 2000);
  if (!body) throw new Refused("Say what's wrong or unclear, so it can be fixed.");
  const to = [r.ownerId, w.org.dept(r.deptId)?.leadId, w.org.ceo?.id].map((id) => w.org.person(id)).find((p) => p?.active);
  if (!to) throw new Refused("There's no one to send this to yet.");
  await w.tx.insert(problemReports).values({ id: newId(), slug, reportedBy: w.me.id, sentTo: to.id, body, createdAt: w.now });
  // The author can report their own SOP, so this is a plain notice for them rather than nothing.
  await w.notify(to.id, { kind: to.id === w.me.id ? "info" : "action", icon: "warning", title: "Problem reported", text: `${w.me.name} on ${r.title}: "${clampWords(body, 90)}"`, link: `/sop/${slug}`, action: "Open SOP" });
  await w.log("Reported a problem", r.title, body);
  return { name: to.name, isAuthor: to.id === r.ownerId };
}

/* ---------- Reminders ---------- */
/** A reminder after 2 working days, then the CEO can decide after 3. Worked out once a day, on the day's first visit. */
export async function runTimers(db: Db, now = new Date()) {
  return change(db, null, async (w) => {
    const [s] = await w.tx.select({ day: settings.timersDay }).from(settings);
    if (s?.day === w.today) return false;
    await w.tx.update(settings).set({ timersDay: w.today });
    await sweepUntouched(w.tx, now);
    const rows = await w.tx.select({ id: revisions.id, notices: revisions.notices }).from(revisions).where(inArray(revisions.state, ["pending-lm", "pending-final"]));
    for (const { id, notices } of rows) {
      const r = await w.rev(id), days = plural(w.org.waitingDays(r), "working day"), sent = { ...notices };
      if (w.org.needsReminder(r) && !sent.remind) {
        sent.remind = w.today;
        await w.notify(r.approverId, { kind: "action", icon: "clock", title: "Reminder: waiting for you", text: `${r.title} has waited ${days} for your decision.`, link: reviewLink(id), action: "Review", rev: id, needs: "review" });
      }
      if (w.org.isEscalated(r) && !sent.escalate && !w.org.isCEO(r.approverId!)) {
        sent.escalate = w.today;
        await w.notify(w.org.ceo?.id, { icon: "warning", title: `Waiting more than ${plural(ESCALATE_DAYS, "working day")}`, text: `${r.title} has waited for ${w.org.name(r.approverId)} since ${fmt(r.submittedAt)}. You can decide it on their behalf.`, link: reviewLink(id) });
        await w.notify(r.approverId, { icon: "warning", title: "Escalated to the CEO", text: `${r.title} has waited ${days}, so the CEO can now decide it for you.`, link: reviewLink(id) });
      }
      if (JSON.stringify(sent) !== JSON.stringify(notices)) await w.tx.update(revisions).set({ notices: sent }).where(eq(revisions.id, id));
    }
    return true;
  }, now);
}
