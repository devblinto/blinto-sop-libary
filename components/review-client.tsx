"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { approve, rejectSop, requestChanges } from "@/app/actions";
import { plural } from "@/lib/text";
import type { RevState } from "@/lib/types";
import { isPending } from "@/lib/labels";
import { useAction, useApp, type Result } from "./app-context";
import { Dialog } from "./dialog";
import { WithdrawBtn } from "./editor/draft-actions";
import { AreaField } from "./field";
import { Prose, markWideTables } from "./prose";
import { Btn, Icon, LinkBtn, cx } from "./ui";

/** The whole row opens the review. The title link is what the keyboard reaches. */
export function ApprovalRow({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter();
  return <tr className="rowlink" onClick={(e) => { if (!(e.target as Element).closest("a,button")) router.push(href); }}>{children}</tr>;
}

type R = { id: string; seen: string; title: string; isUpdate: boolean; author: string; approver: string; homeDept: string; state: RevState; waited: number; next: string; now: string | null };
type Decided = Result<{ done: string; next: { id: string; title: string; left: number } | null }>;
export function Review({ r, as, mine, tab: startTab, html, details, log, sent }: {
  r: R; as: "" | "lm" | "final" | "behalf"; mine: boolean; tab: "text" | "details"; html: string; details: ReactNode; sent: string;
  log: { items: [string, string][]; version: string; live: boolean; marks: boolean } | null;
}) {
  const router = useRouter(), { toast } = useApp(), { run, busy } = useAction(), [tab, setTab] = useState(startTab), [only, setOnly] = useState(false), [more, setMore] = useState(false);
  const [ask, setAsk] = useState<"approve" | "changes" | "reject" | null>(null), [text, setText] = useState(""), [error, setError] = useState(""), panel = useRef<HTMLDivElement>(null);
  useEffect(() => (tab === "text" && panel.current ? markWideTables(panel.current) : undefined), [tab]);
  const open = (w: typeof ask) => { setMore(false); setText(""); setError(""); setAsk(w); };
  const what = r.isUpdate ? "update" : "SOP";

  async function decide() {
    const t = text.trim();
    if (ask !== "approve" && t.length < 10) return setError(!t ? (ask === "changes" ? `Say what ${r.author} should change.` : `Give a reason. ${r.author} will see it.`) : `Add a little more detail, at least 10 characters, so ${r.author} knows what to do.`);
    const call: Promise<Decided> = ask === "approve" ? approve(r.id, r.seen, t) : ask === "changes" ? requestChanges(r.id, r.seen, t) : rejectSop(r.id, r.seen, t);
    const done = await run(call, (e, code) => { if (code === "decided" || code === "changed") { setAsk(null); toast(e); router.refresh(); } else setError(e); });
    if (!done) return;
    setAsk(null);
    // Straight on to the next SOP, saying what just happened.
    const n = done.data.next;
    toast(n ? `${done.data.done} Next: ${n.title}${n.left > 1 ? ` (${n.left} left)` : " (the last one)"}.` : done.data.done);
    router.push(n ? `/review/${n.id}` : "/approvals");
  }
  const tabs = [["text", r.isUpdate ? "Changes" : "Full text"], ["details", "Details"]] as const;
  return (
    <div className="grid rv-grid"><div className="rv-maincol">
      <section className="card rv-main" aria-label="SOP content">
        <header><div className="utabs wf-tabs" role="group" aria-label="View">{tabs.map(([k, l]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); window.history.replaceState(null, "", `/review/${r.id}${k === "details" ? "?tab=details" : ""}`); }}>{l}</button>)}</div></header>
        <div className={cx("rv-panel", only && tab === "text" && "onlychg")} id="rvpanel" ref={panel}>{tab === "details" ? details : <>
          {log && <div className="rv-dhead"><h2 className="rv-logh">Change log</h2><p className="rv-logv">Compared with version {log.version}{log.live && ", the live version"}</p>
            <ul className="rv-log">{log.items.map(([k, t], i) => <li key={i}><span className="rv-logk">{k}</span><span>{t}</span></li>)}</ul>
            {log.marks && <label className="check rv-only"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only show changes</label>}</div>}
          <Prose className="rv-prose" html={html} /></>}</div>
      </section>
      {as ? (
        <div className="rv-bar" role="region" aria-label="Your decision">
          <p className="rv-as"><span>{as === "behalf" ? "Deciding for" : "Deciding as"}</span> <b>{as === "behalf" ? `${r.approver}, who hasn't acted` : as === "lm" ? `Line manager, ${r.homeDept}` : "CEO"}</b></p>
          <div className="rv-btns"><Btn variant="danger rv-rej" onClick={() => open("reject")}>Reject</Btn>
            <div className="rv-morew"><button type="button" className="btn rv-more" onClick={() => setMore(!more)} aria-expanded={more} aria-controls="rv-pop" aria-label="More actions"><Icon name="more" /></button><div className="rv-pop" id="rv-pop" hidden={!more}><button type="button" className="rv-popitem" onClick={() => open("reject")}>Reject</button></div></div>
            <Btn onClick={() => open("changes")}>Request changes</Btn>
            <Btn variant="pri" icon="check" onClick={() => open("approve")}><span className="rv-long">{as === "behalf" ? `Approve for ${r.approver}` : "Approve and publish"}</span><span className="rv-short">Approve</span></Btn></div></div>
      ) : mine && isPending(r.state) ? (
        <div className="rv-bar" role="region" aria-label="Your SOP"><p className="rv-as"><span>With</span> <b>{r.approver}</b><span>, {r.waited ? `waiting ${plural(r.waited, "working day")}` : `sent ${sent}`}</span></p><div className="rv-btns"><WithdrawBtn id={r.id} title={r.title} approver={r.approver} to="/mine" /></div></div>
      ) : mine && r.state === "changes" && (
        <div className="rv-bar" role="region" aria-label="Your SOP"><p className="rv-as"><b>Your turn</b><span>: make the changes and send it again.</span></p><div className="rv-btns"><LinkBtn variant="pri" icon="edit" href={`/edit/${r.id}`}>Make changes</LinkBtn></div></div>
      )}
    </div>
      {ask && <Dialog className="wf-dlg" title={ask === "approve" ? (as === "behalf" ? `Approve for ${r.approver}?` : "Approve and publish?") : ask === "changes" ? `Send back to ${r.author}?` : `Reject this ${what}?`} onClose={() => setAsk(null)} onSubmit={() => void decide()}
        foot={<><Btn onClick={() => setAsk(null)}>Cancel</Btn><Btn type="submit" variant={ask === "reject" ? "danger" : "pri"} disabled={busy}>{ask === "approve" ? "Approve and publish" : ask === "changes" ? `Send back to ${r.author}` : `Reject ${what}`}</Btn></>}>
        {ask === "approve" && <p className="dlg-intro">It publishes as version {r.next}. Everyone at Blinto will see it straight away{r.now && `, and version ${r.now} moves to the version history`}.</p>}
        {ask === "approve" ? <AreaField label={`Note to ${r.author}`} opt value={text} onValue={setText} error={error} maxLength={2000} /> : <AreaField label={ask === "changes" ? `What should ${r.author} change?` : "Why are you rejecting it?"} value={text} onValue={(v) => { setText(v); setError(""); }} error={error} required maxLength={4000} />}
      </Dialog>}
    </div>
  );
}
