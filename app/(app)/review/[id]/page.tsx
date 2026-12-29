import type { Metadata } from "next";
import { Review } from "@/components/review-client";
import { Blocked, Chip, Crumb, LinkBtn, Msg, View, Who } from "@/components/ui";
import { fmt, rel } from "@/lib/dates";
import { diffHTML } from "@/lib/html/diff";
import { headingsOf } from "@/lib/html/clean";
import { TYPES, isPending } from "@/lib/labels";
import type { Org } from "@/lib/org";
import { bump, titleOf } from "@/lib/text";
import type { Rev } from "@/lib/types";
import { viewer } from "@/server/auth";
import { docsNow } from "@/server/page-data";
import { getHtml, getRev } from "@/server/queries";
import { withoutRelated } from "@/server/reader";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { db, org, me } = await viewer(), r = await getRev(db, (await params).id);
  return { title: r && org.canView(me.id, r) ? `Review ${titleOf(r)}` : "Review" };
}
const SOURCE = { paste: "Pasted from a document", upload: "Uploaded file", blank: "Started from a blank page", update: "Update to a published SOP" };
const fields = (org: Org): [string, (r: Rev) => string][] => [
  ["Title", titleOf], ["Type", (r) => TYPES[r.type]], ["Owning department", (r) => org.deptName(r.deptId) || "Not set"],
  ["Also applies to", (r) => r.support.map((s) => org.deptName(s)).filter(Boolean).join(", ") || "None"], ["Tags", (r) => r.tags.join(", ") || "None"], ["Author", (r) => org.name(r.ownerId)],
];

/** Why this person can't decide, in plain words. */
function whyNot(org: Org, r: Rev, me: string) {
  const d = r.decision, who = d ? (d.by === me ? "You" : org.name(d.by)) : "", said = d?.comment ? ` “${d.comment}”` : "";
  if (isPending(r.state)) return r.authorId === me ? "" : `It's waiting for ${org.name(r.approverId)} (${org.roleLabel(r.approverId!, r.homeDeptId)}).${org.isCEO(me) && r.state === "pending-lm" ? " If it waits 3 working days, you can approve it on their behalf." : ""}`;
  if (r.state === "published" || r.state === "superseded") return `Already decided. ${r.reason === "ceo-author" ? `${org.name(r.addedBy ?? r.authorId)} published it without a second approval` : d ? `Approved by ${org.name(d.by)}` : "Approved"} and published as version ${r.version} on ${fmt(r.publishedAt)}. Nothing more to do.`;
  if (r.state === "rejected") return `Already decided. ${who} rejected this on ${fmt(d?.at)}.${said}`;
  if (r.state === "changes") return `${who} asked for changes on ${fmt(d?.at)}.${said} It comes back for approval when ${r.authorId === me ? "you send" : `${org.name(r.authorId)} sends`} it again.`;
  if (r.state === "discarded") return "This draft was discarded.";
  return r.thread.some((t) => t.kind === "withdraw") ? `${org.name(r.authorId)} withdrew this from review. It's a draft again.` : "This is a draft. It hasn't been sent for approval.";
}

export default async function ReviewPage({ params, searchParams }: Props) {
  const { db, org, me } = await viewer(), { id } = await params, { tab } = await searchParams, r = await getRev(db, id);
  const up: [string, string] = r?.authorId === me.id ? ["My SOPs", "/mine"] : org.isApprover(me.id) ? ["Approvals", "/approvals"] : ["Home", "/"];
  if (!r) return <View name="review"><Blocked title="We can't find that SOP" crumb={<Crumb items={[up, ["Not found"]]} />} action={<LinkBtn href={up[1]}>Go to {up[0]}</LinkBtn>}>It may have been discarded, or the link may be wrong.</Blocked></View>;
  if (!org.canView(me.id, r)) {
    const live = r.slug && (await docsNow()).some((d) => d.slug === r.slug);
    return <View name="review"><Blocked title="You don't have access to this SOP" crumb={<Crumb items={[up, ["No access"]]} />} action={live ? <LinkBtn variant="pri" href={`/sop/${r.slug}`}>Read the published version</LinkBtn> : <LinkBtn href="/">Go to Home</LinkBtn>}>Drafts and SOPs in review are visible to their authors and approvers only.</Blocked></View>;
  }
  const base = r.baseId ? await getRev(db, r.baseId) : null, [html, before] = await Promise.all([getHtml(db, id), base ? getHtml(db, base.id) : ""]), F = fields(org), title = titleOf(r), author = org.person(r.authorId);
  const as = org.actingAs(me.id, r), mine = r.authorId === me.id, why = as ? "" : whyNot(org, r, me.id);

  // The change log: what was added, edited or removed, by section, and any details that changed.
  const d = base ? diffHTML(before, html) : null, log: [string, string][] = [];
  if (base && d) {
    const was = headingsOf(before), now = headingsOf(html), name = new Map([...was, ...now].map((h) => [h.id, h.text]));
    for (const s of d.sections) log.push([!was.some((h) => h.id === s) ? "Added" : !now.some((h) => h.id === s) ? "Removed" : "Edited", name.get(s) || "Untitled section"]);
    if (!d.sections.length && (d.added || d.removed || d.changed)) log.push(["Edited", "Opening text"]);
    for (const [k, f] of F) if (f(base) !== f(r)) log.push(["Details", `${k}: ${f(base)} to ${f(r)}`]);
  }
  const details = (
    <div className="tw"><table className="wf-table rv-dtable"><caption className="sr">SOP details{base && ", compared with the live version"}</caption><tbody>
      {F.map(([k, f]) => { const chg = !!base && f(base) !== f(r); return <tr key={k} className={chg ? "chg" : undefined}><th scope="row">{k}</th><td>{f(r)}{chg && <> <Chip tone="warn">Changed</Chip><small>Live version: {f(base)}</small></>}</td></tr>; })}
      <tr><th scope="row">Where it came from</th><td>{SOURCE[r.source]}{r.fileName && `: ${r.fileName}`}</td></tr></tbody></table></div>
  );
  return (
    <View name="review"><Crumb items={[up, [title]]} />
      <div className="head rv-head"><h1>{title}</h1><div className="rv-chips"><Chip tone="type">{base ? `Changes to version ${base.version}` : "New SOP"}</Chip></div></div>
      <div className="rv-meta"><Who person={author} sub={`${org.roleLabel(r.authorId)}, ${author ? org.placeLabel(author) : ""}`} /></div>
      {why && <div className="rv-notice"><Msg>{why}</Msg></div>}
      <Review r={{ id, seen: r.submittedAt ?? "", title, isUpdate: !!base, author: org.name(r.authorId), approver: org.name(r.approverId), homeDept: org.deptName(r.homeDeptId), state: r.state, waited: org.waitingDays(r), next: r.slug && base ? bump(base.version!) : "1.0", now: base?.version ?? null }}
        as={as} mine={mine} tab={tab === "details" ? "details" : "text"} details={details} html={withoutRelated(d ? d.html : html) || "<p>This SOP is empty.</p>"}
        log={log.length ? { items: log, version: base!.version!, live: base!.state === "published", marks: !!d && !!(d.added || d.removed || d.changed) } : null} sent={r.submittedAt ? rel(r.submittedAt, org.today, true) : ""} /></View>
  );
}
