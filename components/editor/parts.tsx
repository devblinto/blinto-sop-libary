"use client";
import Link from "next/link";
import { useMemo } from "react";
import type { Check } from "@/lib/checks";
import { fmt } from "@/lib/dates";
import { plural, titleOf } from "@/lib/text";
import type { DocType, Rev } from "@/lib/types";
import { useApp } from "../app-context";
import { Avatar, Chip, Icon, Msg, Sr, TypeChip } from "../ui";

type Shown = Pick<Rev, "title" | "deptId" | "ownerId" | "source" | "summary" | "state" | "publishedAt"> & { type: DocType };
/** The SOP as readers will see it. The HTML has to be without markers already (stripMarkers). */
export function SopPreview({ r, html, version }: { r: Shown; html: string; version: string }) {
  const { org } = useApp(), clean = useMemo(() => ({ __html: html }), [html]), title = titleOf(r), live = r.state === "published" || r.state === "superseded";
  return (
    <article className="epdoc" aria-label={`Preview of ${title}`}>
      <p className="epcrumb" aria-hidden="true"><span>Home</span><Icon name="chevright" size={12} /><span>{org.deptName(r.deptId) || "No department"}</span><Icon name="chevright" size={12} /><span>{title}</span></p>
      <h2 className="eptitle">{title}</h2>
      <p className="epmeta"><TypeChip type={r.type} /><span>Author: {org.name(r.ownerId)}</span><span>Version {version}</span><span>{live ? `Published ${fmt(r.publishedAt)}` : "Published date added when approved"}</span></p>
      {r.source === "update" && r.summary.trim() && <p className="epwhat"><b>What changed:</b> {r.summary.trim()}</p>}
      {clean.__html.trim() ? <div className="prose" onClickCapture={(e) => { if ((e.target as Element).closest("a")) e.preventDefault(); }} dangerouslySetInnerHTML={clean} /> : <div className="prose"><p className="epempty">Nothing written yet.</p></div>}
    </article>
  );
}

export const CheckList = ({ checks, here, onFix }: { checks: Check[]; here: string; onFix: (step: Check["step"]) => void }) =>
  !checks.length ? <Msg>Everything looks good.</Msg> : checks.map((c) => <Msg key={c.text} bad={c.kind === "error"}><Sr>{c.kind === "error" ? "Must fix: " : "Warning: "}</Sr>{c.text}{here !== c.step && <> <button type="button" className="link fixlink" onClick={() => onFix(c.step)}>Fix it</button></>}</Msg>);
export function ChecksCard({ checks, here, onFix, flash }: { checks: Check[]; here: string; onFix: (step: Check["step"]) => void; flash?: boolean }) {
  const e = checks.filter((c) => c.kind === "error").length, w = checks.length - e;
  return (
    <section className={flash ? "card echecks flash" : "card echecks"} aria-labelledby="ck-h"><header><h2 id="ck-h" tabIndex={-1}>Checks</h2><div className="right">{!!e && <Chip tone="bad">{plural(e, "to fix", "to fix")}</Chip>}{!!w && <Chip tone="warn">{plural(w, "warning")}</Chip>}</div></header>
      <div className="body"><div className="ecklist" aria-live="polite"><CheckList checks={checks} here={here} onFix={onFix} /></div></div></section>
  );
}

/** "Who will approve this", worked out from the same rules the server uses when it's sent. */
export function RouteCard({ r }: { r: Pick<Rev, "authorId" | "state" | "approverId"> }) {
  const { org, me } = useApp(), route = org.routeFor(r.authorId), back = r.state === "changes" && r.approverId && route.kind !== "direct" ? r.approverId : null, id = route.kind === "direct" ? me.id : (back ?? route.approverId), p = org.person(id);
  return (
    <section className="routecard" aria-labelledby="rc-h"><h3 id="rc-h">{route.kind === "direct" ? "Who publishes this" : "Who will approve this"}</h3>
      <ol className="routesteps" aria-label="Approval steps">
        <li><span className="rnum" aria-hidden="true">1</span><span className="rwho">{p && <span className="who"><Avatar {...p} /><span><b>{route.kind === "direct" ? "You" : p.name}</b><small>{org.isCEO(p.id) ? "CEO" : org.roleLabel(p.id, route.homeDeptId)}</small></span></span>}</span></li>
        <li><span className="rnum done" aria-hidden="true"><Icon name="done" size={14} /></span><span>Published</span></li>
      </ol>
      <p className="rcsent">{back ? `It goes back to ${org.name(back)}, who asked for the changes.` : org.routeSentence(route)}</p></section>
  );
}
export const DraftCrumb = ({ title }: { title: string }) => <nav className="crumb" aria-label="Breadcrumb"><Link href="/mine">My SOPs</Link><Icon name="chevright" size={14} /><b className="ed-crumbt">{title}</b></nav>;
