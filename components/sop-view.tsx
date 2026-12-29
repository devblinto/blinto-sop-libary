import Link from "next/link";
import { fmt } from "@/lib/dates";
import { query, tagWords } from "@/lib/docs";
import type { Org } from "@/lib/org";
import type { Rev } from "@/lib/types";
import { viewer } from "@/server/auth";
import { docsNow } from "@/server/page-data";
import { getHtml, openRev } from "@/server/queries";
import { opensWith, readerDoc } from "@/server/reader";
import { search } from "@/server/search";
import { sopVersions } from "@/server/sop";
import { SearchBox } from "./not-found";
import { SopActions, SopBody, SopReport } from "./sop-client";
import { SopCrumb } from "./sop-crumb";
import { Chip, Msg, Sr, TypeChip, View, cx } from "./ui";
import { TYPES, isEditable, isPending } from "@/lib/labels";

export async function sopTitle(slug: string, version?: string) {
  await viewer();
  const { versions, current } = await sopVersions(slug);
  if (!current) return "SOP not found";
  if (!version || version === current.version) return current.title;
  const r = versions.find((v) => v.version === version);
  return r ? `${r.title} (version ${r.version})` : "Version not found";
}
export const versionHref = (r: Rev, current: Rev) => (r.id === current.id ? `/sop/${current.slug}` : `/sop/${current.slug}/v/${r.version}`);
export const compareHref = (from: Rev, to: Rev) => `/sop/${to.slug}/changes` + query({ from: from.version, to: to.version });
/** "Approved by Jubaer Hossen Siam (CEO)". */
export function approvedBy(org: Org, r: Rev) {
  if (r.reason === "ceo-author") return "Published by the CEO without a second approval";
  const d = r.decision;
  if (d?.action !== "approve") return "Approval not recorded";
  const role = org.isCEO(d.by) ? "CEO" : org.isLead(d.by) ? "Line manager" : "";
  return `Approved by ${org.name(d.by)}${role && ` (${role})`}${d.behalf ? `, on behalf of ${org.name(d.behalf)}` : ""}`;
}

export async function SopMissing({ slug }: { slug: string }) {
  const { db, org, me } = await viewer(), words = tagWords(decodeURIComponent(slug)).slice(0, 80);
  const like = (await search(db, await docsNow(), words, { depts: org.deptsOf(me.id) })).hits.filter((h) => h.where === "title" || h.where === "tags").slice(0, 5);
  return (
    <View name="sop"><div className="nf rdnf"><h1>We can't find that SOP</h1><p>There's no SOP at this address. It may have been renamed, or the link may be wrong.</p><SearchBox start={words} />
      {!!like.length && <section className="nfsug" aria-labelledby="nfsh"><h2 id="nfsh">Were you looking for one of these?</h2><ul>{like.map((h) => <li key={h.slug}><Link href={`/sop/${h.slug}`}>{h.title.join("")}</Link><small>{TYPES[h.type]}, {org.deptName(h.deptId)}</small></li>)}</ul></section>}
      <p className="nflinks"><Link className="link" href="/">Go to Home</Link> <Link className="link" href="/library">Browse the library</Link></p></div></View>
  );
}

export async function SopView({ slug, version }: { slug: string; version?: string }) {
  const { db, org, me } = await viewer(), { versions, current } = await sopVersions(slug);
  if (!current) return <SopMissing slug={slug} />;
  const r = version ? versions.find((v) => v.version === version) : current, dept = org.deptName(current.deptId), base = { slug: current.slug!, title: current.title, dept };
  if (!r) return (
    <View name="sop"><SopCrumb {...base} tail={`Version ${version}`} /><div className="nf rdnf"><h1>There's no version {version} of this SOP</h1><p>{current.title} is on version {current.version}. Older versions are listed in its history.</p>
      <p className="nflinks"><Link className="link" href={`/sop/${current.slug}`}>Read the current version</Link> <Link className="link" href={`/sop/${current.slug}/history`}>Version history</Link></p></div></View>
  );
  const old = r.id !== current.id, [html, open] = await Promise.all([getHtml(db, r.id), old ? null : openRev(db, current.slug!)]);
  const doc = readerDoc(html), toc = doc.heads.filter((h) => h.level <= 3), hasToc = toc.length >= 2;
  const before = versions.find((v) => v.id === r.baseId) ?? null, next = old ? versions[versions.indexOf(r) - 1] : null, mine = open?.authorId === me.id;
  const target = { slug: current.slug!, title: current.title, deptId: current.deptId!, ownerId: current.ownerId, version: current.version! };
  const overdue = !old && org.canReview(me.id, target) && org.isOverdue({ publishedAt: current.publishedAt!, type: current.type });

  let note = "";
  if (open && mine) note = isEditable(open.state) ? `You're updating this SOP. Readers still see version ${r.version} until your update is approved.` : `Your update is in review (since ${fmt(open.submittedAt)}). Readers still see version ${r.version} until it's approved.`;
  else if (open) note = isPending(open.state) ? `An update to this SOP is in review (since ${fmt(open.submittedAt)}).` : `${org.name(open.authorId)} is updating this SOP (since ${fmt(open.createdAt)}).`;

  const shown = versions.slice(0, 3);
  if (!shown.includes(r)) shown.push(r);
  const support = r.support.map((s) => org.deptName(s)).filter(Boolean);
  return (
    <View name="sop">
      <SopCrumb {...base} tail={old ? `Version ${r.version}` : undefined} />
      <SopBody html={doc.html || "<p>This SOP has no text yet.</p>"} toc={hasToc ? toc : []} ticksKey={`sop-ticks:${current.slug}:${r.version}`} path={versionHref(r, current)} old={old ? r.version : null}
        head={<header className="sophead">
          {old && next && <p className="oldline"><Chip tone="warn">Older version</Chip><span>Replaced by {next.id !== current.id ? <Link className="link" href={versionHref(next, current)}>version {next.version}</Link> : `version ${next.version}`} on {fmt(next.publishedAt)}.{next.id !== current.id && ` The current version is ${current.version}.`}</span></p>}
          <h1 id="soptitle">{r.title}</h1>
          {!opensWith(html, r.excerpt) && <p className="sopsum">{r.excerpt}</p>}
          <div className="metawrap"><ul className="metaline" aria-label="About this SOP">
            <li><span><TypeChip type={r.type} /></span></li><li><span>Author: <b>{org.name(r.ownerId)}</b></span></li>
            <li><span><Link className="metav" href={`/sop/${current.slug}/history`}>Version {r.version}<Sr>: version history</Sr></Link></span></li><li><span>Published {fmt(r.publishedAt)}</span></li>
            {overdue && <li><span><Chip tone="warn">Review overdue</Chip></span></li>}
          </ul></div>
          <SopActions doc={target} revId={r.id} old={old} version={r.version!} changes={before ? compareHref(before, r) : null} compare={old ? compareHref(r, current) : null} canUpdate={!old && org.canUpdate(me.id, current)}
            mine={mine && open ? (isEditable(open.state) ? `/edit/${open.id}` : "/mine") : null} mineEditable={!!mine && !!open && isEditable(open.state)} />
          {note && <div className="opennote"><Msg>{note}</Msg></div>}
        </header>}
        foot={<footer className="sopfoot">
          <section className="sopver" aria-labelledby="sopverh"><div className="sopver-h"><h2 id="sopverh">Version history</h2>{versions.length > 1 && <Link className="link" href={`/sop/${current.slug}/history`}>See all {versions.length} versions</Link>}</div>
            <ol className="verlist">{shown.map((v, i) => {
              const here = v.id === r.id, from = here && versions.find((x) => x.id === v.baseId);
              return (
                <li key={v.id} className={cx("ver", here && "here", i > 0 && versions.indexOf(v) - versions.indexOf(shown[i - 1]) > 1 && "gap")}>
                  <p className="ver-h"><Link className="ver-v" href={versionHref(v, current)} aria-current={here ? "page" : undefined}>Version {v.version}</Link>{v.id === current.id ? <Chip tone="ok">Current</Chip> : here && <Chip tone="warn">You’re reading this</Chip>}</p>
                  <p className="ver-meta">{fmt(v.publishedAt)}<span aria-hidden="true"> · </span><Sr>, </Sr>{org.name(v.authorId)}</p>
                  {v.summary && <p className="ver-sum">{v.summary}</p>}
                  {from && <Link className="link ver-chg" href={compareHref(from, v)}>See what changed in version {v.version}</Link>}
                </li>
              );
            })}</ol></section>
          <dl className="sopfacts">
            <div><dt>Filed under</dt><dd><Link className="link" href={"/library" + query({ department: org.deptName(r.deptId) })}>{org.deptName(r.deptId)}</Link></dd></div>
            {!!support.length && <div><dt>Also applies to</dt><dd>{support.join(", ")}</dd></div>}
            {!!r.tags.length && <div><dt>Tags</dt><dd><span className="tags">{r.tags.map((t) => <Link key={t} className="tagchip fchip" href={"/library" + query({ q: tagWords(t) })} aria-label={`Search the library for ${tagWords(t)}`}>{tagWords(t)}</Link>)}</span></dd></div>}
          </dl>
          <section className="sopreport" aria-labelledby="sopreph"><div><h2 id="sopreph">Something wrong or unclear?</h2><p>Tell {org.person(current.ownerId)?.active ? org.name(current.ownerId) : "the people who look after this SOP"}. They'll get a notice in the library.</p></div><SopReport doc={target} /></section>
        </footer>} />
    </View>
  );
}
