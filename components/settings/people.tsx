"use client";
import { useState, type ReactNode } from "react";
import { cancelInvite, changeInvite, invitePerson, removePerson, setAccess } from "@/app/actions";
import { fmt } from "@/lib/dates";
import { ACCESS } from "@/lib/labels";
import { listAnd, nameFromEmail } from "@/lib/text";
import type { Access, Dept, Invite, Person } from "@/lib/types";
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
  const cells = (at: Pick<Person, "deptId" | "alsoIn">, role: ReactNode, status: ReactNode, acts: ReactNode) => <><td data-label="Department">{org.deptName(at.deptId) || "Not set"}{!!at.alsoIn.length && <small className="help">Also {listAnd(org.placesOf(at).filter((d) => d.id !== at.deptId).map((d) => d.name))}</small>}</td><td data-label="Role">{role}</td><td data-label="Status">{status}</td>{own && <td className="pp-acts"><div>{acts}</div></td>}</>;
  const joined = org.people.filter((p) => p.active).sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name)).map((p) => (
    <tr key={p.id}><th scope="row"><Who person={p} sub={emails[p.id]} /></th>{cells(p, <>{org.accessLabel(p)}{!p.ceo && org.managesOnly(p.id) && <small className="help">Manages {org.managesOnly(p.id)}</small>}</>, "Joined", !p.owner && <><Btn variant="sm" icon="edit" onClick={() => setOpen({ what: "edit", person: p })} aria-label={`Edit ${p.name}`}>Edit</Btn>{!p.ceo && <MoreMenu title={p.name} items={[{ icon: "del", label: "Remove person", danger: true, onPick: () => setOpen({ what: "remove", person: p }) }]} />}</>)}</tr>
  ));
  const waiting = invites.map((i, n) => (
    <tr key={i.id}><th scope="row"><span className="who"><Avatar name={nameFromEmail(i.email)} tint={n % 6} /><span><strong>{i.email.split("@")[0]}<wbr />@{i.email.split("@")[1]}</strong><small>Invited {fmt(i.at)}</small></span></span></th>
      {cells(i, ACCESS.employee, <Chip>Not joined yet</Chip>, <><button type="button" className="btn sm pp-copy" onClick={link} title="Copy sign-in link" aria-label={`Copy the sign-in link for ${i.email}`}><Icon name="copylink" /><span>Copy link</span></button>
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
  const [email, setEmail] = useState(""), [dept, setDept] = useState(invite?.deptId ?? p?.deptId ?? ""), [access, setRole] = useState<Access>(start), [alsoIn, setAlso] = useState<string[]>(invite?.alsoIn ?? p?.alsoIn ?? []), [leads, setLeads] = useState<string[]>(p ? org.leadOf(p.id).map((d) => d.id) : []), [error, setError] = useState<{ email?: string; dept?: string; access?: string }>({});
  const roles = (Object.keys(ACCESS) as Access[]).filter((k) => (p?.ceo ? k === "ceo" || k === "owner" : k !== "ceo")).map((k) => ({ value: k, label: ACCESS[k] }));

  // Which departments they manage is only ever what the owner chose, so changing something else never hands them a new one.
  const lead = access.startsWith("lead"), places = org.placesOf({ deptId: dept, alsoIn }), managed = lead ? places.filter((d) => leads.includes(d.id)) : [];
  function moveTo(v: string) {
    // Choosing one of their other departments swaps the two. Otherwise a line manager takes the role along to the new one.
    if (alsoIn.includes(v)) setAlso([...alsoIn.filter((x) => x !== v), dept]);
    else if (leads.includes(dept)) setLeads([v, ...leads.filter((x) => x !== dept && x !== v)]);
    setDept(v); setError({});
  }
  function chooseRole(v: Access) {
    if (!lead && v.startsWith("lead") && !places.some((d) => leads.includes(d.id))) setLeads([...leads, dept]);
    setRole(v); setError({});
  }
  const tick = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id)), same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const ticks = (label: ReactNode, from: Dept[], on: string[], set: (ids: string[]) => void) => <fieldset className="field pp-ticks"><legend>{label}</legend><div>{from.map((d) => <label key={d.id} className="check"><input type="checkbox" checked={on.includes(d.id)} onChange={(e) => { set(tick(on, d.id, e.target.checked)); setError({}); }} /><span>{d.name}</span></label>)}</div></fieldset>;

  /** What the choice means for approvals. */
  function help() {
    const d = org.dept(dept), out: string[] = [];
    if (!d) return "";
    const other = d.leadId && d.leadId !== p?.id ? org.name(d.leadId) : null;
    if (managed.length === 1) { const [m] = managed; out.push(`They approve SOPs from ${org.teamLabel([m.id], p?.id)}${m.leadId && m.leadId !== p?.id ? `, and replace ${org.name(m.leadId)} as its line manager when you save` : ""}.`); }
    else if (managed.length) {
      out.push(`They approve SOPs from ${org.teamLabel(managed.map((m) => m.id), p?.id)}.`);
      for (const m of managed) if (m.leadId && m.leadId !== p?.id) out.push(`They replace ${org.name(m.leadId)} as line manager of ${m.name} when you save.`);
    }
    if (access.endsWith("admin")) out.push("They can change Settings.");
    if (access === "owner") out.push(`They invite people, set roles and change Settings. There is one owner, so you ${me.ceo ? "stay the CEO and stop being the owner" : "become an Admin"}.`);
    if (access === "admin" || (access === "owner" && !p?.ceo)) out.push("Their SOPs go to the CEO for approval.");
    if (access === "employee") out.push(other ? `Their SOPs go to ${other}, the line manager of ${d.name}, for approval.` : `${d.name} has no line manager, so their SOPs go to the CEO for approval.`);
    if (p && !p.ceo) for (const l of org.leadOf(p.id)) if (!managed.some((m) => m.id === l.id)) out.push(`${l.name} will have no line manager, so its SOPs go to the CEO.`);
    return out.join(" ");
  }
  async function save() {
    if (!p && !invite && !email.trim()) return setError({ email: "Enter an email address." });
    if (!dept) return setError({ dept: "Choose a department." });
    if (lead && !managed.length) return setError({ access: "Choose at least one department they manage." });
    const also = places.filter((d) => d.id !== dept).map((d) => d.id), manages = managed.map((d) => d.id);
    const fail = (m: string) => setError(!p && !invite && /email|list/i.test(m) ? { email: m } : p ? { access: m } : { dept: m });
    if (p) {
      if (dept !== p.deptId || access !== start || !same(also, p.alsoIn) || (lead && !same(manages, org.leadOf(p.id).map((d) => d.id)))) { if (!(await run(setAccess(p.id, dept, access, also, manages), fail))) return; toast(access === "owner" ? `${p.name} is now the owner.` : "Changes saved."); }
    } else if (invite) { if (dept !== invite.deptId || !same(also, invite.alsoIn)) { if (!(await run(changeInvite(invite.id, dept, also), fail))) return; toast("Changes saved."); } }
    else { const r = await run(invitePerson(email, dept, also), fail); if (!r) return; onInvited(r.data); }
    onClose();
  }
  return (
    <Dialog title={p ? "Change department and role" : invite ? "Change department" : "Invite a person"} sub={invite?.email ?? p?.name} onClose={onClose} onSubmit={() => void save()} foot={<><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" variant="pri" disabled={busy}>{invite || p ? "Save" : "Invite"}</Btn></>}>
      <div className="stack pp-form">
        {!invite && !p && <TextField label="Email" type="email" value={email} onValue={(v) => { setEmail(v); setError({}); }} error={error.email} placeholder="name@company.com" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={120} />}
        <SelectField label="Department" value={dept} onValue={moveTo} error={error.dept} options={(p?.ceo ? org.depts.filter((d) => d.id === p.deptId) : org.depts).map((d) => ({ value: d.id, label: d.name }))} placeholder="Choose a department" />
        {!!dept && !p?.ceo && <div className="pp-role">{ticks(<>Also works in <em>(optional)</em></>, org.depts.filter((d) => d.id !== dept), alsoIn, setAlso)}{places.length > 1 && <p className="help">They can update SOPs in {listAnd(places.map((d) => d.name))}.</p>}</div>}
        <div className="pp-role">{p ? <SelectField label="Role" value={access} onValue={(v) => chooseRole(v as Access)} options={roles} error={error.access} /> : <TextField label="Role" value={ACCESS.employee} onValue={() => {}} readOnly />}{lead && (places.length > 1 || !managed.length) && ticks("Line manager of", places, leads, setLeads)}<p className="help" aria-live="polite">{help()}</p></div>
      </div>
    </Dialog>
  );
}
