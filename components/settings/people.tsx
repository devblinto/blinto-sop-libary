"use client";
import { useState, type ReactNode } from "react";
import { cancelInvite, changeInvite, invitePerson, removePerson, setAccess } from "@/app/actions";
import { fmt } from "@/lib/dates";
import { ACCESS } from "@/lib/labels";
import { nameFromEmail } from "@/lib/text";
import type { Access, Invite, Person } from "@/lib/types";
import { useAction, useApp } from "../app-context";
import { Confirm, Dialog } from "../dialog";
import { useCopy } from "../doc-actions";
import { SelectField, TextField } from "../field";
import { MoreMenu } from "../menu";
import { Avatar, Btn, Chip, Icon, Who } from "../ui";
import { SettingsCard } from "./card";

type Open = { what: "invite" } | { what: "edit-invite" | "cancel"; invite: Invite } | { what: "edit" | "remove"; person: Person };
/* The owner invites people by email, always as an Employee. Once they've joined, the owner can make them a line manager, an
   Admin or the owner. There's one owner, and one line manager per department, so a new one takes over. */
export function PeopleTab({ invites, emails }: { invites: Invite[]; emails: Record<string, string> }) {
  const { org, me, toast } = useApp(), { run, busy } = useAction(), own = org.isOwner(me.id), [open, setOpen] = useState<Open | null>(null), [copy, copyDialog] = useCopy();
  const link = () => copy("/login", "Sign-in link copied."), close = () => setOpen(null);
  const cells = (deptId: string | null, role: string, status: ReactNode, acts: ReactNode) => <><td data-label="Department">{org.deptName(deptId) || "Not set"}</td><td data-label="Role">{role}</td><td data-label="Status">{status}</td>{own && <td className="pp-acts"><div>{acts}</div></td>}</>;
  const joined = org.people.filter((p) => p.active).sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name)).map((p) => (
    <tr key={p.id}><th scope="row"><Who person={p} sub={emails[p.id]} /></th>{cells(p.deptId, org.accessLabel(p), "Joined", !p.owner && <><Btn variant="sm" icon="edit" onClick={() => setOpen({ what: "edit", person: p })} aria-label={`Edit ${p.name}`}>Edit</Btn>{!p.ceo && <MoreMenu title={p.name} items={[{ icon: "del", label: "Remove person", danger: true, onPick: () => setOpen({ what: "remove", person: p }) }]} />}</>)}</tr>
  ));
  const waiting = invites.map((i, n) => (
    <tr key={i.id}><th scope="row"><span className="who"><Avatar name={nameFromEmail(i.email)} tint={n % 6} /><span><strong>{i.email.split("@")[0]}<wbr />@{i.email.split("@")[1]}</strong><small>Invited {fmt(i.at)}</small></span></span></th>
      {cells(i.deptId, ACCESS.employee, <Chip>Not joined yet</Chip>, <><button type="button" className="btn sm pp-copy" onClick={link} title="Copy sign-in link" aria-label={`Copy the sign-in link for ${i.email}`}><Icon name="copylink" /><span>Copy link</span></button>
        <MoreMenu title={i.email} items={[{ icon: "edit", label: "Edit", onPick: () => setOpen({ what: "edit-invite", invite: i }) }, { icon: "del", label: "Remove invite", danger: true, onPick: () => setOpen({ what: "cancel", invite: i }) }]} /></>)}</tr>
  ));
  return (
    <SettingsCard title="People" tip="Only the owner can invite people and change their department or role." right={own && <Btn variant="pri sm" icon="plus" onClick={() => setOpen({ what: "invite" })}>Invite person</Btn>}>
      <div className="tw"><table className="wf-table stk pp-table"><caption className="sr">People, their departments and roles</caption><thead><tr><th scope="col">Person</th><th scope="col">Department</th><th scope="col">Role</th><th scope="col">Status</th>{own && <th scope="col"><span className="sr">Actions</span></th>}</tr></thead><tbody>{joined[0]}{waiting}{joined.slice(1)}</tbody></table></div>
      {(open?.what === "invite" || open?.what === "edit" || open?.what === "edit-invite") && <AccessDialog invite={"invite" in open ? open.invite : undefined} person={"person" in open ? open.person : undefined} onClose={close} onInvited={(email) => toast(`${email} is invited.`, { label: "Copy sign-in link", run: link })} />}
      {open?.what === "cancel" && <Confirm title="Remove this invite?" ok="Remove invite" danger busy={busy} onClose={close} onOk={async () => { if (await run(cancelInvite(open.invite.id))) toast("Invite removed."); close(); }}><p className="dlg-intro">{open.invite.email} won't be able to sign in. You can invite them again later.</p></Confirm>}
      {open?.what === "remove" && <Confirm title={`Remove ${open.person.name}?`} ok="Remove person" danger busy={busy} onClose={close} onOk={async () => { if (await run(removePerson(open.person.id))) toast(`${open.person.name} is removed.`); close(); }}>
        <ul className="dlg-list"><li>They're signed out now and can't sign in again.</li><li>Their published SOPs stay, with their name.</li>{org.leadOf(open.person.id).map((d) => <li key={d.id}>{d.name} will have no line manager, so its SOPs go to the CEO.</li>)}<li>You can invite them again later.</li></ul></Confirm>}
      {copyDialog}
    </SettingsCard>
  );
}

function AccessDialog({ invite, person: p, onClose, onInvited }: { invite?: Invite; person?: Person; onClose: () => void; onInvited: (email: string) => void }) {
  const { org, me, toast } = useApp(), { run, busy } = useAction(), start = p ? org.accessOf(p) : "employee";
  const [email, setEmail] = useState(""), [dept, setDept] = useState(invite?.deptId ?? p?.deptId ?? ""), [access, setRole] = useState<Access>(start), [error, setError] = useState<{ email?: string; dept?: string; access?: string }>({});
  const roles = (Object.keys(ACCESS) as Access[]).filter((k) => (p?.ceo ? k === "ceo" || k === "owner" : k !== "ceo")).map((k) => ({ value: k, label: ACCESS[k] }));

  /** What the choice means for approvals. */
  function help() {
    const d = org.dept(dept), out: string[] = [], lead = access.startsWith("lead");
    if (!d) return "";
    const other = d.leadId && d.leadId !== p?.id ? org.name(d.leadId) : null;
    if (lead) out.push(`They approve SOPs from people in ${d.name}${other ? `, and replace ${other} as its line manager when you save` : ""}.`);
    if (access.endsWith("admin")) out.push("They can change Settings.");
    if (access === "owner") out.push(`They invite people, set roles and change Settings. There is one owner, so you ${me.ceo ? "stay the CEO and stop being the owner" : "become an Admin"}.`);
    if (access === "admin" || (access === "owner" && !p?.ceo)) out.push("Their SOPs go to the CEO for approval.");
    if (access === "employee") out.push(other ? `Their SOPs go to ${other}, the line manager of ${d.name}, for approval.` : `${d.name} has no line manager, so their SOPs go to the CEO for approval.`);
    if (p && !p.ceo) for (const l of org.leadOf(p.id)) if (!lead || l.id !== dept) out.push(`${l.name} will have no line manager, so its SOPs go to the CEO.`);
    return out.join(" ");
  }
  async function save() {
    if (!p && !invite && !email.trim()) return setError({ email: "Enter an email address." });
    if (!dept) return setError({ dept: "Choose a department." });
    const fail = (m: string) => setError(!p && !invite && /email|list/i.test(m) ? { email: m } : p ? { access: m } : { dept: m });
    if (p) {
      if (dept !== p.deptId || access !== start) { if (!(await run(setAccess(p.id, dept, access), fail))) return; toast(access === "owner" ? `${p.name} is now the owner.` : "Changes saved."); }
    } else if (invite) { if (dept !== invite.deptId) { if (!(await run(changeInvite(invite.id, dept), fail))) return; toast("Changes saved."); } }
    else { const r = await run(invitePerson(email, dept), fail); if (!r) return; onInvited(r.data); }
    onClose();
  }
  return (
    <Dialog title={p ? "Change department and role" : invite ? "Change department" : "Invite a person"} sub={invite?.email ?? p?.name} onClose={onClose} onSubmit={() => void save()} foot={<><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" variant="pri" disabled={busy}>{invite || p ? "Save" : "Invite"}</Btn></>}>
      <div className="stack pp-form">
        {!invite && !p && <TextField label="Email" type="email" value={email} onValue={(v) => { setEmail(v); setError({}); }} error={error.email} placeholder="name@company.com" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={120} />}
        <SelectField label="Department" value={dept} onValue={(v) => { setDept(v); setError({}); }} error={error.dept} options={(p?.ceo ? org.depts.filter((d) => d.id === p.deptId) : org.depts).map((d) => ({ value: d.id, label: d.name }))} placeholder="Choose a department" />
        <div className="pp-role">{p ? <SelectField label="Role" value={access} onValue={(v) => { setRole(v as Access); setError({}); }} options={roles} error={error.access} /> : <TextField label="Role" value={ACCESS.employee} onValue={() => {}} readOnly />}<p className="help" aria-live="polite">{help()}</p></div>
      </div>
    </Dialog>
  );
}
