"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { createDraft } from "@/app/actions";
import { sameTitle, type TitleRow } from "@/lib/checks";
import { cleanHTML } from "@/lib/html/clean";
import { BLOCKED_MEDIA, ImportError, STAGES, fromFile, fromPaste, hasChanges, type Imported } from "@/lib/import";
import { normType } from "@/lib/labels";
import { slugify } from "@/lib/text";
import type { DocType } from "@/lib/types";
import { useAction, useApp } from "./app-context";
import { usePropose } from "./doc-actions";
import { TextField } from "./field";
import { Btn, Crumb, Icon, Msg } from "./ui";

const OUTLINE = { sop: ["Purpose", "Scope", "Responsibilities", "Procedure", "Related documents"], policy: ["Purpose", "Scope", "Policy", "Responsibilities", "Related documents"] };

/** Start an SOP: paste it, upload it, or begin from an outline or a blank page. */
export function NewSop({ type, titles }: { type: DocType; titles: TitleRow[] }) {
  const router = useRouter(), { org, me, toast } = useApp(), { run, busy } = useAction(), [propose, proposeDialog] = usePropose();
  const [title, setTitle] = useState(""), [pasteErr, setPasteErr] = useState<ReactNode>(""), [upErr, setUpErr] = useState<ReactNode>(""), [stage, setStage] = useState(-1), [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null), abort = useRef<AbortController | null>(null), last = useRef<File | null>(null);
  const what = type === "policy" ? "policy" : "SOP", dup = sameTitle({ id: "", slug: null, title }, titles);

  async function finish(r: Imported, source: "paste" | "upload", fileName = "") {
    const m = r.meta, dept = slugify([m.department, m.dept, m.owning_department].flat().find(Boolean) ?? ""), t = String(m.type ?? "").toLowerCase();
    const made = await run(createDraft({
      source, html: r.html, title: title.trim() || r.title, report: r.report as unknown as Record<string, unknown>, fileName, type: t === "policy" || t === "sop" ? normType(t) : type,
      deptId: org.depts.find((d) => d.slug === dept)?.id, tags: [m.tags ?? []].flat(),
    }));
    if (!made) return;
    if (!hasChanges(r.report)) toast("Imported. Nothing needed changing.");
    router.push(`/edit/${made.data}${hasChanges(r.report) ? "?review=1" : ""}`);
  }
  function paste(html: string, text: string, media = false) {
    setPasteErr("");
    if (media && !text.trim() && !html.replace(/<[^>]*>/g, "").trim()) return setPasteErr(BLOCKED_MEDIA);
    if (!html && !text.trim()) return setPasteErr("There was nothing to paste. Copy the text in your document first, then paste it here.");
    try { void finish(fromPaste(html, text), "paste"); } catch (e) { setPasteErr(e instanceof ImportError ? e.message : "We couldn’t read that paste. Copy it again and try once more."); }
  }
  async function upload(f: File) {
    if (matchMedia("(max-width: 767px)").matches) return setUpErr("Upload and import work on a computer.");
    last.current = f;
    setUpErr("");
    const ac = (abort.current = new AbortController()), t0 = Date.now();
    try {
      const r = await fromFile(f, { signal: ac.signal, onStage: setStage });
      await new Promise((ok) => setTimeout(ok, Math.max(0, 700 - (Date.now() - t0))));
      if (ac.signal.aborted) return;
      setStage(STAGES.length);
      await finish(r, "upload", f.name);
      setStage(-1);
    } catch (e) {
      setStage(-1);
      const x = e as ImportError;
      if (x.code === "cancel") return toast("Import cancelled. Nothing was saved.");
      setUpErr(<>{x.message}{(x.code === "timeout" || x.code === "damaged") && <> <button type="button" className="link" onClick={() => void upload(last.current!)}>Try again</button></>}</>);
    }
  }
  async function blank(outline: boolean) {
    const made = await run(createDraft({ source: "blank", title: title.trim(), type, html: outline ? cleanHTML(OUTLINE[type].map((h) => `<h2>${h}</h2>`).join("")).html : "" }));
    if (made) router.push(`/edit/${made.data}`);
  }
  const drop = (dt: DataTransfer) => { const f = dt.files[0]; if (f) void upload(f); else paste(dt.getData("text/html"), dt.getData("text/plain")); };
  const live = dup?.state === "published" && dup.slug ? dup : null;

  return (
    <div onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={(e) => { if (!e.defaultPrevented && e.dataTransfer.files.length) { e.preventDefault(); drop(e.dataTransfer); } }}>
      <Crumb items={[["Home", "/"], [`New ${what}`]]} />
      <div className="head"><div><h1>New {what}</h1></div></div>
      <div className="ntitle"><TextField label="Title" value={title} onValue={setTitle} maxLength={120} autoComplete="off" />
        <div className="ndup" aria-live="polite">{live ? <Msg>An SOP called “{live.title}” already exists. <button type="button" className="link" onClick={() => propose({ slug: live.slug!, title: live.title, deptId: me.deptId ?? "", ownerId: "", version: "" })}>Propose an update to it instead?</button> Or keep going with a new SOP.</Msg>
          : dup && <Msg>An SOP called “{dup.title}” is already in review. Choose a different title, or keep going and change it later.</Msg>}</div></div>
      <h2 className="nh2" id="n-how">How do you want to start?</h2>
      <div className="nstart" role="group" aria-labelledby="n-how">
        <section className="card nchoice" aria-labelledby="np-h"><div className="nch-head"><span className="tile"><Icon name="document" /></span><div><h3 id="np-h">Paste from a document</h3></div></div>
          <div className="pastebox" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby="np-h" aria-describedby="np-err" spellCheck={false} data-ph="Click here, then press Ctrl+V"
            onBeforeInput={(e) => { e.preventDefault(); setPasteErr("This box is for pasting. To type from scratch, start from a blank page."); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Backspace" || e.key === "Delete") e.preventDefault(); }}
            onPaste={(e) => { e.preventDefault(); const d = e.clipboardData; paste(d.getData("text/html"), d.getData("text/plain"), [...d.files].some((f) => /^(image|video|audio)\//.test(f.type))); }} onDrop={(e) => { e.preventDefault(); drop(e.dataTransfer); }} />
          <div className="nerr" id="np-err" role="alert">{pasteErr && <Msg bad={typeof pasteErr === "string" && !pasteErr.startsWith("This box")}>{pasteErr}</Msg>}</div></section>
        <section className="card nchoice nupload" aria-labelledby="nu-h"><div className="nch-head"><span className="tile"><Icon name="attach" /></span><div><h3 id="nu-h">Upload a file</h3></div></div>
          {stage < 0 ? <div className={over ? "dropzone over" : "dropzone"} onClick={() => file.current?.click()} onDragEnter={(e) => { e.preventDefault(); setOver(true); }} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files[0]) void upload(e.dataTransfer.files[0]); }}>
            <span className="dzi"><Icon name="import" /></span><p className="dzt">Drop a .docx, .md or .txt file, or <button type="button" className="link dzb" aria-label="Browse for a file" aria-describedby="nu-h nu-err" onClick={(e) => { e.stopPropagation(); file.current?.click(); }}>browse</button></p><p className="dzl">Up to 10 MB</p>
          </div> : <div className="nprog"><ol className="nstages" aria-live="polite">{STAGES.map((s, i) => <li key={s} className={i < stage ? "done" : i === stage ? "now" : undefined} aria-current={i === stage ? "step" : undefined}><span className="nsd" aria-hidden="true" /><span>{s}</span></li>)}</ol><Btn variant="sm" onClick={() => { abort.current?.abort(); setStage(-1); }}>Cancel</Btn></div>}
          <input ref={file} type="file" accept=".docx,.md,.markdown,.txt" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
          <div className="nerr" id="nu-err" role="alert">{upErr && <Msg bad>{upErr}</Msg>}</div></section>
      </div>
      <div className="nblank"><Btn icon="document" disabled={busy} onClick={() => void blank(true)}>Start from the {what} outline</Btn><span>or</span><button type="button" className="link" disabled={busy} onClick={() => void blank(false)}>start from a blank page</button></div>
      {proposeDialog}
    </div>
  );
}
