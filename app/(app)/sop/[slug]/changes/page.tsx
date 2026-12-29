import type { Metadata } from "next";
import { ChangesNav, ComparePicker } from "@/components/changes-client";
import { SopCrumb } from "@/components/sop-crumb";
import { SopMissing, approvedBy, sopTitle } from "@/components/sop-view";
import { Empty, LinkBtn, Msg, View } from "@/components/ui";
import { fmt } from "@/lib/dates";
import { diffSummary } from "@/lib/html/diff";
import { TYPES } from "@/lib/labels";
import type { Org } from "@/lib/org";
import { byVersion } from "@/lib/text";
import type { Rev } from "@/lib/types";
import { viewer } from "@/server/auth";
import { changesBetween } from "@/server/changes";
import { getHtml } from "@/server/queries";
import { sopVersions } from "@/server/sop";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ from?: string; to?: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: `What changed: ${await sopTitle((await params).slug)}` }; }

function detailChanges(org: Org, a: Rev, b: Rev) {
  const out: string[] = [], names = (r: Rev) => r.support.map((s) => org.deptName(s)).filter(Boolean).join(", ") || "none";
  if (a.title !== b.title) out.push(`Title: “${a.title}” to “${b.title}”`);
  if (a.type !== b.type) out.push(`Type: ${TYPES[a.type]} to ${TYPES[b.type]}`);
  if (a.deptId !== b.deptId) out.push(`Owning department: ${org.deptName(a.deptId)} to ${org.deptName(b.deptId)}`);
  const add = b.tags.filter((t) => !a.tags.includes(t)), rem = a.tags.filter((t) => !b.tags.includes(t));
  if (add.length || rem.length) out.push(`Tags: ${[add.length && `added ${add.join(", ")}`, rem.length && `removed ${rem.join(", ")}`].filter(Boolean).join("; ")}`);
  if (names(a) !== names(b)) out.push(`Also applies to: ${names(a)} to ${names(b)}`);
  return out;
}
export default async function ChangesPage({ params, searchParams }: Props) {
  const { slug } = await params, q = await searchParams, { db, org } = await viewer(), { versions: vs, current } = await sopVersions(slug);
  if (!current) return <SopMissing slug={slug} />;
  const head = <><SopCrumb slug={current.slug!} title={current.title} dept={org.deptName(current.deptId)} tail="What changed" /><div className="head"><h1>What changed</h1></div></>;
  if (vs.length < 2) return <View name="changes">{head}<div className="card"><Empty title="Nothing to compare yet" action={<LinkBtn href={`/sop/${current.slug}`}>Back to the SOP</LinkBtn>}>{current.title} has one published version, so there's nothing to compare. When an update is published, its changes show here.</Empty></div></View>;

  let to = vs.find((v) => v.version === q.to) ?? vs[0], from = vs.find((v) => v.version === q.from) ?? vs.find((v) => v.id === to.baseId) ?? vs[vs.indexOf(to) + 1] ?? vs[1];
  if (byVersion(from.version!, to.version!) > 0) [from, to] = [to, from];
  const picker = <ComparePicker key={`${from.version}-${to.version}`} slug={current.slug!} from={from.version!} to={to.version!} options={vs.map((v) => ({ value: v.version!, label: `Version ${v.version}, ${fmt(v.publishedAt)}${v.id === current.id ? " (current)" : ""}` }))} />;
  if (from.id === to.id) return <View name="changes">{head}{picker}<Msg bad>Choose two different versions to compare.</Msg></View>;

  const [a, b] = await Promise.all([getHtml(db, from.id), getHtml(db, to.id)]), d = changesBetween(a, b), details = detailChanges(org, from, to);
  return (
    <View name="changes">{head}{picker}
      <div className="chggrid">
        <aside className="chgside" aria-label="Summary of changes"><section className="card chgsum"><div className="body">
          <p className="chgintro">Version {from.version} ({fmt(from.publishedAt)}) compared with version {to.version} ({fmt(to.publishedAt)}).</p>
          <p className="chgcount"><b>{diffSummary(d)}</b></p>
          {to.summary && <p className="chgnote"><span>{to.baseId === from.id ? "Change note" : "Note"} for version {to.version}</span>{to.summary}</p>}
          <p className="chgwho">{org.name(to.authorId)}. {approvedBy(org, to)}{to.decision && `, ${fmt(to.decision.at)}`}.</p>
          {!!details.length && <><h2 className="chgh">Details</h2><ul className="chgmeta">{details.map((m) => <li key={m}>{m}</li>)}</ul></>}
          <h2 className="chgh">Changed sections</h2>
          {d.list.length ? <ol className="chgsecs">{d.list.map((s) => <li key={s.first}><a href={`#${s.first}`} data-change={s.first}>{s.title}</a><small>{[s.add && `${s.add} added`, s.del && `${s.del} removed`, s.chg && `${s.chg} edited`].filter(Boolean).join(", ")}</small></li>)}</ol> : <p className="muted">No section text changed.</p>}
          <h2 className="chgh">How changes are marked</h2>
          <ul className="chglegend" aria-label="How changes are marked">
            <li><span className="lg lg-add" aria-hidden="true">+ <u>Added text</u></span><span>Added: underlined, with a green bar and a plus sign</span></li>
            <li><span className="lg lg-del" aria-hidden="true">- <s>Removed text</s></span><span>Removed: struck through, with a red bar and a minus sign</span></li>
            <li><span className="lg lg-chg" aria-hidden="true">~ Edited</span><span>Edited: amber bar and a tilde; changed words are underlined or struck through</span></li>
          </ul>
        </div></section></aside>
        <ChangesNav html={d.html} total={d.total} />
      </div>
    </View>
  );
}
