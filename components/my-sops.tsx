"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { deleteDiscarded, discardDraft, withdraw } from "@/app/actions";
import { dayOf, daysBetween, fmt } from "@/lib/dates";
import { query } from "@/lib/docs";
import { TYPES, isEditable, isPending, normType } from "@/lib/labels";
import { listOr, plural, squash, titleOf } from "@/lib/text";
import type { Rev, RevState, ThreadKind } from "@/lib/types";
import { useAction, useApp } from "./app-context";
import { Confirm } from "./dialog";
import { MoreMenu } from "./menu";
import { Select, type Option } from "./select";
import { Btn, Empty, Icon, LinkBtn, StateChip, TypeChip, cx } from "./ui";

const STATUS: Record<string, [label: string, states: RevState[], many: string]> = {
  draft: ["Draft", ["draft"], "drafts"], revision: ["Revision", ["changes"], "revisions"], submitted: ["Submitted", ["pending-lm", "pending-final"], "submitted SOPs"], approved: ["Approved", ["published"], "approved SOPs"],
  rejected: ["Rejected", ["rejected"], "rejected SOPs"], older: ["Older version", ["superseded"], "older versions"], discarded: ["Discarded", ["discarded"], "discarded SOPs"],
};
const rank = (r: Rev) => (r.state === "changes" ? 0 : r.state === "draft" ? 1 : isPending(r.state) ? 2 : 3);
/** When the status last changed. Saving a draft doesn't count. */
function changedAt(r: Rev) {
  const last = (k: ThreadKind) => [...r.thread].reverse().find((t) => t.kind === k)?.at;
  return (r.state === "draft" ? (last("withdraw") ?? r.createdAt) : isPending(r.state) ? r.submittedAt : r.state === "changes" ? last("changes") : r.state === "rejected" ? last("reject") : r.publishedAt) ?? r.updatedAt;
}
type Dim = "status" | "type" | "department";

export function MySops({ sops, params }: { sops: Rev[]; params: Record<string, string | undefined> }) {
  const { org, toast } = useApp(), { run, busy } = useAction();
  const [status, setStatus] = useState(() => [...new Set((params.status ?? "").toLowerCase().split(",").filter((s) => STATUS[s]))]), [type, setType] = useState(params.type && params.type in TYPES ? params.type : ""), [dept, setDept] = useState(() => org.depts.find((d) => d.name === params.department)?.id ?? ""), [q, setQ] = useState(params.q ?? "");
  const [open, setOpen] = useState(false), [ask, setAsk] = useState<{ what: "discard" | "withdraw" | "delete"; r: Rev } | null>(null), first = useRef(true), search = useRef<HTMLInputElement>(null);
  useEffect(() => { if (first.current) { first.current = false; return; } window.history.replaceState(null, "", "/mine" + query({ q: q.trim(), status: status.join(","), type, department: dept && org.deptName(dept) })); }, [q, status, type, dept, org]);

  if (!sops.length) return <><div className="head"><h1>My SOPs</h1></div><section className="card"><Empty title="You haven't written any SOPs yet" icon="document" action={<LinkBtn variant="pri" icon="plus" href="/new">New SOP</LinkBtn>}>Anyone at Blinto can write one. Everything you start, send or publish shows here.</Empty></section></>;

  const is = (r: Rev, s: string) => STATUS[s][1].includes(r.state), words = squash(q).toLowerCase(), found = (r: Rev) => !words || titleOf(r).toLowerCase().includes(words);
  const passes = (r: Rev, skip?: Dim) => (skip === "status" || !status.length || status.some((s) => is(r, s))) && (skip === "type" || !type || r.type === type) && (skip === "department" || !dept || r.deptId === dept);
  const filtered = sops.filter((r) => passes(r)), shown = filtered.filter(found).sort((a, b) => rank(a) - rank(b) || changedAt(b).localeCompare(changedAt(a)) || titleOf(a).localeCompare(titleOf(b)));
  const n = Number(!!status.length) + Number(!!type) + Number(!!dept), cur = status.join(",");
  const options = (dim: Dim): Option[] => {
    const pool = sops.filter((r) => passes(r, dim) && found(r)), opt = (value: string, label: string, c: number, sel: boolean): Option => ({ value, label: `${label} (${c})`, disabled: !!value && !c && !sel });
    if (dim === "status") return [opt("", "Any status", pool.length, !cur), ...(status.length > 1 ? [opt(cur, status.map((s) => STATUS[s][0]).join(", "), pool.filter((r) => status.some((s) => is(r, s))).length, true)] : []), ...Object.keys(STATUS).filter((k) => cur === k || sops.some((r) => is(r, k))).map((k) => opt(k, STATUS[k][0], pool.filter((r) => is(r, k)).length, cur === k))];
    if (dim === "type") return [opt("", "Any type", pool.length, !type), ...Object.entries(TYPES).filter(([t]) => t === type || sops.some((r) => r.type === t)).map(([t, l]) => opt(t, l, pool.filter((r) => r.type === t).length, t === type))];
    return [opt("", "Any department", pool.length, !dept), ...org.depts.filter((d) => d.id === dept || sops.some((r) => r.deptId === d.id)).map((d) => opt(d.id, d.name, pool.filter((r) => r.deptId === d.id).length, d.id === dept))];
  };
  const more = (key: "type" | "deptId") => new Set(sops.map((r) => r[key]).filter(Boolean)).size > 1;
  const clear = () => { setStatus([]); setType(""); setDept(""); };
  const filter = (dim: Dim, label: string, value: string, set: (v: string) => void) => <div className="field"><label className="fl" htmlFor={`mf-${dim}`}>{label}</label><Select id={`mf-${dim}`} filter label={label} value={value} onChange={set} options={options(dim)} /></div>;

  async function confirm() {
    if (!ask) return;
    const { r, what } = ask, title = titleOf(r);
    const [work, done] = { discard: [discardDraft, `${title} was discarded.`], withdraw: [withdraw, "Withdrawn. It's a draft again."], delete: [deleteDiscarded, `${title} was deleted.`] }[what] as [typeof withdraw, string];
    if (await run(work(r.id))) toast(done);
    setAsk(null);
  }
  const row = (r: Rev) => {
    const title = titleOf(r), href = isEditable(r.state) ? `/edit/${r.id}` : r.state === "published" ? `/sop/${r.slug}` : r.state === "superseded" ? `/sop/${r.slug}/v/${r.version}` : `/review/${r.id}`, at = changedAt(r), days = daysBetween(dayOf(at), org.today);
    const view = { published: ["View published", "View published"], superseded: ["View this version", `View version ${r.version} of`], rejected: ["View decision", "View decision on"] }[r.state as string];
    return (
      <tr key={r.id} className="m-rec"><th scope="row" className="m-sop"><span className="ttl"><TypeChip type={r.type} /><Link className="dtitle" href={href}>{title}</Link></span></th>
        <td className="m-dept">{org.deptName(r.deptId) || "No department yet"}</td><td className="m-st"><StateChip state={r.state} /></td>
        <td className="m-when"><time className="m-date" dateTime={dayOf(at)} title={days < 7 ? fmt(at) : undefined}>{days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? `${days} days ago` : fmt(at)}</time></td>
        <td className="m-act">{(view || isEditable(r.state) || isPending(r.state) || r.state === "discarded") && <div className="m-acts">
          {isEditable(r.state) && <LinkBtn variant="sm pri" icon="edit" href={href} aria-label={`Edit ${title}`}>Edit</LinkBtn>}{view && <Link className="link m-view" href={href} aria-label={`${view[1]} ${title}`}>{view[0]}</Link>}
          {r.state === "discarded" && <Btn variant="sm" icon="del" onClick={() => setAsk({ what: "delete", r })} aria-label={`Delete ${title}`}>Delete</Btn>}
          {isEditable(r.state) ? <MoreMenu className="m-more" title={title} items={[{ icon: "del", label: "Discard", danger: true, onPick: () => setAsk({ what: "discard", r }) }]} /> : isPending(r.state) ? <MoreMenu className="m-more" title={title} items={[{ icon: "reopen", label: "Withdraw", onPick: () => setAsk({ what: "withdraw", r }) }]} /> : <span className="m-sp" aria-hidden="true" />}
        </div>}</td></tr>
    );
  };
  let panel;
  if (!filtered.length) panel = status.length && !type && !dept ? <Empty title={`You have no ${listOr(status.map((s) => STATUS[s][2]))}`} icon="document" action={<><Btn onClick={clear}>Show all SOPs</Btn>{status.includes("draft") && <LinkBtn variant="pri" icon="plus" href="/new">New SOP</LinkBtn>}</>} /> : <Empty title="No SOPs match these filters" icon="filter" action={<Btn variant="pri" onClick={clear}>Clear filters</Btn>} />;
  else if (!shown.length) panel = <Empty title={`No SOPs match “${q.trim()}”`} icon="search" action={<Btn onClick={() => { setQ(""); search.current?.focus(); }}>Clear search</Btn>} />;
  else panel = <div className="tw"><table className="wf-table m-table"><caption className="sr">My SOPs, {plural(shown.length, "SOP")}</caption><thead><tr><th scope="col">SOP</th><th scope="col" className="m-dept">Department</th><th scope="col" className="m-st">Status</th><th scope="col" className="m-when">Date</th><th scope="col" className="m-act">Actions</th></tr></thead><tbody>{shown.map(row)}</tbody></table></div>;
  return (
    <>
      <div className="head"><h1>My SOPs</h1></div>
      <section className={cx("m-tools", open && "fopen")} aria-label="Filter and search"><div className="libbar m-bar">
        <button type="button" className="btn ftoggle" aria-expanded={open} aria-controls="mfpanel" onClick={() => setOpen(!open)}><Icon name="filter" /><span>Filters</span>{!!n && <span className="count">{n}</span>}</button>
        <div className="fpanel" id="mfpanel">{filter("status", "Status", cur, (v) => setStatus(v ? v.split(",") : []))}{(type || more("type")) && filter("type", "Type", type, (v) => setType(v && normType(v)))}{(dept || more("deptId")) && filter("department", "Department", dept, setDept)}</div>
        <div className="m-fsum">{(!!n || !!words) && <><span className="m-fcount">{shown.length} of {plural(sops.length, "SOP")}</span>{!!n && <button type="button" className="link fclear" onClick={clear}>Clear filters</button>}</>}</div>
        <div className="search sm m-search"><Icon name="search" /><label className="sr" htmlFor="mq">Search my SOPs by title</label><input ref={search} id="mq" type="search" placeholder="Search by title" autoComplete="off" spellCheck={false} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div></section>
      <section className="card m-card" aria-label="My SOPs"><div className="m-panel">{panel}</div></section>
      <p className="sr" role="status">{(!!n || !!words) && (shown.length ? `${plural(shown.length, "SOP")} found` : "No SOPs found")}</p>
      {ask?.what === "discard" && <Confirm title={`Discard ${titleOf(ask.r)}?`} ok={ask.r.baseId ? "Discard update" : "Discard draft"} danger busy={busy} onOk={() => void confirm()} onClose={() => setAsk(null)}><p className="dlg-intro">{ask.r.baseId ? "Your update is dropped. The published version stays as it is." : "It leaves your drafts and is never sent for approval."} You can't undo this.</p></Confirm>}
      {ask?.what === "delete" && <Confirm title={`Delete ${titleOf(ask.r)}?`} ok="Delete" danger busy={busy} onOk={() => void confirm()} onClose={() => setAsk(null)}><p className="dlg-intro">Are you sure? It's removed from your list for good, and you can't undo this.</p></Confirm>}
      {ask?.what === "withdraw" && <Confirm title={`Withdraw ${titleOf(ask.r)}?`} ok="Withdraw" busy={busy} onOk={() => void confirm()} onClose={() => setAsk(null)}><p className="dlg-intro">It goes back to your drafts and leaves {org.name(ask.r.approverId)}'s queue. They're told. You can send it again when it's ready.</p></Confirm>}
    </>
  );
}
