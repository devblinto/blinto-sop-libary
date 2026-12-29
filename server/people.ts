// The owner's settings: who can sign in, what they can do, and the departments. (Product owner, 29 Dec 2026.)
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { ACCESS, isEditable } from "@/lib/labels";
import { checkStyles, normStyles } from "@/lib/styles";
import { cleanEmail, listAnd, nameFromEmail, plural, slugify, squash, validEmail } from "@/lib/text";
import type { Access, ReadingStyles, Rev } from "@/lib/types";
import { departments, documents, invites, people, revisions, sessions, settings } from "./db/schema";
import { toRev } from "./queries";
import { Refused, newId, type Work } from "./work";

const needDept = (w: Work, id: string) => {
  const d = w.org.dept(id);
  if (!d) throw new Refused("Choose a department.");
  return d;
};
/** The other departments someone works in: real ones, each once, without their main one. */
const others = (w: Work, deptId: string, ids: string[] = []) => [...new Set(ids)].filter((id) => id !== deptId).map((id) => needDept(w, id).id);
const needPerson = (w: Work, id: string) => {
  const p = w.org.person(id);
  if (!p?.active) throw new Refused("That person isn't on the list any more.", "missing");
  return p;
};

/* ---------- Invites ---------- */
export async function invite(w: Work, email: string, deptId: string, also?: string[]) {
  w.needOwner();
  const to = cleanEmail(email), at = { deptId: needDept(w, deptId).id, alsoIn: others(w, deptId, also) };
  if (!to) throw new Refused("Enter an email address.");
  if (!validEmail(to)) throw new Refused("Enter a full email address, like name@company.com.");
  const taken = (await w.tx.select({ id: people.id }).from(people).where(and(eq(people.email, to), eq(people.active, true)))).length
    + (await w.tx.select({ id: invites.id }).from(invites).where(eq(invites.email, to))).length;
  if (taken) throw new Refused("This email is already on the list.");
  await w.tx.insert(invites).values({ id: newId(), email: to, ...at, invitedBy: w.me.id, createdAt: w.now });
  await w.log("Invited a person", to, `Employee, ${w.org.placeLabel(at)}`);
  return to;
}
async function inviteById(w: Work, id: string) {
  w.needOwner();
  const [i] = await w.tx.select().from(invites).where(eq(invites.id, id));
  if (!i) throw new Refused("That invite isn't there any more. The person may have joined.", "missing");
  return i;
}
export async function changeInvite(w: Work, id: string, deptId: string, also?: string[]) {
  const i = await inviteById(w, id), at = { deptId: needDept(w, deptId).id, alsoIn: others(w, deptId, also) };
  await w.tx.update(invites).set(at).where(eq(invites.id, id));
  await w.log("Changed an invite", i.email, `Employee, ${w.org.placeLabel(at)}`);
}
export async function cancelInvite(w: Work, id: string) {
  const i = await inviteById(w, id);
  await w.tx.delete(invites).where(eq(invites.id, id));
  await w.log("Removed an invite", i.email);
}

/** A Google sign-in: someone who has joined, or an invited person joining now. Anyone else gets null. */
export async function personForSignIn(w: Work, googleEmail: string, googleName: string, picture: string | null = null) {
  const email = cleanEmail(googleEmail);
  const [known] = await w.tx.select().from(people).where(eq(people.email, email));
  if (known?.active) {
    if (!known.joinedAt || known.picture !== picture) await w.tx.update(people).set({ joinedAt: known.joinedAt ?? w.now, picture }).where(eq(people.id, known.id));
    return known.id;
  }
  const [i] = await w.tx.select().from(invites).where(eq(invites.email, email));
  if (!i) return null;
  const name = squash(googleName).slice(0, 80) || nameFromEmail(email), id = known?.id ?? newId();
  // Someone who left and is invited again gets their old account back, with their SOPs.
  if (known) await w.tx.update(people).set({ active: true, admin: false, name, picture, deptId: i.deptId, alsoIn: i.alsoIn, joinedAt: w.now }).where(eq(people.id, id));
  else await w.tx.insert(people).values({ id, email, name, picture, deptId: i.deptId, alsoIn: i.alsoIn, tint: w.org.people.length % 6, joinedAt: w.now, createdAt: w.now });
  await w.tx.delete(invites).where(eq(invites.id, i.id));
  await w.reload();
  await w.log("Joined", name, `Employee, ${w.org.placeLabel(i)}`);
  await w.notify(w.org.owner?.id, { icon: "team", title: `${name} joined`, text: `Employee, ${w.org.placeLabel(i)}.`, link: "/settings/people" });
  return id;
}

/* ---------- Moving SOPs that are waiting ---------- */
const waitingFor = (w: Work, homeDeptId: string) => waiting(w, and(eq(revisions.state, "pending-lm"), eq(revisions.homeDeptId, homeDeptId)));
async function waiting(w: Work, which: SQL | undefined): Promise<Rev[]> {
  const rows = await w.tx.select().from(revisions).leftJoin(documents, eq(documents.slug, revisions.slug)).where(which);
  return rows.map((x) => toRev({ ...x.revisions, docAuthor: x.documents?.authorId ?? null }));
}
/** Sends a waiting SOP to whoever approves it now, by the same rules as when it's first sent. */
async function reroute(w: Work, r: Rev, was: string) {
  const to = w.org.routeFor(r.authorId, r.addedBy);
  if (to.kind === "direct" || (to.approverId === r.approverId && to.homeDeptId === r.homeDeptId && to.reason === r.reason)) return;
  await w.setRev(r.id, { approverId: to.approverId, reason: to.reason, homeDeptId: to.homeDeptId, state: to.kind === "lm" ? "pending-lm" : "pending-final" });
  if (to.approverId === r.approverId) return;
  await w.tx.update(revisions).set({ notices: {} }).where(eq(revisions.id, r.id)); // reminders start again for the new approver
  await w.notify(to.approverId, { kind: "action", icon: "tasks", title: "Moved to you for approval", text: `${r.title} was waiting for ${was}.`, link: `/review/${r.id}`, action: "Review", rev: r.id, needs: "review" });
}
async function setLead(w: Work, deptId: string, pid: string | null) {
  const d = needDept(w, deptId), before = d.leadId;
  if (before === pid) return;
  await w.tx.update(departments).set({ leadId: pid }).where(eq(departments.id, deptId));
  await w.reload();
  for (const r of await waitingFor(w, deptId)) await reroute(w, r, before ? w.org.name(before) : "a line manager");
  await w.log("Changed line manager", d.name, `${before ? w.org.name(before) : "None"} -> ${pid ? w.org.name(pid) : "None"}`);
}
/** A department has one line manager, so a new one takes over, and both are told. */
async function giveLead(w: Work, deptId: string, pid: string) {
  const d = needDept(w, deptId), prev = d.leadId;
  if (prev === pid) return;
  await setLead(w, deptId, pid);
  await w.notify(pid, { icon: "department", title: `You're line manager of ${d.name}`, text: `You approve SOPs written by ${w.org.teamLabel([d.id], pid)}.`, link: "/approvals" });
  await w.notify(prev, { icon: "team", title: `${w.org.name(pid)} is now line manager of ${d.name}`, text: `They approve SOPs written by ${w.org.teamLabel([d.id], pid)} from now on.`, link: "/" });
}

/* ---------- Roles ---------- */
/** alsoIn: the other departments they work in. leads: the ones they manage as a line manager, their main one unless it says otherwise. */
export async function setAccess(w: Work, pid: string, deptId: string, access: Access, more: { alsoIn?: string[]; leads?: string[] } = {}) {
  w.needOwner();
  const p = needPerson(w, pid), d = needDept(w, deptId), alsoIn = others(w, deptId, more.alsoIn), lead = access.startsWith("lead");
  const leads = lead ? [...new Set(more.leads ?? [d.id])] : [];
  if (!(access in ACCESS) || (access === "ceo") !== (p.ceo && access !== "owner")) throw new Refused("Choose a role.");
  if (p.owner) throw new Refused("To change the owner, make someone else the owner.");
  if (p.ceo && deptId !== p.deptId) throw new Refused("The CEO stays in their department.");
  if (p.ceo && alsoIn.length) throw new Refused("The CEO can already update SOPs in every department.");
  if (lead && !leads.length) throw new Refused("Choose at least one department they manage.");
  if (leads.some((id) => id !== d.id && !alsoIn.includes(id))) throw new Refused("A line manager has to work in the department they manage.");
  const describe = () => `${w.org.accessLabel(w.org.person(pid)!)}${w.org.managesOnly(pid) && ` of ${w.org.managesOnly(pid)}`}, ${w.org.placeLabel(w.org.person(pid)!)}`;
  const was = describe(), gained = leads.filter((id) => w.org.dept(id)?.leadId !== pid);
  // With one department, hearing which one they manage now says it all. With several, other things can change in the same save.
  const alsoChanged = (alsoIn.length || p.alsoIn.length) && (deptId !== p.deptId || access.endsWith("admin") !== p.admin || alsoIn.length !== p.alsoIn.length || alsoIn.some((id) => !p.alsoIn.includes(id)) || w.org.leadOf(pid).some((l) => !leads.includes(l.id)));

  await w.tx.update(people).set({ deptId, alsoIn, admin: access.endsWith("admin") }).where(eq(people.id, pid));
  await w.reload();
  if (!p.ceo) for (const led of w.org.leadOf(pid)) if (!leads.includes(led.id)) await setLead(w, led.id, null);
  if (access === "owner") await giveOwner(w, pid);
  for (const id of gained) await giveLead(w, id, pid);
  await w.reload();
  if (access !== "owner" && (!gained.length || alsoChanged)) await w.notify(pid, { icon: "team", title: "Your department or role changed", text: `${describe()}.`, link: "/" });
  // Their own SOPs that are waiting follow their new department and role.
  for (const r of await waiting(w, and(eq(revisions.authorId, pid), inArray(revisions.state, ["pending-lm", "pending-final"])))) await reroute(w, r, w.org.name(r.approverId));
  await w.log("Changed department or role", p.name, `${was} -> ${describe()}`);
}
/** There is one owner. The one before stays the CEO, or becomes an Admin. */
async function giveOwner(w: Work, pid: string) {
  const prev = w.me;
  await w.tx.update(people).set({ owner: false, admin: prev.ceo ? prev.admin : true }).where(eq(people.id, prev.id));
  await w.tx.update(people).set({ owner: true, admin: false }).where(eq(people.id, pid));
  await w.reload();
  await w.notify(pid, { icon: "team", title: "You're the owner of the SOP Library", text: "You invite people and set their department and role.", link: "/settings/people" });
  await w.notify(prev.id, { icon: "team", title: `${w.org.name(pid)} is now the owner`, text: prev.ceo ? "You still approve SOPs as the CEO." : "You're now an Admin.", link: "/settings/people" });
}
/** Ends someone's access at once. Their name stays on what they wrote. */
export async function removePerson(w: Work, pid: string) {
  w.needOwner();
  const p = needPerson(w, pid);
  if (p.owner) throw new Refused("The owner can't be removed. Make someone else the owner first.");
  if (p.ceo) throw new Refused("The CEO can't be removed.");
  for (const led of w.org.leadOf(pid)) await setLead(w, led.id, null);
  await w.tx.update(people).set({ active: false, admin: false, alsoIn: [] }).where(eq(people.id, pid));
  await w.tx.delete(sessions).where(eq(sessions.personId, pid));
  // An update they started would stop anyone else from updating that SOP.
  const open = await w.tx.select({ id: revisions.id, state: revisions.state }).from(revisions).where(and(eq(revisions.authorId, pid), sql`${revisions.slug} is not null`, inArray(revisions.state, ["draft", "changes"])));
  for (const r of open) if (isEditable(r.state)) await w.setRev(r.id, { state: "discarded" });
  await w.reload();
  await w.log("Removed a person", p.name, w.org.deptName(p.deptId));
}

/* ---------- Departments ---------- */
function deptName(w: Work, name: string, except?: string) {
  const n = squash(String(name ?? "")).slice(0, 40), slug = slugify(n);
  if (!n) throw new Refused("Enter a department name.");
  if (!slug) throw new Refused("Use letters or numbers in the name.");
  if (["all-departments", "all"].includes(slug) || w.org.depts.some((d) => d.slug === slug && d.id !== except)) throw new Refused("This department already exists.");
  return { name: n, slug };
}
export async function addDept(w: Work, name: string) {
  w.needOwner();
  const d = deptName(w, name);
  await w.tx.insert(departments).values({ id: newId(), ...d, createdAt: w.now });
  await w.log("Added a department", d.name);
  return d.name;
}
export async function renameDept(w: Work, id: string, name: string) {
  w.needOwner();
  const old = needDept(w, id), d = deptName(w, name, id);
  if (d.name === old.name) return d.name;
  await w.tx.update(departments).set(d).where(eq(departments.id, id));
  await w.log("Renamed a department", d.name, `${old.name} -> ${d.name}`);
  return d.name;
}
/** Everything in a removed department moves to another: people, invites, documents, and SOPs waiting for its line manager. */
export async function removeDept(w: Work, id: string, toId: string | null) {
  w.needOwner();
  const d = needDept(w, id), to = toId ? w.org.dept(toId) : null;
  if (id === w.org.ceo?.deptId) throw new Refused("The CEO's department can't be removed.");
  if (toId === id) throw new Refused("Choose another department.");
  const count = async (q: Promise<unknown[]>) => (await q).length;
  const used = w.org.people.some((p) => p.deptId === id || p.alsoIn.includes(id)) || (await count(w.tx.select({ id: invites.id }).from(invites).where(sql`${invites.deptId} = ${id} or ${id} = any(${invites.alsoIn})`).limit(1)))
    || (await count(w.tx.select({ id: revisions.id }).from(revisions).where(sql`${revisions.deptId} = ${id} or ${revisions.homeDeptId} = ${id}`).limit(1)));
  if (used && !to) throw new Refused("Choose a department.");

  const moved = w.org.people.filter((p) => p.active && p.deptId === id), alsoHere = w.org.people.filter((p) => p.active && p.alsoIn.includes(id)), inReview = await waitingFor(w, id);
  if (to) {
    await w.tx.update(people).set({ deptId: to.id }).where(eq(people.deptId, id));
    await w.tx.update(invites).set({ deptId: to.id }).where(eq(invites.deptId, id));
    // "Also works in" follows, without naming a department twice or the person's main one.
    for (const t of [people, invites]) await w.tx.update(t).set({ alsoIn: sql`array(select distinct s from unnest(array_replace(${t.alsoIn}, ${id}, ${to.id})) s where s <> coalesce(${t.deptId}, ''))` }).where(sql`${id} = any(${t.alsoIn}) or ${to.id} = any(${t.alsoIn})`);
    await w.tx.update(revisions).set({ homeDeptId: to.id }).where(eq(revisions.homeDeptId, id));
    await w.reload();
    for (const r of inReview) await reroute(w, r, w.org.name(r.approverId));
    await w.tx.update(revisions).set({ deptId: to.id }).where(eq(revisions.deptId, id));
  }
  // "Also applies to" follows, without naming a department twice or the SOP's own.
  const support = to ? sql`array(select distinct s from unnest(array_replace(${revisions.support}, ${id}, ${to.id})) s where s <> coalesce(${revisions.deptId}, ''))` : sql`array_remove(${revisions.support}, ${id})`;
  await w.tx.update(revisions).set({ support }).where(sql`${id} = any(${revisions.support})`);
  await w.tx.update(departments).set({ leadId: null }).where(eq(departments.id, id));
  await w.tx.delete(departments).where(eq(departments.id, id));
  await w.reload();
  if (to) {
    for (const p of moved) await w.notify(p.id, { icon: "team", title: `You're now in ${to.name}`, text: `${d.name} was removed${p.id === d.leadId ? ", so you're no longer its line manager" : ""}.`, link: "/" });
    for (const p of alsoHere) await w.notify(p.id, { icon: "team", title: w.org.inDept(p.id, to.id) && (p.deptId === to.id || p.alsoIn.includes(to.id)) ? `${d.name} was removed` : `You now also work in ${to.name}`, text: `${d.name}'s SOPs are in ${to.name} now${p.id === d.leadId ? `, and you're no longer ${d.name}'s line manager` : ""}.`, link: "/" });
    const joined = moved.filter((p) => p.id !== to.leadId).length;
    if (joined) await w.notify(to.leadId, { icon: "team", title: `${plural(joined, "person", "people")} joined ${to.name}`, text: `They moved from ${d.name}, which was removed. You approve their SOPs.`, link: "/approvals" });
  }
  await w.log("Removed a department", d.name, to ? `Moved to ${to.name}` : "");
}

/* ---------- Reading styles ---------- */
export async function saveStyles(w: Work, next: ReadingStyles) {
  if (!w.org.canSettings(w.me.id)) throw new Refused("Only the owner, the CEO and Admins can change settings.", "denied");
  const s = normStyles(next), errs = Object.values(checkStyles(s));
  if (errs.length) throw new Refused(errs[0]);
  const [row] = await w.tx.select({ styles: settings.readingStyles }).from(settings);
  await w.tx.update(settings).set({ readingStyles: s });
  await w.log("Changed reading styles", "Reading styles", `${JSON.stringify(normStyles(row?.styles))} -> ${JSON.stringify(s)}`);
  if (!w.org.isCEO(w.me.id)) await w.notify(w.org.ceo?.id, { icon: "settings", title: "Reading styles changed", text: `${w.me.name} changed the reading styles for every SOP.`, link: "/settings/styles" });
}
