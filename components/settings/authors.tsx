"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { query } from "@/lib/docs";
import { isEditable } from "@/lib/labels";
import { plural, titleOf } from "@/lib/text";
import type { Rev } from "@/lib/types";
import { useApp } from "../app-context";
import { AuthorDialog } from "../doc-actions";
import { SelectField, TextField } from "../field";
import { Btn, Empty, StateChip } from "../ui";
import { SettingsCard } from "./card";

/** The owner adds SOPs for other people, then gives each one its author: filter, tick, Change author. */
export function AuthorsTab({ sops, params }: { sops: Rev[]; params: { q?: string; author?: string; department?: string } }) {
  const { org, me } = useApp(), [q, setQ] = useState(params.q ?? ""), [author, setAuthor] = useState(params.author ?? ""), [dept, setDept] = useState(() => org.depts.find((d) => d.name === params.department)?.id ?? ""), [on, setOn] = useState<string[]>([]), [open, setOpen] = useState(false), first = useRef(true);
  // A new filter starts a new selection, so nothing out of sight is ever changed.
  useEffect(() => { if (first.current) { first.current = false; return; } setOn([]); window.history.replaceState(null, "", "/settings/authors" + query({ q: q.trim(), author, department: dept && org.deptName(dept) })); }, [q, author, dept, org]);
  const rows = sops.filter((r) => (!author || r.ownerId === author) && (!dept || r.deptId === dept) && titleOf(r).toLowerCase().includes(q.trim().toLowerCase())), picked = rows.filter((r) => on.includes(r.id)), every = !!rows.length && picked.length === rows.length;
  const names = [...new Set(sops.map((r) => r.ownerId))].map((id) => ({ value: id, label: org.name(id) })).sort((a, b) => a.label.localeCompare(b.label));
  const allBox = (label?: string) => <input type="checkbox" checked={every} disabled={!rows.length} aria-label={label} ref={(el) => { if (el) el.indeterminate = picked.length > 0 && !every; }} onChange={(e) => setOn(e.target.checked ? rows.map((r) => r.id) : [])} />;
  return (
    <SettingsCard title="SOP authors" tip="Added SOPs for other people? Tick them, then choose who wrote them. Only people who have joined can be chosen.">
      {!sops.length ? <Empty title="No SOPs yet" icon="document">SOPs you add show here, so you can give each one its author.</Empty> : <>
        <form className="au-filters sa-filters" role="search" aria-label="Filter SOPs" onSubmit={(e) => e.preventDefault()}>
          <TextField label="Search" type="search" value={q} onValue={setQ} placeholder="Search by title" autoComplete="off" />
          <SelectField label="Author" value={author} onValue={setAuthor} options={[{ value: "", label: "Any author" }, ...names]} filter /><SelectField label="Department" value={dept} onValue={setDept} options={[{ value: "", label: "Any department" }, ...org.depts.map((d) => ({ value: d.id, label: d.name }))]} filter /></form>
        <div className="sa-bar"><label className="check sa-all">{allBox()}<span>Select all</span></label><p role="status" aria-live="polite" id="sa-count">{picked.length ? `${picked.length} selected` : plural(rows.length, "SOP")}</p><Btn variant="pri sm" disabled={!picked.length} onClick={() => setOpen(true)}>Change author</Btn></div>
        <div id="sa-list">{!rows.length ? <Empty title="No SOPs match">Try fewer words, or clear the filters.</Empty> : (
          <div className="tw"><table className="wf-table stk sa-table"><caption className="sr">SOPs and their authors</caption><thead><tr><th scope="col" className="sa-ck">{allBox(`Select all ${rows.length} SOPs`)}</th><th scope="col">SOP</th><th scope="col">Author</th><th scope="col">Department</th><th scope="col">Status</th></tr></thead>
            <tbody>{rows.map((r) => {
              const t = titleOf(r), href = r.state === "published" ? `/sop/${r.slug}` : isEditable(r.state) && r.authorId === me.id ? `/edit/${r.id}` : org.canView(me.id, r) ? `/review/${r.id}` : "";
              return <tr key={r.id}><td className="sa-ck"><input type="checkbox" checked={on.includes(r.id)} onChange={(e) => setOn(e.target.checked ? [...on, r.id] : on.filter((x) => x !== r.id))} aria-label={`Select ${t}`} /></td><th scope="row">{href ? <Link className="dtitle" href={href}>{t}</Link> : <b>{t}</b>}</th><td data-label="Author">{org.name(r.ownerId)}</td><td data-label="Department">{org.deptName(r.deptId) || "Not set"}</td><td data-label="Status"><StateChip state={r.state} /></td></tr>;
            })}</tbody></table></div>
        )}</div></>}
      {open && <AuthorDialog sops={picked.map((r) => ({ id: r.id, title: titleOf(r), ownerId: r.ownerId, state: r.state }))} onClose={() => setOpen(false)} onDone={() => setOn([])} />}
    </SettingsCard>
  );
}
