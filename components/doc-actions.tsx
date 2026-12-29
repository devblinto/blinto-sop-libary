"use client";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { proposeUpdate, reportProblem, setAuthor } from "@/app/actions";
import { fmt } from "@/lib/dates";
import { isEditable, isPending } from "@/lib/labels";
import { plural } from "@/lib/text";
import type { DocMeta, RevState } from "@/lib/types";
import { copyText, useAction, useApp } from "./app-context";
import { Dialog } from "./dialog";
import { AreaField, SelectField, TextField } from "./field";
import { MoreMenu, type MenuItem } from "./menu";
import { Btn, LinkBtn } from "./ui";

/** Copies a link, or shows it to copy by hand when the browser won't. */
export function useCopy(): [copy: (path: string, done?: string) => void, dialog: ReactNode] {
  const { toast } = useApp(), [link, setLink] = useState("");
  const copy = async (path: string, done = "Link copied.") => { const url = location.origin + path; if (await copyText(url)) toast(done); else setLink(url); };
  return [copy, link && (
    <Dialog title="Copy this link" onClose={() => setLink("")} foot={<Btn variant="pri" onClick={() => setLink("")}>Done</Btn>}>
      <p className="dlg-intro">Your browser didn't let us copy it. Select the link and copy it yourself.</p>
      <TextField label="Link" value={link} onValue={() => {}} readOnly onFocus={(e) => e.target.select()} />
    </Dialog>
  )];
}

type Target = Pick<DocMeta, "slug" | "title" | "deptId" | "ownerId" | "version">;
export function ReportDialog({ doc, section, onClose }: { doc: Target; section?: string; onClose: () => void }) {
  const { org, toast } = useApp(), { run, busy } = useAction(), [text, setText] = useState(""), [error, setError] = useState("");
  const author = org.person(doc.ownerId), to = author?.active ? author : (org.person(org.dept(doc.deptId)?.leadId) ?? org.ceo);
  async function send() {
    if (!text.trim()) return setError("Say what's wrong or unclear, so it can be fixed.");
    const r = await run(reportProblem(doc.slug, section ? `${text.trim()} (Section: ${section})` : text.trim()), setError);
    if (r) { onClose(); toast(`Thanks. ${r.data.name}${r.data.isAuthor ? ", the author," : ""} has been told.`); }
  }
  return (
    <Dialog title="Report a problem" onClose={onClose} onSubmit={send} foot={<><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" variant="pri" disabled={busy}>Send report</Btn></>}>
      <p className="dlg-intro">{to?.name}{to === author && ", the author,"} gets your note as a notice in the library.</p>
      <AreaField label="What's wrong or unclear?" value={text} onValue={(v) => { setText(v); setError(""); }} error={error} required placeholder="For example: Step 3 says HR approves leave, but the Team Lead does now." help={section && `We'll add the section you're reading: “${section}”.`} />
    </Dialog>
  );
}

type Blocked = { id: string; author: string; mine: boolean; state: RevState; createdAt: string; submittedAt: string | null; canAct: boolean };
/** "Propose an update": opens the editor on a copy, or says who is already updating the SOP. */
export function usePropose(): [propose: (doc: Target, section?: string) => void, dialog: ReactNode] {
  const router = useRouter(), { toast } = useApp(), { run } = useAction();
  const [held, setHeld] = useState<{ doc: Target; by: Blocked; section?: string } | null>(null), [report, setReport] = useState<{ doc: Target; section?: string } | null>(null);
  async function propose(doc: Target, section?: string) {
    const r = await run(proposeUpdate(doc.slug));
    if (!r) return;
    const { id, blocked } = r.data;
    if (!blocked) { toast(doc.version ? `Update started. Readers still see version ${doc.version} until it's approved.` : "A copy of the live SOP is open for your changes."); router.push(`/edit/${id}`); }
    else if (blocked.mine) router.push(isEditable(blocked.state) ? `/edit/${id}` : "/mine");
    else setHeld({ doc, by: { id, ...blocked }, section });
  }
  const close = () => setHeld(null), by = held?.by;
  return [propose, <>
    {held && by && (
      <Dialog title="Someone is already updating this document" onClose={close} foot={by.canAct
        ? <><Btn onClick={close}>Cancel</Btn><LinkBtn variant="pri" href={`/review/${by.id}`}>Review it</LinkBtn></>
        : <><Btn onClick={() => { setReport({ doc: held.doc, section: held.section }); close(); }}>Report a problem</Btn><Btn variant="pri" onClick={close}>OK</Btn></>}>
        <p className="dlg-intro">{by.author} started an update on {fmt(by.createdAt)}{isPending(by.state) && ` and sent it for approval on ${fmt(by.submittedAt)}`}. A document can have one update open at a time, so nobody's changes are overwritten.</p>
        <p className="dlg-intro">{by.canAct ? `It's waiting for your decision. Review it, and ask ${by.author} for changes if yours is missing.` : `Ask ${by.author} to include your change, or report it as a problem and the author will pick it up.`}</p>
      </Dialog>
    )}
    {report && <ReportDialog {...report} onClose={() => setReport(null)} />}
  </>];
}

export type AuthorTarget = { id: string; title: string; ownerId: string; state: RevState };
/** Change the author of one SOP or many. Only the owner sees this. */
export function AuthorDialog({ sops, onClose, onDone }: { sops: AuthorTarget[]; onClose: () => void; onDone?: () => void }) {
  const { org, toast } = useApp(), { run, busy } = useAction(), [pid, setPid] = useState(""), [error, setError] = useState("");
  const one = sops.length === 1, same = sops.every((s) => s.ownerId === sops[0].ownerId) ? sops[0].ownerId : null, p = org.person(pid);
  const people = org.people.filter((x) => x.active && x.id !== same).sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ value: x.id, label: `${x.name}, ${org.deptName(x.deptId)}` }));
  const waiting = sops.filter((s) => isPending(s.state)).length, drafts = sops.filter((s) => isEditable(s.state)).length;
  const help = !p ? "" : [
    drafts && `${one ? "This draft moves" : `${plural(drafts, "draft")} ${drafts === 1 ? "moves" : "move"}`} to ${p.name}'s My SOPs.`,
    waiting && `${one ? "It stays" : `${waiting} ${waiting === 1 ? "stays" : "stay"}`} in approval and may go to a different approver.`,
  ].filter(Boolean).join(" ");
  async function save() {
    if (!p) return setError("Choose the author.");
    const r = await run(setAuthor(sops.map((s) => s.id), pid), setError);
    if (r) { onClose(); onDone?.(); toast(`${p.name} is now the author${one ? "" : ` of ${plural(r.data, "SOP")}`}.`); }
  }
  return (
    <Dialog title="Change author" sub={one ? sops[0].title : plural(sops.length, "SOP")} onClose={onClose} onSubmit={save} foot={<><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" variant="pri" disabled={busy}>Change author</Btn></>}>
      {people.length ? <div className="stack pp-form"><div className="pp-role"><SelectField label="New author" value={pid} onValue={(v) => { setPid(v); setError(""); }} options={people} placeholder="Choose a person" error={error} /><p className="help" aria-live="polite">{help}</p></div></div>
        : <p className="dlg-intro">No one else has joined yet. Invite people under Settings, People.</p>}
    </Dialog>
  );
}

/** More actions for a document in a list. Only what this person can do is listed. */
export function DocMenu({ doc }: { doc: DocMeta }) {
  const { org, me } = useApp(), [copy, copyDialog] = useCopy(), [propose, proposeDialog] = usePropose(), [author, setAuthorOpen] = useState(false);
  const mine = doc.open?.authorId === me.id, path = `/sop/${doc.slug}`;
  const update: MenuItem | null = mine && isEditable(doc.open!.state) ? { icon: "edit", label: "Continue your update", href: `/edit/${doc.open!.id}` }
    : mine ? { icon: "edit", label: "See your update", href: "/mine" }
      : org.canUpdate(me.id, doc) ? { icon: "edit", label: "Propose an update", onPick: () => propose(doc) } : null;
  return <>
    <MoreMenu title={doc.title} items={[
      { icon: "document", label: "Open", href: path }, { icon: "copylink", label: "Copy link", onPick: () => copy(path) }, { icon: "clock", label: "Version history", href: `${path}/history` },
      ...(doc.updated ? [{ icon: "updown", label: "What changed", href: `${path}/changes` } as MenuItem] : []),
      ...(me.owner ? [{ icon: "person", label: "Change author", onPick: () => setAuthorOpen(true) } as MenuItem] : []),
      ...(update ? ["divider" as const, update] : []),
    ]} />
    {copyDialog}{proposeDialog}
    {author && <AuthorDialog sops={[{ id: doc.revId, title: doc.title, ownerId: doc.ownerId, state: "published" }]} onClose={() => setAuthorOpen(false)} />}
  </>;
}
