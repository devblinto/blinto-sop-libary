"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { fmt } from "@/lib/dates";
import { docDate } from "@/lib/docs";
import type { DocMeta } from "@/lib/types";
import { useApp } from "./app-context";
import { DocMenu } from "./doc-actions";
import { Chip, TypeChip } from "./ui";

type Opts = {
  /** Home: aligned columns and the More actions menu. */
  rich?: boolean;
  /** Names the department on each row. */
  ownedBy?: boolean;
  /** "Updated" instead of "Published" for documents with an older version. */
  updated?: boolean;
  /** Shows when a review is due, to the people it belongs to. */
  review?: boolean;
  noSummary?: boolean;
  meta?: (d: DocMeta) => ReactNode;
  summary?: (d: DocMeta) => ReactNode;
};

/** "Review overdue", or when it's due. Only the author and the line manager see it. */
export function ReviewChip({ doc, soon }: { doc: DocMeta; soon?: boolean }) {
  const { org, me } = useApp();
  if (!org.canReview(me.id, doc)) return null;
  if (org.isOverdue(doc)) return <Chip tone="warn">Review overdue</Chip>;
  return soon && org.reviewSoon(doc) ? <Chip tone="warn">Review due {fmt(org.reviewDue(doc), { day: "numeric", month: "short" })}</Chip> : null;
}
const useOverdue = () => { const { org, me } = useApp(); return (d: DocMeta) => org.isOverdue(d) && org.canReview(me.id, d); };

export function DocList({ docs, ...o }: { docs: DocMeta[] } & Opts) {
  const { org } = useApp(), overdue = useOverdue();
  return (
    <ul className="doclist">
      {docs.map((d) => o.rich ? (
        <li key={d.slug} className="li drow rrow"><div className="r dtype"><TypeChip type={d.type} /></div>
          <div className="dmain"><Link className="dtitle" href={`/sop/${d.slug}`}>{d.title}</Link><p className="dsum">{d.excerpt}</p>
            <div className="dcells"><span className="dcell">Author: {org.name(d.ownerId)}{o.ownedBy && <span className="dsub">{org.deptName(d.deptId)}</span>}</span><span className="dcell ddate">{docDate(d, o.updated)}</span></div></div>
          <DocMenu doc={d} /></li>
      ) : (
        <li key={d.slug} className="li drow"><div className="r dtype"><TypeChip type={d.type} /></div>
          <div className="dmain"><Link className="dtitle" href={`/sop/${d.slug}`}>{d.title}</Link>{o.summary ? o.summary(d) : !o.noSummary && <p className="dsum">{d.excerpt}</p>}
            <small className="dmeta">{o.meta ? o.meta(d) : <>Author: {org.name(d.ownerId)}{o.ownedBy && ` · ${org.deptName(d.deptId)}`}{!overdue(d) && ` · ${docDate(d, o.updated)}`}</>} <ReviewChip doc={d} soon={o.review} /></small></div></li>
      ))}
    </ul>
  );
}
/** SOP tiles. The title link covers the whole tile, so it's one tap target and one focus stop. */
export function DocGrid({ docs, ...o }: { docs: DocMeta[] } & Opts) {
  const { org } = useApp(), overdue = useOverdue();
  return (
    <ul className="sopgrid-tiles">
      {docs.map((d) => (
        <li key={d.slug} className={o.rich ? "tsop rtile" : "tsop"}>
          <div className="ts-top"><TypeChip type={d.type} />{!o.rich && <ReviewChip doc={d} soon={o.review} />}</div>
          <Link className="ts-title" href={`/sop/${d.slug}`}>{d.title}</Link><p className="ts-sum">{d.excerpt}</p>
          <div className="ts-meta"><span>Author: {org.name(d.ownerId)}</span>{o.ownedBy && <span>{org.deptName(d.deptId)}</span>}{(o.rich || !overdue(d)) && <span className="ddate">{docDate(d, o.updated)}</span>}</div>
          {o.rich && <DocMenu doc={d} />}
        </li>
      ))}
    </ul>
  );
}
