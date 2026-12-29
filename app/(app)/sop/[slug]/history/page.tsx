import type { Metadata } from "next";
import Link from "next/link";
import { SopCrumb } from "@/components/sop-crumb";
import { SopMissing, approvedBy, compareHref, sopTitle, versionHref } from "@/components/sop-view";
import { Chip, Sr, View, cx } from "@/components/ui";
import { dayOf, fmt } from "@/lib/dates";
import { plural } from "@/lib/text";
import { viewer } from "@/server/auth";
import { sopVersions } from "@/server/sop";

type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: `Version history: ${await sopTitle((await params).slug)}` }; }

export default async function HistoryPage({ params }: Props) {
  const { slug } = await params, { org } = await viewer(), { versions, current } = await sopVersions(slug);
  if (!current) return <SopMissing slug={slug} />;
  const year = (d: string) => dayOf(d).slice(0, 4), years = [...new Set(versions.map((v) => year(v.publishedAt!)))];
  return (
    <View name="history">
      <SopCrumb slug={current.slug!} title={current.title} dept={org.deptName(current.deptId)} tail="Version history" />
      <div className="head vhead"><div><h1>Version history</h1><p><Link className="link" href={`/sop/${current.slug}`}>{current.title}</Link><span aria-hidden="true"> · </span><Sr>, </Sr>{plural(versions.length, "version")}</p></div></div>
      <div className="vtime">{years.map((y) => {
        const list = versions.filter((v) => year(v.publishedAt!) === y);
        return (
          <section key={y} className="vyear" aria-labelledby={`vy${y}`}><h2 className="vyh" id={`vy${y}`}>{y}<span>{plural(list.length, "version")}</span></h2><ol className="vtl">{list.map((r) => {
            const prev = versions[versions.indexOf(r) + 1], cur = r.id === current.id, href = versionHref(r, current);
            return (
              <li key={r.id} className={cx("vrow", cur && "cur")}>
                <p className="vdate"><time dateTime={r.publishedAt!}>{fmt(r.publishedAt, { day: "numeric", month: "short" })}</time></p>
                <div className="vmain"><h3 className="vtitle"><Link href={href}>Version {r.version}</Link>{cur && <Chip tone="ok">Current version</Chip>}</h3>{r.summary && <p className="vsum">{r.summary}</p>}<p className="vby"><span>{org.name(r.authorId)}</span><span>{approvedBy(org, r)}</span></p></div>
                <div className="vacts"><Link className="btn sm" href={href}>Read this version<Sr>: version {r.version}</Sr></Link>{prev && <Link className="btn sm" href={compareHref(prev, r)}>Compare with {prev.version}<Sr>: what changed in version {r.version}</Sr></Link>}</div>
              </li>
            );
          })}</ol></section>
        );
      })}</div>
    </View>
  );
}
