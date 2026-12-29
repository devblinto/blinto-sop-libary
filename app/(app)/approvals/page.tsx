import type { Metadata } from "next";
import { ApprovalRow } from "@/components/review-client";
import { Blocked, Card, Empty, LinkBtn, TypeChip, View, Who } from "@/components/ui";
import Link from "next/link";
import { fmt } from "@/lib/dates";
import { titleOf } from "@/lib/text";
import type { Rev } from "@/lib/types";
import { viewer } from "@/server/auth";
import { docsNow } from "@/server/page-data";
import { queueFor } from "@/server/queries";

export const metadata: Metadata = { title: "Approvals" };
export default async function ApprovalsPage() {
  const { db, org, me } = await viewer();
  if (!org.isApprover(me.id)) return <View name="approvals"><Blocked title="Approvals are for line managers and the CEO" action={<LinkBtn variant="pri" href="/mine">Open My SOPs</LinkBtn>}>You don't approve SOPs, so nothing comes here for you. To see where your own SOPs are, open My SOPs. If you think you should approve SOPs for your department, ask an Admin.</Blocked></View>;
  const [q, docs] = await Promise.all([queueFor(db, org, me.id), docsNow()]), as = (r: Rev) => org.actingAs(me.id, r);
  const reason = (r: Rev) => as(r) === "behalf" ? `Escalated from ${org.name(r.approverId)}` : { "no-lead": `${org.deptName(r.homeDeptId)} has no line manager`, "author-is-owner": "Written by the owner", "author-is-admin": "Written by an Admin", "author-is-lead": "Line manager's own SOP" }[r.reason as string] ?? "";
  // "You're acting as" only when it says something: a mix of roles, or a reason.
  const showAs = q.some((r) => as(r) !== "lm");
  return (
    <View name="approvals"><div className="head"><h1>Approvals</h1></div>
      <Card title={<>Waiting for you <span className="count">{q.length}</span></>} className="q-card">
        {!q.length ? <Empty title="Nothing is waiting for you" icon="inbox">{org.isCEO(me.id) ? "Line managers' SOPs, and SOPs that have waited too long, show here." : "When someone in your team sends an SOP, it shows here."}</Empty> : (
          <div className="tw"><table className="wf-table q-table"><caption className="sr">Waiting for you</caption><thead><tr><th scope="col">SOP</th><th scope="col">Author</th><th scope="col">Filed under</th>{showAs && <th scope="col">You're acting as</th>}<th scope="col">Date</th><th scope="col"><span className="sr">Action</span></th></tr></thead>
            <tbody>{q.map((r) => {
              const href = `/review/${r.id}`, a = org.person(r.authorId), base = r.slug && docs.find((d) => d.slug === r.slug);
              return (
                <ApprovalRow key={r.id} href={href}>
                  <td className="q-sop"><span className="ttl"><TypeChip type={r.type} /><Link className="dtitle" href={href}>{titleOf(r)}</Link></span><small>{base ? `Changes to version ${base.version}` : "New SOP"}</small></td>
                  <td data-label="Author"><Who person={a} sub={org.roleLabel(r.authorId)} /></td><td data-label="Filed under">{org.deptName(r.deptId)}</td>
                  {showAs && <td data-label="You're acting as" className="q-as"><span>{as(r) === "lm" ? "Line manager" : as(r) === "behalf" ? `On behalf of ${org.name(r.approverId)}` : "CEO approval"}</span>{reason(r) && <small>{reason(r)}</small>}</td>}
                  <td data-label="Date" className="q-wait">{fmt(r.submittedAt)}</td><td className="q-act"><LinkBtn variant="sm" href={href} aria-label={`Review ${titleOf(r)}`}>Review</LinkBtn></td>
                </ApprovalRow>
              );
            })}</tbody></table></div>
        )}
      </Card></View>
  );
}
