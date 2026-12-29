"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { discardDraft, submitDraft } from "@/app/actions";
import { runChecks, sameTitle, type Check, type CheckContext } from "@/lib/checks";
import { rel } from "@/lib/dates";
import { stripMarkers } from "@/lib/html/clean";
import type { ImportSummary } from "@/lib/import";
import { ALL, TYPES, normType } from "@/lib/labels";
import { bump, plural, slugify, squash, titleOf } from "@/lib/text";
import type { Rev } from "@/lib/types";
import { copyText, useAction, useApp } from "../app-context";
import { Confirm, Dialog } from "../dialog";
import { usePropose } from "../doc-actions";
import { AreaField, SelectField, TextField } from "../field";
import { Btn, Card, Chip, Icon, Msg, Sr, StateChip, cx } from "../ui";
import type { Sop } from "./canvas";
import { ChecksCard, DraftCrumb, RouteCard, SopPreview } from "./parts";
import { useDraft, type DraftText } from "./use-draft";
import { WriteStep } from "./write";

const STEPS = [["write", "Write"], ["details", "Details"], ["preview", "Preview"], ["submit", "Submit"]] as const;
type StepId = (typeof STEPS)[number][0];
type Props = { rev: Rev; html: string; context: CheckContext; sops: Sop[]; liveVersion: string | null; imported: ImportSummary | null };

/** Write, Details, Preview and Submit, for a draft, an update, or an SOP sent back for changes. */
export function Editor({ rev, html, context, sops, liveVersion, imported }: Props) {
  const router = useRouter(), { org, me, toast } = useApp(), { run, busy } = useAction(), asked = useSearchParams().get("step"), step: StepId = STEPS.some((s) => s[0] === asked) ? (asked as StepId) : "write", at = STEPS.findIndex((s) => s[0] === step);
  const D = useDraft(rev.id, { title: rev.title, html, type: rev.type, deptId: rev.deptId, support: rev.support, tags: rev.tags, summary: rev.summary }, rev.rv);
  const { draft, change, flush } = D, [seen, setSeen] = useState(rev.state === "changes" ? 3 : at), [confirm, setConfirm] = useState<"discard" | "publish" | null>(null), [note, setNote] = useState(""), [noteErr, setNoteErr] = useState(""), [flash, setFlash] = useState(false), [errors, setErrors] = useState<Partial<Record<"title" | "dept" | "summary", string>>>({}), [said, setSaid] = useState("");
  const bar = useRef<HTMLDivElement>(null), title = titleOf(draft), isUpdate = rev.source === "update", resub = rev.state === "changes", version = liveVersion ? bump(liveVersion) : "1.0";

  const text = useDeferredValue(draft), checks = useMemo(() => runChecks({ ...text, id: rev.id, slug: rev.slug, source: rev.source, state: rev.state }, context), [text, rev, context]), errs = checks.filter((c) => c.kind === "error");
  const shown = { ...rev, ...draft, state: rev.state };

  useEffect(() => { setSeen((s) => Math.max(s, at)); if (at > 0) scrollTo(0, 0); }, [at]);
  useEffect(() => { document.title = `Edit: ${title} (${STEPS[at][1]}) · Blinto SOP Library`; }, [title, at]);
  useEffect(() => {
    const b = bar.current;
    if (!b) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--ed-bar", `${b.offsetHeight}px`));
    ro.observe(b);
    return () => ro.disconnect();
  }, []);

  const goTo = (s: string) => { window.history.pushState(null, "", `/edit/${rev.id}${s === "write" ? "" : `?step=${s}`}`); };
  async function next() {
    const to = STEPS[at + 1][0];
    if (step === "details" && !detailsOk()) return;
    void flush();
    goTo(to);
  }
  /** Details have to be right before Preview. Problems in the text only block sending. */
  function detailsOk() {
    const t = draft.title.trim(), s = draft.summary.trim(), dup = sameTitle({ id: rev.id, slug: rev.slug, title: t }, context.titles), e: typeof errors = {};
    if (!t) e.title = "Add a title."; else if (t.length < 5) e.title = "Use a title of at least 5 characters."; else if (dup) e.title = `An SOP called “${dup.title}” already exists. Choose a different title.`;
    if (!draft.deptId) e.dept = "Choose the department that owns this SOP.";
    if (isUpdate && !s) e.summary = "Say what changed, in a sentence. Readers see it in “What changed”."; else if (isUpdate && s.length < 10) e.summary = "Say a little more: at least 10 characters.";
    setErrors(e);
    const n = Object.keys(e).length;
    if (n) { setSaid(`${plural(n, "field")} to fix.`); setTimeout(() => document.querySelector<HTMLElement>('.edform [aria-invalid="true"]:not(.selnative)')?.focus(), 0); }
    return !n;
  }
  function send() {
    if (resub && !note.trim()) return setNoteErr("Say what you changed, in a sentence.");
    if (errs.length) {
      setFlash(true); setTimeout(() => setFlash(false), 1500);
      document.getElementById("ck-h")?.focus();
      document.querySelector(".echecks")?.scrollIntoView({ block: "center", behavior: "smooth" });
      return toast(`Fix ${plural(errs.length, "problem")} before you send this.`);
    }
    if (me.ceo) setConfirm("publish"); else void submit();
  }
  async function submit() {
    if (!(await flush())) { setConfirm(null); return toast("We couldn't save your last change, so this hasn't been sent. Try again."); }
    const r = await run(submitDraft(rev.id, note));
    setConfirm(null);
    if (!r) return;
    D.stop();
    toast(r.data.state === "published" ? `Published. ${r.data.title} is live as version ${r.data.version}.` : `${resub ? "Sent back" : "Sent"} to ${r.data.to}.`);
    router.replace(`/edit/${rev.id}?step=done`);
  }
  async function discard() {
    D.stop();
    if (await run(discardDraft(rev.id))) { toast("Draft discarded."); router.push("/mine"); }
    setConfirm(null);
  }

  const status = { idle: `Saved${rel(rev.updatedAt, org.today, true) === "today" ? "" : ` ${rel(rev.updatedAt, org.today, true)}`}`, pending: "Saving…", saved: `Saved ${D.savedAt}`, offline: "Offline. Changes are kept on this device.", stopped: "Not saved", error: "Not saved yet. Trying again…" }[D.status];
  const askedBy = rev.decision?.action === "changes" ? rev.decision : null, nextStep = STEPS[at + 1];
  const checksCard = <div className="edchk"><ChecksCard checks={checks} here={step} onFix={goTo} flash={flash} /></div>, preview = step === "preview" || step === "submit" ? <SopPreview r={shown} html={stripMarkers(draft.html)} version={version} /> : null;
  return (
    <>
      <DraftCrumb title={title} />
      <div className="ebar" ref={bar}>
        <div className="ebar-id"><h1 className="ebar-title" title={title}>{title}</h1>{isUpdate && !resub ? <Chip tone="info">Changes to version {liveVersion}</Chip> : <StateChip state={rev.state} />}</div>
        <nav className="estep" aria-label="Steps"><p className="es-now" aria-hidden="true">Step {at + 1} of {STEPS.length}: <b>{STEPS[at][1]}</b></p>
          <ol>{STEPS.map(([k, l], i) => {
            const n = k === "submit" ? errs.length : errs.filter((c) => (c.step as string) === k).length, on = i === at, bad = n > 0 && i <= seen && (!on || k === "submit"), done = !bad && !on && (i < at || i <= seen);
            return <li key={k} className={cx("es", bad ? "is-err" : on ? "is-on" : done ? "is-done" : "is-up", on && "is-cur", i > 0 && i <= at && "is-fill")}><a href={`/edit/${rev.id}?step=${k}`} aria-current={on ? "step" : undefined} onClick={(e) => { e.preventDefault(); void flush(); goTo(k); }}><span className="es-dot" aria-hidden="true">{done ? <Icon name="checksmall" size={12} /> : i + 1}</span><span className="es-l">{l}</span>{bad && <span className="es-n" aria-hidden="true">{n}</span>}{(bad || done) && <Sr>{bad ? ` (${n} to fix)` : " (done)"}</Sr>}</a></li>;
          })}</ol></nav>
        <div className="ebar-act"><span className="savestate" role="status" aria-live="polite">{status}</span>{nextStep && <Btn variant="pri sm" onClick={() => void next()}>Continue: {nextStep[1]}</Btn>}</div>
      </div>
      {resub && askedBy && <div className="ebanners"><Msg><b>{org.name(askedBy.by)} asked for changes</b> {rel(askedBy.at, org.today, true)}: “{askedBy.comment}”</Msg></div>}
      <p className="sr" aria-live="polite">{said}</p>
      <div className="estage" data-step={step}>
        {step === "write" && <>
          <WriteStep id={rev.id} rv={rev.rv} draft={draft} change={change} onCollect={D.onCollect} flush={flush} sops={sops} base={isUpdate ? context.base : null} checks={checks} imported={imported} onImport={() => router.push(`/edit/${rev.id}?review=1`)} onStep={goTo} onDiscard={() => setConfirm("discard")} say={setSaid} />
          <div className="estepnav"><Btn variant="pri" onClick={() => void next()}>Continue: Details</Btn></div>
        </>}
        {step === "details" && <>
          <div className="grid g-edet"><div className="stack"><Details draft={draft} isUpdate={isUpdate} change={(p, wait) => { setErrors({}); change(p, wait); }} errors={errors} dup={sameTitle({ id: rev.id, slug: rev.slug, title: draft.title }, context.titles)} /></div><div className="stack eside2"><RouteCard r={rev} />{checksCard}</div></div>
          <div className="estepnav"><Btn onClick={() => goTo("write")}>Back to writing</Btn><Btn variant="pri" onClick={() => void next()}>Continue: Preview</Btn></div>
        </>}
        {step === "preview" && <><Preview>{preview}</Preview><div className="estepnav"><Btn onClick={() => goTo("details")}>Back to details</Btn><Btn variant="pri" onClick={() => void next()}>Continue: Submit</Btn></div></>}
        {step === "submit" && <>
          <div className="grid g-edet"><div className="stack">{checksCard}
            <Card title={me.ceo ? "Publish" : resub ? "Send it back" : "Send for approval"}><div className="body"><form className="esend" noValidate onSubmit={(e) => { e.preventDefault(); send(); }}>
              {!me.ceo && <AreaField full label={resub ? "What did you change?" : `Note for ${org.name(org.routeFor(me.id).approverId)}`} opt={!resub} value={note} onValue={(v) => { setNote(v); setNoteErr(""); }} error={noteErr} maxLength={2000} placeholder={resub ? "For example: Added the mobile layout check and where the Figma link goes." : undefined} />}
              <div className="actions-row"><Btn type="submit" variant="pri" icon={me.ceo ? "done" : "send"} disabled={busy}>{me.ceo ? "Publish now" : resub ? `Send back to ${org.name(rev.approverId)}` : "Send for approval"}</Btn></div>
            </form></div></Card></div>
            <div className="stack eside2"><RouteCard r={rev} /><Card title="Preview" className="esubprev" right={<button type="button" className="link" onClick={() => goTo("preview")}>Open full preview</button>}><div className="body">{preview}</div></Card></div></div>
          <div className="estepnav">{!resub && <button type="button" className="link danger-link" onClick={() => setConfirm("discard")}>Discard draft</button>}<Btn onClick={() => goTo("preview")}>Back to preview</Btn></div>
        </>}
      </div>
      {confirm === "discard" && <Confirm title="Discard this draft?" ok="Discard draft" danger busy={busy} onOk={() => void discard()} onClose={() => setConfirm(null)}><p className="dlg-intro">{isUpdate ? "Your changes are deleted. The live version isn’t affected." : `${title} is removed from My SOPs.`} You can’t undo this.</p></Confirm>}
      {confirm === "publish" && <Confirm title="Publish now?" ok="Publish now" busy={busy} onOk={() => void submit()} onClose={() => setConfirm(null)}><p className="dlg-intro">{org.routeSentence(org.routeFor(me.id))}</p><p className="dlg-intro">{title} goes live as version {version} straight away, and everyone at Blinto can read it.</p></Confirm>}
      {D.problem && <Conflict why={D.problem} html={draft.html} />}
    </>
  );
}

function Preview({ children }: { children: React.ReactNode }) {
  const [w, setW] = useState<"desktop" | "mobile">("desktop");
  return <div className="epreview"><div className="ephead"><div className="seg" role="group" aria-label="Preview width">{(["desktop", "mobile"] as const).map((k) => <button key={k} type="button" aria-pressed={w === k} onClick={() => setW(k)}>{k === "desktop" ? "Desktop" : "Mobile"}</button>)}</div></div><div className="epframe" data-w={w}>{children}</div></div>;
}

function Details({ draft, isUpdate, change, errors, dup }: { draft: DraftText; isUpdate: boolean; change: (p: Partial<DraftText>, wait?: number) => void; errors: Partial<Record<"title" | "dept" | "summary", string>>; dup: ReturnType<typeof sameTitle> }) {
  const { org } = useApp(), [propose, dialog] = usePropose(), [tags, setTags] = useState(draft.tags.join(", ")), [tagErr, setTagErr] = useState("");
  function saveTags() {
    const t = [...new Set(tags.split(",").map(slugify).filter(Boolean))];
    if (t.length > 8) return setTagErr("Use 8 tags or fewer.");
    setTagErr(""); setTags(t.join(", "));
    if (t.join() !== draft.tags.join()) change({ tags: t }, 0);
  }
  const support = (id: string, on: boolean) => change({ support: id === ALL ? (on ? [ALL] : []) : on ? [...draft.support.filter((s) => s !== ALL), id] : draft.support.filter((s) => s !== id) }, 300);
  const live = dup?.state === "published" && dup.slug && !isUpdate ? dup : null;
  return (
    <Card title="Details"><div className="body"><form className="form edform" noValidate onSubmit={(e) => e.preventDefault()}>
      {isUpdate && <AreaField full label="What changed?" value={draft.summary} onValue={(v) => change({ summary: v }, 500)} error={errors.summary} maxLength={280} placeholder="For example: Adds a step for rolling back a release." />}
      <TextField full label="Title" value={draft.title} onValue={(v) => change({ title: v }, 500)} onBlur={() => { const t = squash(draft.title); if (t !== draft.title) change({ title: t }); }} error={errors.title} maxLength={120} autoComplete="off" />
      <div className="full edup" aria-live="polite">{live ? <Msg>An SOP called “{live.title}” already exists. <button type="button" className="link" onClick={() => propose({ slug: live.slug!, title: live.title, deptId: "", ownerId: "", version: "" })}>Propose an update to it instead?</button></Msg> : dup && <Msg>An SOP called “{dup.title}” is already {dup.state === "published" ? "published" : "in review"}. Choose a different title.</Msg>}</div>
      <SelectField label="Type" value={draft.type} onValue={(v) => change({ type: normType(v) }, 0)} options={Object.entries(TYPES).map(([value, label]) => ({ value, label }))} />
      <SelectField label="Owning department" value={draft.deptId ?? ""} onValue={(v) => change({ deptId: v, support: draft.support.filter((s) => s !== v) }, 0)} options={org.depts.map((d) => ({ value: d.id, label: d.name }))} placeholder="Choose a department" error={errors.dept} />
      <fieldset className="field full edsup"><legend>Also applies to <em>(optional)</em></legend><div className="edboxes">{[{ id: ALL, name: "All departments" }, ...org.depts.filter((d) => d.id !== draft.deptId)].map((d) => <label key={d.id} className="check echk"><input type="checkbox" checked={draft.support.includes(d.id)} onChange={(e) => support(d.id, e.target.checked)} /><span>{d.name}</span></label>)}</div></fieldset>
      <TextField full opt label="Tags" value={tags} onValue={(v) => { setTags(v); setTagErr(""); }} onBlur={saveTags} error={tagErr} placeholder="For example: leave, handover" />
    </form></div>{dialog}</Card>
  );
}

/** Saving had to stop. What's been written since is there to copy. */
function Conflict({ why, html }: { why: string; html: string }) {
  const { toast } = useApp(), [text] = useState(() => { const d = document.querySelector<HTMLElement>("#ed"); if (d) return d.innerText.trim(); const b = new DOMParser().parseFromString(html, "text/html").body; return (b.textContent ?? "").trim(); });
  const reload = () => location.reload();
  return (
    <Dialog wide className="econflict" title="Your last changes couldn't be saved" onClose={reload} foot={<><Btn onClick={async () => toast((await copyText(text)) ? "Copied. Paste it somewhere safe, then reload." : "Select the text and copy it yourself.")}>Copy my text</Btn><Btn variant="pri" onClick={reload}>Reload</Btn></>}>
      <p className="dlg-intro">{why} Your text is below, so you can copy it.</p><label className="lab" htmlFor="ed-mine">Your unsaved text</label><textarea id="ed-mine" className="inp ecopy" readOnly value={text} />
    </Dialog>
  );
}
export type { Check };
