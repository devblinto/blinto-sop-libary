"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fmt } from "@/lib/dates";
import { isRecentUpdate, query, tagWords } from "@/lib/docs";
import { ALL, RECENT_DAYS, TYPES } from "@/lib/labels";
import { libraryQuery } from "@/lib/library-query";
import type { Hit, Marked, SearchResult } from "@/lib/search-types";
import { plural, slugify } from "@/lib/text";
import type { DocMeta, DocType } from "@/lib/types";
import { useApp } from "./app-context";
import { DocGrid, DocList, ReviewChip } from "./doc-list";
import { Select, type Option } from "./select";
import { setCookie } from "./shell";
import { Btn, Empty, Icon, LinkBtn, Msg, Sr, TypeChip, cx } from "./ui";
import { ViewSwitch } from "./view-switch";

const SHOW = 6;
type Dim = "department" | "type" | "owner";
type Filters = { department: string; supported: "" | "only" | "with"; type: string; owner: string; updated: boolean; review: boolean };
type Sort = "" | "az" | "updated";
const NONE: Filters = { department: "", supported: "", type: "", owner: "", updated: false, review: false };
const Mark = ({ parts }: { parts: Marked }) => parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
const WHERE = { title: "Matched the title", tags: "Matched a tag", headings: "Matched a section heading", body: "Matched the text" };

/** Every published SOP, with search and filters. All of it is in the address, so Back and shared links bring it back. */
export function Library({ docs, params, found: startFound, list: startList }: { docs: DocMeta[]; params: Record<string, string | undefined>; found: SearchResult | null; list: boolean }) {
  const { org, me } = useApp();
  const [start] = useState(() => {
    const raw = (params.department ?? "").trim(), k = raw.toLowerCase(), dept = org.depts.find((d) => d.name.toLowerCase() === k || d.slug === slugify(raw));
    const department = ["all departments", "all-departments", "all"].includes(k) ? ALL : (dept?.id ?? ""), sup = (params.supported ?? "").toLowerCase();
    const type = Object.entries(TYPES).find(([t, l]) => [t, l.toLowerCase()].includes((params.type ?? "").toLowerCase()))?.[0] ?? "";
    return {
      bad: raw && !department ? raw : "",
      f: { department, supported: !department || department === ALL ? "" : sup === "only" ? "only" : sup && sup !== "0" ? "with" : "", type, owner: org.person(params.author) ? params.author! : "",
        updated: params.updated === String(RECENT_DAYS), review: params.review === "due" && docs.some((d) => org.canReview(me.id, d)) } as Filters,
      sort: (params.sort === "az" || params.sort === "updated" ? params.sort : "") as Sort,
    };
  });
  const [f, setF] = useState(start.f), [sort, setSort] = useState(start.sort), [list, setList] = useState(startList), [exact, setExact] = useState(params.exact === "1"), [open, setOpen] = useState(false);
  const [found, setFound] = useState(startFound), [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  const typed = useSyncExternalStore(libraryQuery.subscribe, libraryQuery.get, () => params.q ?? ""), [ready, setReady] = useState(false), started = useRef(false), count = useRef<HTMLHeadingElement>(null);
  // Until the top bar has this page's search, the address has the last word.
  const q = ready ? typed : (params.q ?? "");

  useEffect(() => { libraryQuery.set(params.q ?? ""); setReady(true); return () => libraryQuery.set(""); }, [params.q]);
  // Searching happens on the server, a moment after typing stops.
  const asked = useRef((params.q ?? "") + "|" + (params.exact === "1"));
  useEffect(() => {
    const key = `${q}|${exact}`;
    if (key === asked.current && !retry) return;
    if (!q.trim()) { asked.current = key; setFound(null); setFailed(false); return; }
    const ac = new AbortController(), t = setTimeout(async () => {
      try {
        const r = await fetch("/api/search" + query({ q, exact: exact && "1" }), { signal: ac.signal });
        if (!r.ok) throw new Error(String(r.status));
        setFound(await r.json()); setFailed(false); asked.current = key;
      } catch (e) { if ((e as Error).name !== "AbortError") setFailed(true); }
    }, 150);
    return () => { clearTimeout(t); ac.abort(); };
  }, [q, exact, retry]);
  useEffect(() => {
    if (!started.current) { started.current = true; if (!f.department || params.department === (f.department === ALL ? "All departments" : org.deptName(f.department))) return; }
    window.history.replaceState(null, "", "/library" + query({ q: q.trim(), exact: exact && "1", sort, view: list ? "list" : "", department: f.department && org.deptName(f.department), supported: f.supported === "only" ? "only" : f.supported && "1", type: f.type, author: f.owner, updated: f.updated && RECENT_DAYS, review: f.review && "due" }));
  }, [q, exact, sort, list, f, org, params.department]);

  const hasQ = !!found?.words, hits = new Map((found?.hits ?? []).map((h) => [h.slug, h])), bySlug = new Map(docs.map((d) => [d.slug, d]));
  const pool = hasQ ? found!.hits.map((h) => bySlug.get(h.slug)).filter((d): d is DocMeta => !!d) : docs;
  const inDept = (d: DocMeta, dep: string, sup: Filters["supported"]) => dep === ALL ? d.support.includes(ALL) : sup === "only" ? d.deptId !== dep && d.support.includes(dep) : d.deptId === dep || (sup === "with" && d.support.includes(dep));
  const match = (d: DocMeta, skip?: Dim) => (skip === "department" || !f.department || inDept(d, f.department, f.supported)) && (skip === "type" || !f.type || d.type === f.type) && (skip === "owner" || !f.owner || d.ownerId === f.owner)
    && (!f.updated || isRecentUpdate(d, org.today)) && (!f.review || (org.canReview(me.id, d) && org.reviewSoon(d)));
  const shown = pool.filter((d) => match(d)), byTitle = (a: DocMeta, b: DocMeta) => a.title.localeCompare(b.title);
  if (!hasQ) shown.sort(sort === "updated" ? (a, b) => b.publishedAt.localeCompare(a.publishedAt) || byTitle(a, b) : f.review && !sort ? (a, b) => org.reviewDue(a).localeCompare(org.reviewDue(b)) || byTitle(a, b) : byTitle);

  const deptText = org.deptName(f.department);
  const active = ([
    f.department && ["department", f.department === ALL ? "Department: For all departments" : f.supported === "only" ? `Also applies to ${deptText}` : `Department: ${deptText}${f.supported ? ", plus documents that also apply to it" : ""}`],
    f.type && ["type", `Type: ${TYPES[f.type as DocType]}`], f.owner && ["owner", `Author: ${org.name(f.owner)}`],
    f.updated && ["updated", `Updated in the last ${RECENT_DAYS} days`], f.review && ["review", "Review due"],
  ] as (false | "" | [keyof Filters, string])[]).filter((x) => !!x) as [keyof Filters, string][];
  const change = (c: Partial<Filters>) => setF((was) => { const n = { ...was, ...c }; if (!n.department || n.department === ALL) n.supported = ""; return n; });
  const typo = found?.corrected ?? null, words = (typo ?? q).trim();

  const options = (dim: Dim): Option[] => {
    const rows = pool.filter((d) => match(d, dim)), opt = (value: string, label: string, n: number) => ({ value, label: `${label} (${n})`, disabled: !!value && !n && f[dim] !== value });
    if (dim === "department") return [opt("", "Any department", rows.length), ...org.depts.filter((d) => d.id === f.department || docs.some((x) => x.deptId === d.id)).map((d) => opt(d.id, d.name, rows.filter((x) => inDept(x, d.id, f.supported)).length)),
      ...(docs.some((d) => d.support.includes(ALL)) ? [opt(ALL, "For all departments", rows.filter((d) => d.support.includes(ALL)).length)] : [])];
    if (dim === "type") return [opt("", "Any type", rows.length), ...Object.entries(TYPES).filter(([t]) => t === f.type || docs.some((d) => d.type === t)).map(([t, l]) => opt(t, l, rows.filter((d) => d.type === t).length))];
    return [opt("", "Any author", rows.length), ...[...new Set([...docs.map((d) => d.ownerId), f.owner].filter(Boolean))].map((id) => ({ id, name: org.name(id) })).sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => opt(id, name, rows.filter((d) => d.ownerId === id).length))];
  };
  const filter = (dim: Dim, label: string) => <div className="field"><label className="fl" htmlFor={`lf-${dim}`}>{label}</label><Select id={`lf-${dim}`} filter label={label} value={f[dim]} onChange={(v) => change({ [dim]: v })} options={options(dim)} /></div>;
  const countText = failed ? "Results are unavailable" : hasQ ? (shown.length ? `${plural(shown.length, "result")} for “${words}”` : `No results for “${words}”`) : active.length ? (shown.length === 1 ? "1 document matches your filters" : `${shown.length} documents match your filters`) : docs.length ? `All ${plural(shown.length, "document")}` : "No documents yet";
  const clearAll = () => { setF(NONE); setTimeout(() => count.current?.focus(), 0); };
  const clearSearch = () => { libraryQuery.set(""); setExact(false); document.getElementById("q")?.focus(); };
  const browse = (rows: DocMeta[], owned = false) => list ? <div className="card libbox liblist"><DocList docs={rows} review updated={sort === "updated"} ownedBy={owned} /></div> : <DocGrid docs={rows} review updated={sort === "updated"} ownedBy={owned} />;

  useEffect(() => { document.title = `${words ? `“${words}” in the Library` : "Library"} · Blinto SOP Library`; }, [words]);

  let body;
  if (failed) body = <div className="card libempty" role="alert"><Empty title="We couldn't load the results" action={<Btn onClick={() => setRetry((n) => n + 1)}>Try again</Btn>}>Check your connection and try again.</Empty></div>;
  else if (!docs.length) body = <div className="card libempty"><Empty title="The library is empty" action={<LinkBtn variant="pri" icon="plus" href="/new">New SOP</LinkBtn>}>SOPs show here once they're published. Write the first one.</Empty></div>;
  else if (!shown.length) body = (
    <div className="card libempty">
      <Empty title={hasQ ? `No documents match “${q.trim()}”` : "No documents match these filters"} action={<>{!!active.length && <Btn variant="pri" onClick={clearAll}>Clear filters</Btn>}{hasQ && <Btn onClick={clearSearch}>Clear search</Btn>}</>}>
        {hasQ && found?.suggestion && <>Did you mean <button type="button" className="link" onClick={() => { libraryQuery.set(found.suggestion!); setExact(false); }}>{found.suggestion}</button>? </>}
        {!!active.length && !!pool.length && `${plural(pool.length, "document")} ${pool.length === 1 ? "matches" : "match"}${hasQ ? ` “${q.trim()}”` : ""} when you clear the filters. `}
        {hasQ && "Check the spelling, or try fewer or different words."}
      </Empty>
    </div>
  );
  else if (hasQ) body = <div className="card libbox"><ul className="doclist">{shown.map((d) => <ResultRow key={d.slug} d={d} hit={hits.get(d.slug)!} />)}</ul></div>;
  else if (!active.length && !sort) body = org.depts.map((d) => ({ d, rows: shown.filter((x) => x.deptId === d.id) })).filter((g) => g.rows.length).sort((a, b) => Number(b.d.id === me.deptId) - Number(a.d.id === me.deptId) || Number(org.inDept(me.id, b.d.id)) - Number(org.inDept(me.id, a.d.id)) || a.d.name.localeCompare(b.d.name)).map(({ d, rows }) => (
    <section key={d.id} className="hsec" aria-label={d.name}><header className="hsec-h"><h3>{d.name} <span className="count">{rows.length}</span></h3>
      {rows.length > SHOW && <button type="button" className="link showall" onClick={() => { change({ department: d.id }); scrollTo(0, 0); }}>See all<Sr> {plural(rows.length, "document")} from {d.name}</Sr></button>}</header>{browse(rows.slice(0, SHOW))}</section>
  ));
  else body = browse(shown, list || f.department === ALL || !!f.supported);

  const sortOptions: Option[] = active.length ? [{ value: "", label: f.review ? "Review date" : "A to Z" }, { value: "updated", label: "Last updated" }] : [{ value: "", label: "By department" }, { value: "az", label: "A to Z" }, { value: "updated", label: "Last updated" }];
  return (
    <>
      <div className="head libhead"><div><h1>Library</h1></div></div>
      {start.bad && <Msg className="libmsg">There's no department called “{start.bad}”, so you're seeing every department.</Msg>}
      {!!docs.length && <section className={cx("libfilters", open && "fopen")} aria-label="Filters">
        <div className="libbar">
          <button type="button" className="btn ftoggle" aria-expanded={open} aria-controls="fpanel" onClick={() => setOpen(!open)}><Icon name="filter" /><span>Filters</span>{!!active.length && <span className="count">{active.length}</span>}</button>
          <div className="fpanel" id="fpanel">{filter("department", "Department")}{filter("type", "Type")}{filter("owner", "Author")}</div>
          <div className="libctl">
            <div className="libsort" hidden={hasQ}><Select id="lf-sort" filter label="Order" value={sort === "az" && active.length ? "" : sort} onChange={(v) => setSort(v as Sort)} options={sortOptions} /></div>
            <ViewSwitch list={list} hidden={hasQ} onChange={(l) => { setList(l); setCookie("sop-view", l ? "list" : "grid"); }} />
          </div>
        </div>
        <div className="fchips">{active.map(([k, t]) => <button key={k} type="button" className="fchip on" onClick={() => change({ [k]: NONE[k] })} aria-label={`Remove filter. ${t}`}><span>{t}</span><Icon name="close" size={14} /></button>)}{!!active.length && <button type="button" className="link fclear" onClick={clearAll}>Clear filters</button>}</div>
      </section>}
      <div className="reshead"><h2 id="libcount" ref={count} tabIndex={-1} aria-live="polite" aria-atomic="true">{countText}</h2></div>
      {typo && <p className="libcorr"><Icon name="info" /><span>Showing results for <b>{typo}</b>. <button type="button" className="link" onClick={() => setExact(true)}>Search for “{q.trim()}” instead</button></span></p>}
      {exact && found?.suggestion && !!shown.length && <p className="libcorr"><Icon name="info" /><span>Showing results for “{q.trim()}”, as typed. <button type="button" className="link" onClick={() => setExact(false)}>Show results for <b>{found.suggestion}</b></button></span></p>}
      <div>{body}</div>
    </>
  );
}

function ResultRow({ d, hit }: { d: DocMeta; hit: Hit }) {
  const { org, me } = useApp(), due = org.isOverdue(d) && org.canReview(me.id, d);
  return (
    <li className="li drow"><div className="r dtype"><TypeChip type={d.type} /></div><div className="dmain"><Link className="dtitle" href={`/sop/${d.slug}`}><Mark parts={hit.title} /></Link>
      <p className="dsum"><Mark parts={hit.snippet} /></p>
      <p className="dwhere"><span className="wtag">{WHERE[hit.where]}{!!hit.tags.length && `: ${hit.tags.map(tagWords).join(", ")}`}</span>
        {!!hit.sections.length && <span className="wsec">In {hit.sections.map((s, i) => <span key={s.id}>{i > 0 && ", "}<Link className="link" href={`/sop/${d.slug}#${s.id}`}>{s.title}</Link></span>)}{!!hit.more && ` and ${hit.more} more`}</span>}</p>
      <small className="dmeta">{org.deptName(d.deptId)} · Author: {org.name(d.ownerId)}{due ? <> <ReviewChip doc={d} /></> : ` · Published ${fmt(d.publishedAt)}`}</small></div></li>
  );
}
