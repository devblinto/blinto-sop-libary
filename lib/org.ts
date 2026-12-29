import { ACCESS, ESCALATE_DAYS, REMIND_DAYS, isPending, reviewMonths, wasPublished } from "./labels";
import { addDays, addMonths, dayOf, workDays } from "./dates";
import { listAnd } from "./text";
import type { Access, Directory, DocType, Person, Rev, Route } from "./types";

/** The parts of a revision that decide who can see it and act on it. */
export type RouteState = Pick<Rev, "authorId" | "addedBy" | "state" | "approverId" | "submittedAt" | "homeDeptId" | "decision">;

/** Questions about people, departments and approval, answered from one directory. Used on the server and in the browser. */
export function makeOrg({ people, depts }: Directory, today: string) {
  const P = new Map(people.map((p) => [p.id, p]));
  const D = new Map(depts.map((d) => [d.id, d]));
  const ceo = people.find((p) => p.ceo) ?? null;
  const owner = people.find((p) => p.owner) ?? null;

  const person = (id: string | null | undefined) => (id ? (P.get(id) ?? null) : null);
  const name = (id: string | null | undefined) => person(id)?.name ?? "Someone";
  const dept = (id: string | null | undefined) => (id ? (D.get(id) ?? null) : null);
  const deptName = (id: string | null | undefined) => (id === "all" ? "All departments" : (dept(id)?.name ?? ""));
  const leadOf = (pid: string) => depts.filter((d) => d.leadId === pid);
  const isLead = (pid: string) => depts.some((d) => d.leadId === pid);
  /** Every department someone works in, their main one first. */
  const placesOf = (p: { deptId: string | null; alsoIn: string[] }) => [dept(p.deptId), ...depts.filter((d) => d.id !== p.deptId && p.alsoIn.includes(d.id))].filter((d) => d !== null);
  const deptsOf = (pid: string) => { const p = person(pid); return p ? placesOf(p) : []; };
  const inDept = (pid: string, deptId: string | null) => deptsOf(pid).some((d) => d.id === deptId);
  /** "Operations & Finance (also People & Culture)" */
  function placeLabel(p: { deptId: string | null; alsoIn: string[] }) {
    const also = placesOf(p).filter((d) => d.id !== p.deptId).map((d) => d.name);
    return (deptName(p.deptId) || "Not set") + (also.length ? ` (also ${listAnd(also)})` : "");
  }
  /** Whose SOPs the line manager of these departments approves. People who only also work there have another approver. */
  function teamLabel(ids: string[], lead?: string | null) {
    const names = ids.map(deptName), guests = people.some((p) => p.active && p.id !== lead && p.alsoIn.some((id) => ids.includes(id)));
    return guests ? `people whose main department is ${names.join(" or ")}` : `people in ${listAnd(names)}`;
  }
  /** The departments a line manager manages, when that isn't every department they work in. */
  function managesOnly(pid: string) {
    const led = leadOf(pid);
    return led.length && deptsOf(pid).some((d) => d.leadId !== pid) ? listAnd(led.map((d) => d.name)) : "";
  }
  const isCEO = (pid: string) => pid === ceo?.id;
  const isOwner = (pid: string) => pid === owner?.id;
  const isAdmin = (pid: string) => !!person(pid)?.admin;
  /** Who can open Settings. */
  const canSettings = (pid: string) => isAdmin(pid) || isCEO(pid) || isOwner(pid);
  const isApprover = (pid: string) => isLead(pid) || isCEO(pid);

  const accessOf = (p: Person): Access =>
    isOwner(p.id) ? "owner" : p.ceo ? "ceo" : isLead(p.id) ? (p.admin ? "lead-admin" : "lead") : p.admin ? "admin" : "employee";
  const accessLabel = (p: Person) => (p.ceo && isOwner(p.id) ? "CEO, Owner" : ACCESS[accessOf(p)]);

  /** "Line manager, Development", "Admin" or "CEO", next to a name. */
  function roleLabel(pid: string, ctxDeptId?: string | null) {
    const p = person(pid);
    if (!p) return "";
    const led = leadOf(pid).filter((d) => !p.ceo || d.id !== p.deptId);
    const at = led.find((d) => d.id === ctxDeptId)?.name ?? listAnd(led.map((d) => d.name));
    return [p.ceo && "CEO", at && `Line manager, ${at}`, isOwner(pid) && "Owner", p.admin && "Admin"].filter(Boolean).join(", ") || "Employee";
  }

  /* An employee's SOP goes to the line manager of their main department, whichever department it's filed under. A line manager's, an Admin's
     and the owner's go to the CEO, and so does everyone's in a department without a line manager. The CEO publishes directly.
     addedBy: who wrote it, if the owner has since changed its author. A line manager doesn't approve that one either. */
  function routeFor(authorId: string, addedBy: string | null = null): Route {
    const homeDeptId = person(authorId)?.deptId ?? null, lead = dept(homeDeptId)?.leadId ?? null;
    if (isCEO(authorId)) return { kind: "direct", approverId: null, reason: "ceo-author", homeDeptId };
    const toCeo = (reason: Route["reason"]): Route => ({ kind: "final", approverId: ceo?.id ?? null, reason, homeDeptId });
    if (isLead(authorId)) return toCeo("author-is-lead");
    if (isOwner(authorId)) return toCeo("author-is-owner");
    if (isAdmin(authorId)) return toCeo("author-is-admin");
    if (!lead) return toCeo("no-lead");
    if (lead === addedBy && !isCEO(lead)) return toCeo("author-is-lead");
    return { kind: "lm", approverId: lead, reason: isCEO(lead) ? "ceo-is-lead" : "line-manager", homeDeptId };
  }
  function routeSentence(r: Route) {
    if (r.kind === "direct") return "You're the CEO, so this publishes without a second approval. It's logged that way.";
    const home = deptName(r.homeDeptId);
    if (r.kind === "lm") return `Goes to ${name(r.approverId)} (Line manager, ${home}). It publishes when they have approved.`;
    const why = {
      "author-is-lead": "You're a line manager, so this goes to ",
      "author-is-admin": "As an Admin, your SOPs go to ",
      "author-is-owner": "As the owner, your SOPs go to ",
      "no-lead": `${home || "Your department"} has no line manager yet, so this goes straight to `,
    }[r.reason as string] ?? "Goes to ";
    return `${why}${name(r.approverId)} (CEO). It publishes when they approve.`;
  }

  const waitingDays = (r: Pick<Rev, "submittedAt">) => (r.submittedAt ? workDays(dayOf(r.submittedAt), today) : 0);
  const needsReminder = (r: RouteState) => isPending(r.state) && waitingDays(r) >= REMIND_DAYS;
  const isEscalated = (r: RouteState) => r.state === "pending-lm" && waitingDays(r) >= ESCALATE_DAYS;

  /** How this person can decide on this SOP now, if at all. Never on their own work. */
  function actingAs(pid: string, r: RouteState): "" | "lm" | "final" | "behalf" {
    if (!isPending(r.state) || r.authorId === pid || (r.addedBy === pid && !isCEO(pid))) return "";
    if (r.approverId === pid) return r.state === "pending-final" ? "final" : "lm";
    return isCEO(pid) && isEscalated(r) ? "behalf" : "";
  }
  const canAct = (pid: string, r: RouteState) => actingAs(pid, r) !== "";

  /* Published SOPs are open to everyone. Drafts are for their author, and SOPs in review for their author and approvers.
     The CEO can open everything. */
  function canView(pid: string, r: RouteState) {
    if (isCEO(pid) || r.authorId === pid || wasPublished(r.state) || canAct(pid, r)) return true;
    if (r.state === "draft" || r.state === "discarded") return false;
    return r.approverId === pid || r.decision?.by === pid || dept(r.homeDeptId)?.leadId === pid;
  }

  /** Only people who work in the department that owns an SOP, and the CEO, can propose an update. */
  const canUpdate = (pid: string, r: { deptId: string | null }) => isCEO(pid) || inDept(pid, r.deptId);
  /** The CEO can't approve their own SOP, so they can't be given one that's waiting. */
  const canBeAuthor = (pid: string, r: Pick<Rev, "state">) => !(isCEO(pid) && isPending(r.state));

  /* Review dates belong to the SOP's author and the line manager of its department. Readers don't see them. */
  const reviewDue = (r: { publishedAt: string; type: DocType }) => addMonths(dayOf(r.publishedAt), reviewMonths(r.type));
  const canReview = (pid: string, r: { ownerId: string; deptId: string }) => r.ownerId === pid || dept(r.deptId)?.leadId === pid;
  const isOverdue = (r: { publishedAt: string; type: DocType }) => reviewDue(r) < today;
  const reviewSoon = (r: { publishedAt: string; type: DocType }) => reviewDue(r) <= addDays(today, 30);

  return {
    today, people, depts, ceo, owner, person, name, dept, deptName, leadOf, isLead, placesOf, deptsOf, inDept, placeLabel, teamLabel, managesOnly, isCEO, isOwner, isAdmin, canSettings, isApprover,
    accessOf, accessLabel, roleLabel, routeFor, routeSentence, waitingDays, needsReminder, isEscalated, actingAs, canAct, canView,
    canUpdate, canBeAuthor, reviewDue, canReview, isOverdue, reviewSoon,
  };
}
export type Org = ReturnType<typeof makeOrg>;
