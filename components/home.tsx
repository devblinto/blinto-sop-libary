"use client";
import Link from "next/link";
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { rel } from "@/lib/dates";
import { isRecentUpdate, query } from "@/lib/docs";
import { ALL, RECENT_DAYS } from "@/lib/labels";
import { plural } from "@/lib/text";
import type { DocMeta } from "@/lib/types";
import { useApp } from "./app-context";
import { DocGrid, DocList } from "./doc-list";
import { setCookie } from "./shell";
import { Card, Chip, Icon, LinkBtn, Sr, cx } from "./ui";
import { ViewSwitch } from "./view-switch";

const SHOW = 6, RECENT = 6, RECENT_MIN = 3, RECENT_MAX = 10;
type Counts = { waiting: number; submitted: number; drafts: number };

/** What needs me, where documents are, and what changed. */
export function Home({ docs, counts, list: startList, hello }: { docs: DocMeta[]; counts: Counts; list: boolean; hello: string }) {
  const { org, me } = useApp(), [list, setList] = useState(startList), cols = useRef<HTMLDivElement>(null);
  const mine = org.deptsOf(me.id), inMine = (id: string) => mine.some((m) => m.id === id), owns = docs.filter((d) => org.canReview(me.id, d));

  /* Wide pages: show as many recent updates as fit beside the documents, so neither column ends far above the other. */
  useLayoutEffect(() => {
    const box = cols.current, main = box?.querySelector<HTMLElement>(".hm-main"), side = box?.querySelector<HTMLElement>(".hm-side");
    if (!box || !main || !side) return;
    let was = "";
    const balance = () => {
      const size = `${main.offsetWidth}x${main.offsetHeight}`;
      if (size === was) return;
      const rows = [...box.querySelectorAll<HTMLElement>("[data-recent] > li")], two = getComputedStyle(box).gridTemplateColumns.trim().split(/\s+/).length > 1;
      rows.forEach((li, i) => { li.hidden = i >= (two ? RECENT_MIN : RECENT); });
      if (two) {
        box.classList.add("hm-measuring");
        for (const li of rows.slice(RECENT_MIN)) {
          li.hidden = false;
          if (side.offsetHeight > main.offsetHeight + li.offsetHeight / 2) { li.hidden = true; break; }
        }
        box.classList.remove("hm-measuring");
      }
      was = `${main.offsetWidth}x${main.offsetHeight}`;
    };
    balance();
    const ro = new ResizeObserver(balance);
    ro.observe(main);
    return () => ro.disconnect();
  }, [list, docs]);

  const cards: [label: string, n: number, href: string, tone: string][] = [
    org.isApprover(me.id) ? ["Waiting for approval", counts.waiting, "/approvals", "review"] : ["Submitted", counts.submitted, "/mine?status=submitted", "review"],
    ["Drafts & revisions", counts.drafts, "/mine?status=draft,revision", "progress"],
    ...(owns.length ? [["Review due", owns.filter(org.reviewSoon).length, "/library?review=due", "due"] as [string, number, string, string]] : []),
    [`Updated in the last ${RECENT_DAYS} days`, docs.filter((d) => isRecentUpdate(d, org.today)).length, `/library?updated=${RECENT_DAYS}&sort=updated`, "complete"],
  ];
  // Each document shows once: under the department that owns it, or else the first of theirs it also applies to.
  const alsoFor = (d: DocMeta) => (inMine(d.deptId) ? undefined : mine.find((m) => d.support.includes(m.id))?.id);
  const forAll = docs.filter((d) => !inMine(d.deptId) && !alsoFor(d) && d.support.includes(ALL));
  const group = (title: string, rows: DocMeta[], href: string, sr: string, others: boolean, none?: ReactNode, n = rows.length) => (
    <section className="hsec" aria-label={title}>
      <header className="hsec-h"><h3>{title} <span className="hsec-n">{!!rows.length && plural(n, "SOP")}</span></h3>
        {!!rows.length && <div className="hsec-tools"><Link className="link showall" href={href}>See all<Sr> {plural(n, "SOP")} {sr}</Sr></Link></div>}</header>
      {!rows.length ? none : list ? <div className="liblist hm-list"><DocList docs={rows.slice(0, SHOW)} rich updated ownedBy={others} /></div> : <div className="hm-grid"><DocGrid docs={rows.slice(0, SHOW)} rich updated ownedBy={others} /></div>}
    </section>
  );
  const own = mine.length ? mine : [{ id: "", name: "Your department" }], place = (id: string) => (inMine(id) ? mine.findIndex((m) => m.id === id) : mine.length), recent = [...docs].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.title.localeCompare(b.title)).slice(0, RECENT_MAX);
  const depts = [...org.depts].sort((a, b) => place(a.id) - place(b.id) || a.name.localeCompare(b.name));

  return (
    <>
      <div className="head hm-head"><div><h1>{hello}, {me.name}</h1></div></div>
      <section className="hm-over" aria-label="Overview"><ul className={`hm-stats n${cards.length}`}>{cards.map(([label, n, href, tone]) => (
        <li key={label}><Link className={cx("hm-stat", !n && "zero")} href={href} aria-label={`${label}: ${n}`}><span className="hm-stat-h"><span className={`hm-dot t-${n ? tone : "none"}`} />{label}</span><b className="hm-stat-n">{n}</b><span className="hm-go"><Icon name="arrowright" /></span></Link></li>
      ))}</ul></section>
      <div className="hm-cols" ref={cols}>
        <div className="hm-main"><section className="card hm-docs" aria-labelledby="hm-docs-h">
          <header><h2 id="hm-docs-h">Documents</h2><div className="right"><ViewSwitch list={list} onChange={(l) => { setList(l); setCookie("sop-view", l ? "list" : "grid"); }} /></div></header>
          <div>
            {own.map(({ id, name }, i) => {
              const rows = docs.filter((d) => d.deptId === id);
              return (!i || !!rows.length) && <Fragment key={id}>{group(name, rows, "/library" + query({ department: name }), `from ${name}`, false,
                <div className="ts-empty"><b>{name} doesn't have any documents yet</b><LinkBtn variant="pri sm" icon="plus" href="/new?type=sop">Create an SOP</LinkBtn></div>)}</Fragment>;
            })}
            {mine.map(({ id, name }) => {
              const rows = docs.filter((d) => alsoFor(d) === id);
              return !!rows.length && <Fragment key={id}>{group(`Also applies to ${name}`, rows, "/library" + query({ department: name, supported: "only" }), `that also apply to ${name}`, true, undefined, docs.filter((d) => d.deptId !== id && d.support.includes(id)).length)}</Fragment>;
            })}
            {!!forAll.length && group("For all departments", forAll, "/library?department=All+departments", "for all departments", true)}
          </div>
        </section></div>
        <div className="hm-side">
          <Card title="Recently updated" className="hm-card hm-recent" right={!!docs.length && <Link className="link" href="/library?sort=updated">View all updates</Link>}>
            {recent.length ? <div data-recent-box><RecentList docs={recent} /></div> : <p className="body help">Nothing published yet. New and updated SOPs show here.</p>}
          </Card>
          <Card title="Browse by department" className="hm-card" right={<Link className="link" href="/library">All {plural(docs.length, "document")}</Link>}>
            <ul className="hm-depts">{depts.map((d) => {
              const n = docs.filter((x) => x.deptId === d.id).length, inner = <><span className="hm-dept-n"><b>{d.name}</b></span><span className="hm-dept-c">{n ? plural(n, "document") : "No documents yet"}</span></>;
              return <li key={d.id}>{n ? <Link className={cx("hm-dept", inMine(d.id) && "mine")} href={"/library" + query({ department: d.name })}>{inner}</Link> : <span className={cx("hm-dept off", inMine(d.id) && "mine")}>{inner}</span>}</li>;
            })}</ul>
          </Card>
        </div>
      </div>
    </>
  );
}

/** Newest first. A new document says New, an update says which version it became and what changed. */
function RecentList({ docs }: { docs: DocMeta[] }) {
  const { org } = useApp();
  return (
    <div data-recent-wrap ref={(el) => { el?.querySelector(".doclist")?.setAttribute("data-recent", ""); }}>
      <DocList docs={docs} summary={(d) => d.updated && d.summary ? <p className="dsum">{d.summary}</p> : null}
        meta={(d) => <>
          {d.updated ? <span>Updated to {d.version}</span> : <><Chip tone="ok">New</Chip>{d.version !== "1.0" && <span>Version {d.version}</span>}</>}<span>{org.deptName(d.deptId)}</span><span>{rel(d.publishedAt, org.today)}</span>
          {d.updated && <Link className="link hm-chg" href={`/sop/${d.slug}/changes`}>What changed<Sr> in {d.title}</Sr></Link>}
        </>} />
    </div>
  );
}
