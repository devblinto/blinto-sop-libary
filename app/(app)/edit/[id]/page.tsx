import type { Metadata } from "next";
import Link from "next/link";
import { Done, ReadOnlyActions, StartOver } from "@/components/editor/draft-actions";
import { Editor } from "@/components/editor/open";
import { DraftCrumb, SopPreview } from "@/components/editor/parts";
import { Card, Crumb, Empty, Icon, LinkBtn, Msg, StateChip, View } from "@/components/ui";
import { rel } from "@/lib/dates";
import { headingsOf, stripMarkers } from "@/lib/html/clean";
import { describe, type ImportReport } from "@/lib/import";
import { isEditable, isPending } from "@/lib/labels";
import { bump, titleOf } from "@/lib/text";
import { viewer } from "@/server/auth";
import { docsNow } from "@/server/page-data";
import { checkContext, getHtml, getImport, getRev } from "@/server/queries";
import "@/server/dom";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string; review?: string }> };
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { db, org, me } = await viewer(), r = await getRev(db, (await params).id), q = await searchParams;
  if (!r || (r.state === "discarded" && r.authorId === me.id)) return { title: "Draft not found" };
  if (!org.canView(me.id, r)) return { title: "No access" };
  return { title: q.review ? `Import review: ${titleOf(r)}` : q.step === "done" ? titleOf(r) : `Edit: ${titleOf(r)}` };
}

export default async function EditPage({ params, searchParams }: Props) {
  const { db, org, me } = await viewer(), { id } = await params, q = await searchParams, r = await getRev(db, id);
  const links = (more?: React.ReactNode) => <p className="nflinks">{more}<Link className="link" href="/">Go to Home</Link></p>;
  if (!r || r.state === "discarded") return <View name="edit"><div className="nf"><h1>We can’t find that draft</h1><p>It may have been discarded, or the link may be wrong.</p>{links(<><Link className="link" href="/mine">Go to My SOPs</Link> </>)}</div></View>;

  const mine = r.authorId === me.id, title = titleOf(r), html = org.canView(me.id, r) ? await getHtml(db, id) : "", docs = await docsNow(), live = r.slug ? docs.find((d) => d.slug === r.slug) : null;
  const version = r.version ?? (live ? bump(live.version) : "1.0"), read = <div className="eread"><SopPreview r={{ title: r.title, type: r.type, deptId: r.deptId, ownerId: r.ownerId, source: r.source, summary: r.summary, state: r.state, publishedAt: r.publishedAt }} html={stripMarkers(html)} version={version} /></div>;

  if (!mine) {
    if (!html && !org.canView(me.id, r)) return <View name="edit"><div className="nf"><h1>You don’t have access to this draft</h1><p>Drafts are visible to their authors and approvers only.{live && " The published version is open to everyone."}</p>{links(live && <><Link className="link" href={`/sop/${r.slug}`}>Read the published version</Link> </>)}</div></View>;
    return (
      <View name="edit"><Crumb items={[["Home", "/"], [title]]} />
        <div className="head"><h1>{title}</h1><StateChip state={r.state} /><div className="right">{r.state !== "draft" && <LinkBtn variant={org.canAct(me.id, r) ? "pri" : undefined} href={`/review/${id}`}>{org.canAct(me.id, r) ? "Open the review" : "Open the review page"}</LinkBtn>}</div></div>
        <Msg className="enote-ro">Only {org.name(r.authorId)} can edit this {r.state === "draft" ? "draft" : "revision"}. You’re seeing it read-only.</Msg>{read}</View>
    );
  }

  if (q.review) {
    const report = (await getImport(db, id)) as ImportReport | null;
    if (!report) return <View name="edit"><DraftCrumb title={title} /><div className="head"><h1>{title}</h1></div><Empty title="There’s no import report for this draft" action={<LinkBtn variant="pri" href={`/edit/${id}`}>Open the editor</LinkBtn>}>It was started from a blank page.</Empty></View>;
    const d = describe(report), heads = headingsOf(html), actions = <>{isEditable(r.state) && <StartOver id={id} />}<LinkBtn variant="pri" href={`/edit/${id}`}>Continue to the editor</LinkBtn></>;
    return (
      <View name="edit"><DraftCrumb title={title} />
        <div className="head"><div><h1>{title}</h1><p>{report.source === "paste" ? "We tidied what you pasted. Here’s exactly what changed." : `We converted “${r.fileName}”. Here’s exactly what changed.`}</p></div><div className="right">{actions}</div></div>
        <div className="grid g-review"><div className="stack">
          <Card title="What we kept"><div className="body rvrow"><span className="tile ok"><Icon name="done" /></span><p>{d.kept}.{(report.titleFrom === "heading" || report.titleFrom === "front-matter") && ` The title is “${report.title}”.`}</p></div></Card>
          {!!d.removed.length && <Card title="Removed: this library is text only"><ul className="rvlist">{d.removed.map((x) => <li key={x.label}><Icon name="warning" /><span>{x.text}</span></li>)}</ul></Card>}
          {!!d.changed.length && <Card title="Changed"><ul className="rvlist rvchg">{d.changed.map((t) => <li key={t}><Icon name="info" /><span>{t}</span></li>)}</ul></Card>}
          {d.formatting && <Card title="Formatting removed, text kept"><p className="body rvtext">{d.formatting}</p></Card>}
          {d.long && <Msg>{d.long}</Msg>}{d.notImported && <p className="rvnote">{d.notImported}</p>}
        </div><div className="stack"><Card title="Outline">{heads.length ? <ol className="rvoutline">{heads.map((h) => <li key={h.id} className={`l${h.level}`}>{h.text}</li>)}</ol> : <p className="body rvtext">No headings yet. You can add them in the editor.</p>}</Card></div></div>
        <div className="estepnav">{actions}</div></View>
    );
  }

  if (isEditable(r.state)) {
    const [context, report] = await Promise.all([checkContext(db, org, r), getImport(db, id)]);
    return <View name="edit"><Editor key={id} rev={r} html={html} context={context} sops={docs.map((d) => ({ slug: d.slug, title: d.title }))} liveVersion={live?.version ?? null} imported={report && !r.thread.length ? describe(report as unknown as ImportReport) : null} /></View>;
  }
  if (q.step === "done" && (isPending(r.state) || r.state === "published")) return <View name="edit"><DraftCrumb title={title} /><Done r={r} /></View>;

  const why = r.decision?.action === "reject" ? r.decision : null;
  return (
    <View name="edit"><DraftCrumb title={title} />
      <div className="head"><h1>{title}</h1><StateChip state={r.state} /><div className="right"><ReadOnlyActions id={id} title={title} state={r.state} slug={r.slug} approver={org.name(r.approverId)} /></div></div>
      <Msg className="enote-ro">{isPending(r.state) ? `This is with ${org.name(r.approverId)} for approval, sent ${rel(r.submittedAt, org.today, true)}. You can’t edit it while it’s in review. To change something, withdraw it first.`
        : r.state === "rejected" ? <><b>{org.name(why?.by)} didn’t approve this.</b>{why?.comment && ` “${why.comment}”`}</> : `This version is ${r.state === "published" ? "published" : "an older version"}. To change it, propose an update from the SOP page.`}</Msg>{read}</View>
  );
}
