"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { copyToDraft, discardDraft, withdraw } from "@/app/actions";
import { fmt, rel } from "@/lib/dates";
import { REMIND_DAYS, isPending } from "@/lib/labels";
import type { Rev, RevState, ThreadItem } from "@/lib/types";
import { useAction, useApp } from "../app-context";
import { Confirm } from "../dialog";
import { Btn, Icon, LinkBtn, cx } from "../ui";

export function StartOver({ id }: { id: string }) {
  const router = useRouter(), { toast } = useApp(), { run, busy } = useAction(), [open, setOpen] = useState(false);
  return <><Btn onClick={() => setOpen(true)}>Start over</Btn>{open && <Confirm title="Start over?" ok="Start over" danger busy={busy} onClose={() => setOpen(false)} onOk={async () => { if (await run(discardDraft(id))) { toast("Draft discarded."); router.push("/new"); } }}><p className="dlg-intro">This draft is discarded, and you go back to choose how to start.</p></Confirm>}</>;
}
export function WithdrawBtn({ id, title, approver, to, icon, variant }: { id: string; title: string; approver: string; to?: string; icon?: boolean; variant?: string }) {
  const router = useRouter(), { toast } = useApp(), { run, busy } = useAction(), [open, setOpen] = useState(false);
  return <><Btn icon={icon ? "reopen" : undefined} variant={variant} onClick={() => setOpen(true)}>Withdraw</Btn>
    {open && <Confirm title={`Withdraw ${title}?`} ok="Withdraw" busy={busy} onClose={() => setOpen(false)} onOk={async () => { if (await run(withdraw(id))) { setOpen(false); toast("Withdrawn. It’s a draft again, so you can edit it."); if (to) router.push(to); } }}>
      <p className="dlg-intro">It goes back to your drafts and leaves {approver}'s queue. They're told. You can send it again when it's ready.</p></Confirm>}</>;
}
export function ReadOnlyActions({ id, title, state, slug, approver }: { id: string; title: string; state: RevState; slug: string | null; approver: string }) {
  const router = useRouter(), { toast } = useApp(), { run, busy } = useAction();
  if (isPending(state)) return <WithdrawBtn id={id} title={title} approver={approver} to={`/edit/${id}`} />;
  if (state !== "rejected") return slug ? <LinkBtn variant="pri" href={`/sop/${slug}`}>Open the SOP</LinkBtn> : null;
  return <Btn variant="pri" disabled={busy} onClick={async () => {
    const r = await run(copyToDraft(id));
    if (!r) return;
    if (r.data.blocked) return toast(`${r.data.blocked.author} is already updating this SOP (since ${fmt(r.data.blocked.createdAt)}).`);
    toast("Copied into a new draft."); router.push(`/edit/${r.data.id}`);
  }}>Copy into a new draft</Btn>;
}

/** What happens after an SOP is sent or published. */
export function Done({ r }: { r: Rev }) {
  const { org } = useApp();
  if (r.state === "published") return (
    <section className="card edone"><div className="body"><div className="edone-h"><span className="tile ok"><Icon name="done" /></span><div><h1>Published</h1><p>{r.title} is live as version {r.version}. Everyone at Blinto can read it now.</p></div></div>
      <div className="actions-row"><LinkBtn href="/">Back to Home</LinkBtn><LinkBtn href="/mine">Go to My SOPs</LinkBtn><LinkBtn variant="pri" href={`/sop/${r.slug}`}>Open the SOP</LinkBtn></div></div></section>
  );
  const to = org.name(r.approverId), again = [...r.thread].reverse().find((t) => t.kind === "submit" || t.kind === "resubmit")?.kind === "resubmit";
  const said: Partial<Record<ThreadItem["kind"], (t: ThreadItem) => string>> = { submit: () => "Sent for approval", resubmit: () => "Sent back after changes", changes: (t) => `${org.name(t.by)} asked for changes`, withdraw: () => "Withdrawn from review" };
  return (
    <section className="card edone"><div className="body">
      <div className="edone-h"><span className="tile"><Icon name="send" /></span><div><h1>{again ? `Sent back to ${to}` : `Sent to ${to} for approval`}</h1><p>{r.title} is in review. Readers can’t see it until it’s published.</p></div></div>
      <ol className="steps edtl" aria-label="Status">
        <li><span className="dotline done" /><span><b>Draft started</b><small>{fmt(r.createdAt)}</small></span></li>
        {r.thread.filter((t) => said[t.kind]).map((t) => <li key={t.at}><span className={cx("dotline ring", t.kind === "changes" ? "st-progress" : "st-complete")} aria-hidden="true" /><span><b>{said[t.kind]!(t)}</b><small>{fmt(t.at)}</small></span></li>)}
        <li><span className="dotline now" /><span><b>With {to}</b><small>Since {rel(r.submittedAt, org.today, true)}. A reminder goes out after {REMIND_DAYS} working days.</small></span></li>
        <li><span className="dotline" /><span><b>Published</b></span></li>
      </ol>
      <h2 className="edone-sub">What happens next</h2>
      <ul className="ebullets"><li>You’ll get a notification when {to} decides.</li><li>Need to change something? Withdraw it, edit it and send it again.</li></ul>
      <div className="actions-row"><WithdrawBtn id={r.id} title={r.title} approver={to} to={`/edit/${r.id}`} /><LinkBtn href="/">Back to Home</LinkBtn><LinkBtn variant="pri" href="/mine">Go to My SOPs</LinkBtn></div>
    </div></section>
  );
}
