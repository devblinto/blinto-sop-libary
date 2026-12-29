"use server";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@/components/app-context";
import { titleOf } from "@/lib/text";
import type { Access, ReadingStyles } from "@/lib/types";
import { endSession, signedInId } from "@/server/auth";
import { getDb } from "@/server/db";
import { notifications } from "@/server/db/schema";
import * as people from "@/server/people";
import * as flow from "@/server/workflow";
import { Refused, change, type Work } from "@/server/work";
import { queueFor } from "@/server/queries";

/* Every action checks who is signed in, then the rules in server/ decide what they may do. */
async function guard<T>(fn: (meId: string) => Promise<T>): Promise<Result<T>> {
  try {
    const id = await signedInId();
    if (!id) return { ok: false, error: "Log in again to continue.", code: "signed-out" };
    return { ok: true, data: await fn(id) };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, error: e.message, code: e.code };
    console.error("Action failed", e);
    return { ok: false, error: "Something went wrong, and nothing was saved. Try again.", code: "error" };
  }
}
const act = <T>(fn: (w: Work) => Promise<T>) => guard(async (id) => {
  const out = await change(getDb(), id, fn);
  revalidatePath("/", "layout");
  return out;
});
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export async function logOut() {
  await endSession();
  redirect("/login");
}

/* ---------- Writing ---------- */
export async function createDraft(o: flow.NewDraft) { return act((w) => flow.createDraft(w, { ...o, title: str(o?.title), html: str(o?.html), tags: strs(o?.tags) })); }
const proposal = (w: Work, p: flow.Proposal) => ({
  id: p.id,
  blocked: p.blocked ? { author: w.org.name(p.blocked.authorId), mine: p.blocked.authorId === w.me.id, state: p.blocked.state, createdAt: p.blocked.createdAt, submittedAt: p.blocked.submittedAt, canAct: w.org.canAct(w.me.id, p.blocked) } : null,
});
export async function proposeUpdate(slug: string) { return act(async (w) => proposal(w, await flow.proposeUpdate(w, str(slug)))); }
export async function copyToDraft(id: string) { return act(async (w) => proposal(w, await flow.copyToDraft(w, str(id)))); }
export async function saveDraft(id: string, patch: flow.Patch, rv: number) { return guard((me) => flow.saveDraft(getDb(), me, str(id), patch ?? {}, Number(rv))); }
export async function discardDraft(id: string) { return act((w) => flow.discard(w, str(id))); }
export async function deleteDiscarded(id: string) { return act((w) => flow.deleteDiscarded(w, str(id))); }
export async function withdraw(id: string) { return act((w) => flow.withdraw(w, str(id))); }
export async function submitDraft(id: string, note: string) {
  return act(async (w) => {
    const r = await flow.submit(w, str(id), str(note));
    return { state: r.state, version: r.version, title: r.title, to: r.approverId ? w.org.name(r.approverId) : "" };
  });
}

/* ---------- Deciding ---------- */
/** After a decision: what happened, and the next SOP that's waiting. */
async function next(w: Work, done: string) {
  const left = await queueFor(w.tx, w.org, w.me.id);
  return { done, next: left[0] ? { id: left[0].id, title: titleOf(left[0]), left: left.length } : null };
}
export async function approve(id: string, seen: string, note: string) {
  return act(async (w) => { const r = await flow.approve(w, str(id), str(note), str(seen)); return next(w, `Published. ${r.title} is now version ${r.version}.`); });
}
export async function requestChanges(id: string, seen: string, comment: string) {
  return act(async (w) => { const r = await flow.requestChanges(w, str(id), str(comment), str(seen)); return next(w, `Sent ${r.title} back to ${w.org.name(r.authorId)} with your note.`); });
}
export async function rejectSop(id: string, seen: string, why: string) {
  return act(async (w) => { const r = await flow.reject(w, str(id), str(why), str(seen)); return next(w, `Rejected ${r.title}. ${w.org.name(r.authorId)} has been told why.`); });
}
export async function reportProblem(slug: string, text: string) { return act((w) => flow.reportProblem(w, str(slug), str(text))); }

/* ---------- Inbox ---------- */
const myNotes = (me: string, ids: string[] | null) => and(eq(notifications.personId, me), ids ? inArray(notifications.id, ids) : undefined);
export async function setNotesRead(ids: string[] | null, read: boolean) {
  return guard(async (me) => {
    if (ids && !strs(ids).length) return;
    await getDb().update(notifications).set({ read: !!read }).where(myNotes(me, ids && strs(ids)));
    revalidatePath("/", "layout");
  });
}
export async function clearNotes(ids: string[], cleared: boolean) {
  return guard(async (me) => {
    if (!strs(ids).length) return;
    await getDb().update(notifications).set({ cleared: !!cleared }).where(myNotes(me, strs(ids)));
    revalidatePath("/", "layout");
  });
}

/* ---------- Settings ---------- */
export async function saveStyles(s: ReadingStyles) { return act((w) => people.saveStyles(w, s)); }
export async function invitePerson(email: string, deptId: string, alsoIn: string[]) { return act((w) => people.invite(w, str(email), str(deptId), strs(alsoIn))); }
export async function changeInvite(id: string, deptId: string, alsoIn: string[]) { return act((w) => people.changeInvite(w, str(id), str(deptId), strs(alsoIn))); }
export async function cancelInvite(id: string) { return act((w) => people.cancelInvite(w, str(id))); }
export async function setAccess(id: string, deptId: string, access: Access, alsoIn: string[], leads: string[]) { return act((w) => people.setAccess(w, str(id), str(deptId), access, { alsoIn: strs(alsoIn), leads: strs(leads) })); }
export async function removePerson(id: string) { return act((w) => people.removePerson(w, str(id))); }
export async function addDept(name: string) { return act((w) => people.addDept(w, str(name))); }
export async function renameDept(id: string, name: string) { return act((w) => people.renameDept(w, str(id), str(name))); }
export async function removeDept(id: string, toId: string | null) { return act((w) => people.removeDept(w, str(id), toId ? str(toId) : null)); }
export async function setAuthor(ids: string[], personId: string) { return act((w) => flow.setAuthor(w, strs(ids), str(personId))); }
