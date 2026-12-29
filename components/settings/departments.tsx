"use client";
import { useState } from "react";
import { addDept, removeDept, renameDept } from "@/app/actions";
import { listAnd, plural } from "@/lib/text";
import type { Dept, Invite } from "@/lib/types";
import type { DeptUse } from "@/server/queries";
import { useAction, useApp } from "../app-context";
import { Confirm, Dialog } from "../dialog";
import { SelectField, TextField } from "../field";
import { Btn, Icon } from "../ui";
import { SettingsCard } from "./card";

const NONE = { docs: 0, drafts: 0, waiting: 0, inReview: 0, any: false };
/** Departments, their line managers and members. The owner can add, rename and remove them. */
export function DepartmentsTab({ use, invites }: { use: DeptUse; invites: Invite[] }) {
  const { org, me } = useApp(), own = org.isOwner(me.id), [edit, setEdit] = useState<Dept | "new" | null>(null), [gone, setGone] = useState<Dept | null>(null);
  const button = (icon: "edit" | "del", label: string, d: Dept, f: () => void) => <button type="button" className="btn sm dp-btn" onClick={f} title={label} aria-label={`${label} ${d.name}`}><Icon name={icon} /><span>{label}</span></button>;
  return (
    <SettingsCard title="Departments" tip={`Only the owner can add, rename or remove departments. Members and line managers are set under People.${own ? " The CEO's department can't be removed." : ""}`} right={own && <Btn variant="pri sm" icon="plus" onClick={() => setEdit("new")}>Add department</Btn>}>
      <div className="tw"><table className="wf-table stk d-table"><caption className="sr">Departments, line managers and members</caption><thead><tr><th scope="col">Department</th><th scope="col">Line manager</th><th scope="col">Members</th>{own && <th scope="col"><span className="sr">Actions</span></th>}</tr></thead>
        <tbody>{org.depts.map((d) => {
          const people = org.people.filter((p) => p.active && org.inDept(p.id, d.id)), u = use[d.id] ?? NONE;
          return (
            <tr key={d.id}><th scope="row"><b>{d.name}</b><small>{plural(u.docs, "document")}{!!u.inReview && `, ${u.inReview} in review`}</small></th>
              <td data-label="Line manager"><b className="d-lead">{d.leadId ? org.name(d.leadId) : "No line manager"}</b>{!d.leadId && people.some((p) => p.deptId === d.id) && <small className="help">Their SOPs go straight to the CEO.</small>}</td>
              <td data-label="Members">{people.length ? <><ul className="d-mem" aria-label={plural(people.length, "member")}>{people.map((p) => <li key={p.id}>{p.name}</li>)}</ul><small className="help">{plural(people.length, "member")}</small></> : <span className="help">No members</span>}</td>
              {own && <td className="pp-acts"><div>{button("edit", "Edit", d, () => setEdit(d))}{d.id !== org.ceo?.deptId && button("del", "Remove", d, () => setGone(d))}</div></td>}</tr>
          );
        })}</tbody></table></div>
      {edit && <NameDialog dept={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {gone && <RemoveDialog dept={gone} use={use[gone.id] ?? NONE} invites={invites.filter((i) => i.deptId === gone.id || i.alsoIn.includes(gone.id))} onClose={() => setGone(null)} />}
    </SettingsCard>
  );
}
function NameDialog({ dept, onClose }: { dept: Dept | null; onClose: () => void }) {
  const { toast } = useApp(), { run, busy } = useAction(), [name, setName] = useState(dept?.name ?? ""), [error, setError] = useState("");
  async function save() {
    const r = await run(dept ? renameDept(dept.id, name) : addDept(name), setError);
    if (r) { onClose(); if (r.data !== dept?.name) toast(dept ? `${dept.name} is now ${r.data}.` : `${r.data} is added.`); }
  }
  return <Dialog title={dept ? "Edit department" : "Add a department"} onClose={onClose} onSubmit={() => void save()} foot={<><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" variant="pri" disabled={busy}>{dept ? "Save" : "Add"}</Btn></>}><div className="stack pp-form"><TextField label="Name" value={name} onValue={(v) => { setName(v); setError(""); }} error={error} maxLength={40} autoComplete="off" /></div></Dialog>;
}
function RemoveDialog({ dept, use, invites, onClose }: { dept: Dept; use: DeptUse[string]; invites: Invite[]; onClose: () => void }) {
  const { org, toast } = useApp(), { run, busy } = useAction(), [to, setTo] = useState(""), [error, setError] = useState(""), people = org.people.filter((p) => p.active && org.inDept(p.id, dept.id)).length, lead = org.dept(to)?.leadId, main = [...org.people.filter((p) => p.active), ...invites].some((p) => p.deptId === dept.id && p.id !== lead);
  const empty = !use.any && !invites.length && !org.people.some((p) => org.inDept(p.id, dept.id));
  async function remove() {
    if (!empty && !to) return setError("Choose a department.");
    const r = await run(removeDept(dept.id, to || null), empty ? undefined : setError);
    if (r) { onClose(); toast(to ? `${dept.name} is removed. Everything moved to ${org.deptName(to)}.` : `${dept.name} is removed.`); }
  }
  if (empty) return <Confirm title={`Remove ${dept.name}?`} ok="Remove" danger busy={busy} onOk={() => void remove()} onClose={onClose}><p className="dlg-intro">It has no people or documents.</p></Confirm>;
  const parts = [people && plural(people, "person", "people"), use.docs && plural(use.docs, "document"), use.drafts && plural(use.drafts, "draft or waiting SOP", "drafts and waiting SOPs"), invites.length && plural(invites.length, "invite")].filter(Boolean) as string[];
  const help = !to || !main ? "" : lead ? `${org.name(lead)} will approve their SOPs${use.waiting ? `, including ${use.waiting} waiting now` : ""}.` : `${org.deptName(to)} has no line manager, so their SOPs will go to the CEO.`;
  return (
    <Dialog title={`Remove ${dept.name}?`} onClose={onClose} onSubmit={() => void remove()} foot={<><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" variant="danger" disabled={busy}>Remove department</Btn></>}>
      <div className="stack pp-form">{!!parts.length && <p className="dlg-intro">Choose where its {listAnd(parts)} should go.</p>}<div className="pp-role"><SelectField label="Move to" value={to} onValue={(v) => { setTo(v); setError(""); }} options={org.depts.filter((d) => d.id !== dept.id).map((d) => ({ value: d.id, label: d.name }))} placeholder="Choose a department" error={error} /><p className="help" aria-live="polite">{help}</p></div></div>
    </Dialog>
  );
}
