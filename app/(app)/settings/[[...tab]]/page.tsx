import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SettingsNav } from "@/components/settings/nav";
import { AuthorsTab } from "@/components/settings/authors";
import { DepartmentsTab } from "@/components/settings/departments";
import { PeopleTab } from "@/components/settings/people";
import { StylesTab } from "@/components/settings/styles";
import { Blocked, LinkBtn, View } from "@/components/ui";
import { viewer } from "@/server/auth";
import { docsNow } from "@/server/page-data";
import { authorRows, deptUse, emailsOf, listInvites, loadStyles } from "@/server/queries";

const TABS = [["styles", "Reading styles"], ["departments", "Departments & approvers"], ["people", "People"], ["authors", "SOP authors"]] as const;
type Props = { params: Promise<{ tab?: string[] }>; searchParams: Promise<{ q?: string; author?: string; department?: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tab = (await params).tab?.[0] ?? "styles";
  return { title: `Settings: ${TABS.find((x) => x[0] === tab)?.[1] ?? "not found"}` };
}

export default async function SettingsPage({ params, searchParams }: Props) {
  const { db, org, me } = await viewer(), path = (await params).tab ?? [], tab = path[0] ?? "styles";
  if (!org.canSettings(me.id)) return <View name="admin"><Blocked title="Only the owner, the CEO and Admins can change settings" action={<LinkBtn variant="pri" href="/">Go to Home</LinkBtn>}>Reading styles, departments, approval rules and roles are managed by Admins. If something looks wrong, tell an Admin.</Blocked></View>;
  const own = org.isOwner(me.id), tabs = TABS.filter((t) => t[0] !== "authors" || own);
  if (path.length > 1 || !tabs.some((t) => t[0] === tab)) notFound();

  let body;
  if (tab === "departments") body = <DepartmentsTab use={await deptUse(db)} invites={await listInvites(db)} />;
  else if (tab === "people") { const [invites, emails] = await Promise.all([listInvites(db), emailsOf(db)]); body = <PeopleTab invites={invites} emails={emails} />; }
  else if (tab === "authors") body = <AuthorsTab sops={await authorRows(db, org, me.id)} params={await searchParams} />;
  else { const [styles, docs] = await Promise.all([loadStyles(db), docsNow()]); body = <StylesTab key={JSON.stringify(styles)} saved={styles} count={docs.length} />; }
  return (
    <View name="admin"><div className="head"><h1>Settings</h1></div>
      <div className="setcols"><SettingsNav>{tabs.map(([k, t]) => <Link key={k} href={`/settings/${k}`} aria-current={k === tab ? "page" : undefined}><span>{t}</span></Link>)}</SettingsNav><div className="a-panel">{body}</div></div></View>
  );
}
