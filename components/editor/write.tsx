"use client";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Check } from "@/lib/checks";
import { LONG_WORDS } from "@/lib/checks";
import { countWords, sameContent, stripMarkers } from "@/lib/html/clean";
import { diffHTML, diffSummary } from "@/lib/html/diff";
import type { IconName } from "@/lib/icons";
import { ImportError, describe, fromFile, type Imported, type ImportSummary } from "@/lib/import";
import { debounce, squash } from "@/lib/text";
import { useApp } from "../app-context";
import { Confirm, Dialog } from "../dialog";
import { TextField } from "../field";
import { ShortcutsDialog } from "../shortcuts";
import { Btn, Icon, Msg, cx } from "../ui";
import { Canvas, toCanvas, type Sop } from "./canvas";
import { CheckList } from "./parts";
import { dropLocal, localCopy, type DraftText, type LocalCopy } from "./use-draft";

type T = { cmd: string; title: string; icon?: IconName; text?: string; cls?: string; pressed?: boolean; popup?: "menu" | "listbox"; label?: string; keys?: string };
const Tool = ({ cmd, title, icon, text, cls, pressed, popup, label, keys, children }: T & { children?: React.ReactNode }) => (
  <button type="button" className={cx("tbtn", cls)} data-cmd={cmd} tabIndex={-1} title={title} aria-label={label} aria-pressed={pressed ? false : undefined} aria-haspopup={popup} aria-expanded={popup ? false : undefined} aria-keyshortcuts={keys}>{children ?? (icon ? <Icon name={icon} size={15} /> : text)}</button>
);
const Sep = () => <span className="tsep" aria-hidden="true" />;

/** The toolbar and writing area. Drawn once: after that the Canvas looks after it, so React never touches the text. */
const Stage = memo(function Stage({ html }: { html: string }) {
  return <>
    <div className="estick">
      <div className="etool" role="toolbar" aria-label="Formatting" aria-controls="ed">
        <Tool cmd="block" title="Turn into" cls="tsel" popup="listbox" label="Turn into: Text"><Icon name="text" /><span className="tblock">Text</span><Icon name="chevdown" size={12} /></Tool><Sep />
        <Tool cmd="bold" title="Bold (Ctrl+B)" cls="tglyph" pressed label="Bold" keys="Control+B Meta+B"><b>B</b></Tool><Tool cmd="italic" title="Italic (Ctrl+I)" cls="tglyph" pressed label="Italic" keys="Control+I Meta+I"><span className="tital">I</span></Tool><Sep />
        <Tool cmd="ul" icon="bullets" title="Bulleted list (Ctrl+Shift+8)" pressed label="Bulleted list" keys="Control+Shift+8" /><Tool cmd="ol" icon="numbers" title="Numbered list (Ctrl+Shift+7)" pressed label="Numbered list" keys="Control+Shift+7" /><Tool cmd="check" icon="checkbox" title="Checklist (Ctrl+Shift+9)" pressed label="Checklist" keys="Control+Shift+9" /><Sep />
        <Tool cmd="link" icon="link" title="Link (Ctrl+K)" pressed label="Link" keys="Control+K Meta+K" /><Tool cmd="table" icon="spreadsheet" title="Insert a table" label="Insert a table" /><Sep />
        <Tool cmd="undo" icon="restore" title="Undo (Ctrl+Z)" label="Undo" keys="Control+Z Meta+Z" /><Tool cmd="redo" icon="restore" title="Redo (Ctrl+Shift+Z)" cls="tredo" label="Redo" keys="Control+Shift+Z Meta+Shift+Z" /><Sep />
        <Tool cmd="insert" icon="plus" title="Insert a block (type / on an empty line)" popup="menu" label="Insert a block" /><Tool cmd="more" icon="more" title="More" popup="menu" label="More" />
      </div>
      <div className="ttools" role="toolbar" aria-label="Table"><span className="tlab">Table</span>
        <Tool cmd="t-row-above" text="Row above" title="Add a row above" /><Tool cmd="t-row-below" text="Row below" title="Add a row below" /><Tool cmd="t-col-left" text="Column left" title="Add a column to the left" /><Tool cmd="t-col-right" text="Column right" title="Add a column to the right" /><Sep />
        <Tool cmd="t-del-row" text="Delete row" title="Delete this row" /><Tool cmd="t-del-col" text="Delete column" title="Delete this column" /><Sep />
        <Tool cmd="t-header" text="Header row" title="Header row on or off" pressed /><Tool cmd="t-del-table" text="Delete table" title="Delete the whole table" cls="tdanger" />
      </div>
      <div className="enote" aria-live="polite" id="ed-note" />
    </div>
    <div className="ecanvas">
      <div id="ed" className="prose ed" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="SOP content" aria-describedby="ed-hint" spellCheck translate="no" dangerouslySetInnerHTML={{ __html: html }} />
      <button type="button" className="egut eplus" hidden aria-label="Add a block here" title="Add a block" aria-haspopup="menu" aria-expanded={false} tabIndex={-1}><Icon name="plus" /></button>
      <div className="eins" hidden><button type="button" className="eins-btn" aria-label="Add a block here" title="Add a block" tabIndex={-1}><Icon name="plus" size={14} /></button></div>
      <button type="button" className="egut ehandle" hidden aria-label="Block actions" title="Drag to move. Click to move, duplicate or delete." aria-haspopup="menu" aria-expanded={false} tabIndex={-1}><Icon name="more" /></button>
    </div>
  </>;
}, () => true);

type Props = {
  id: string; rv: number; draft: DraftText; change: (p: Partial<DraftText>, wait?: number) => void; onCollect: (f: () => void) => void; flush: () => Promise<boolean>;
  sops: Sop[]; base: { html: string } | null; checks: Check[]; imported: ImportSummary | null; onImport: () => void; onStep: (s: string) => void; onDiscard: () => void; say: (t: string) => void;
};
type NoteState = { text: string; undo?: boolean; copy?: LocalCopy } | null;

export function WriteStep({ id, rv, draft, change, onCollect, flush, sops, base, checks, imported, onImport, onStep, onDiscard, say }: Props) {
  const { toast } = useApp(), box = useRef<HTMLDivElement>(null), title = useRef<HTMLTextAreaElement>(null), canvas = useRef<Canvas | null>(null), [start] = useState(() => toCanvas(draft.html));
  const [dialog, setDialog] = useState<"table" | "keys" | "why" | null>(null), [note, setNote] = useState<NoteState>(null), [file, setFile] = useState<{ name: string; r: Imported } | null>(null), [diff, setDiff] = useState<{ html: string; text: string } | null>(null);
  const [heads, setHeads] = useState<string[]>([]), picker = useRef<HTMLInputElement>(null), latest = useRef({ change, flush, onDiscard, say, sops, html: draft.html });
  useEffect(() => { latest.current = { ...latest.current, change, flush, onDiscard, say, sops }; });

  // The Canvas lives as long as this step is open. Its text is read a moment after typing stops, and again before anything needs it.
  useEffect(() => {
    const view = box.current!.closest<HTMLElement>(".view")!, L = latest.current;
    let dirty = false;
    const read = () => {
      if (!dirty) return;
      dirty = false;
      const html = c.html();
      setHeads(c.headings().map((h) => squash(h.textContent ?? "")));
      if (html !== latest.current.html) { latest.current.html = html; latest.current.change({ html }); }
    };
    const soon = debounce(read, 350);
    const c = new Canvas({
      view, ed: view.querySelector("#ed")!, title: title.current!, sops: L.sops, say: (t) => latest.current.say(t), toast, note: (text) => setNote({ text, undo: true }),
      onChange: () => { dirty = true; soon(); }, onSave: () => void latest.current.flush(),
      open: (w) => { if (w === "file") picker.current?.click(); else if (w === "discard") latest.current.onDiscard(); else setDialog(w); },
    });
    canvas.current = c;
    onCollect(read);
    setHeads(c.headings().map((h) => squash(h.textContent ?? "")));
    const copy = localCopy(id, rv, { title: draft.title, html: draft.html });
    if (copy && !sameContent(copy.html, draft.html)) setNote({ text: `We found changes from ${copy.at} that weren’t saved.`, copy }); else if (copy) dropLocal(id);
    if (!draft.title.trim() && !countWords(draft.html)) title.current?.focus();
    return () => { soon.cancel(); read(); onCollect(() => {}); c.destroy(); canvas.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => { const t = title.current; if (t) { t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; } }, [draft.title, diff]);

  async function pick(f: File) {
    try { setFile({ name: f.name, r: await fromFile(f) }); } catch (e) { toast(e instanceof ImportError ? e.message : "We couldn’t read this file."); }
  }
  const words = countWords(draft.html), errors = checks.some((c) => c.kind === "error");
  return (
    <>
      <div className={cx("ewrite", diff && "viewing-changes")} ref={box}>
        <div className="ecol">
          {base && <div className="eviews"><div className="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={!diff} onClick={() => { setDiff(null); setTimeout(() => canvas.current?.focusStart(), 0); }}>Edit</button>
            <button type="button" aria-pressed={!!diff} onClick={() => { const d = diffHTML(base.html, stripMarkers(canvas.current?.html(false) ?? draft.html)); setDiff({ html: d.html, text: `${diffSummary(d)}, compared with the live version.` }); }}>Changes</button>
          </div></div>}
          <div className="etitlebox"><label className="sr" htmlFor="ed-title">Title</label><textarea ref={title} id="ed-title" className="etitle" rows={1} maxLength={120} placeholder="Untitled SOP" spellCheck value={draft.title} onChange={(e) => change({ title: e.target.value.replace(/\n/g, " ") })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); canvas.current?.focusStart(); } }} /></div>
          {note && createPortal(<Msg>{note.text}<span className="enote-act">
            {note.undo && <button type="button" className="link" onClick={() => { canvas.current?.undo(); setNote(null); }}>Undo paste</button>}
            {note.copy ? <><button type="button" className="link" onClick={() => { canvas.current?.replace(note.copy!.html); change({ title: note.copy!.title }); setNote(null); }}>Use these changes</button><button type="button" className="link" onClick={() => { dropLocal(id); setNote(null); }}>Discard</button></>
              : <button type="button" className="link" onClick={() => { setNote(null); canvas.current?.restore(); }}>Dismiss</button>}
          </span></Msg>, document.getElementById("ed-note")!)}
          <div hidden={!!diff}><Stage html={start} /></div>
          {diff && <div className="ediff"><p className="ediffsum">{diff.text}</p><div className="prose" dangerouslySetInnerHTML={{ __html: diff.html || "<p>No text yet.</p>" }} /></div>}
          <p className="efoot"><span className="ewords">{words.toLocaleString("en-GB")} {words === 1 ? "word" : "words"} · {Math.max(1, Math.round(words / 200))} min read{words > LONG_WORDS && <> <span className="ewarn">Long SOPs are hard to follow. Consider splitting this one.</span></>}</span></p>
          <p id="ed-hint" className="sr">Type / on an empty line for headings, lists and tables. Alt+F10 goes to the toolbar, or to the small toolbar when text is selected. Escape, then Tab, leaves the editor.</p>
        </div>
        <aside className="eside" aria-label="Outline and checks">
          <section><h2>Outline</h2><ol className="eoutline">{heads.length ? canvas.current?.headings().map((h, i) => <li key={i} className={`l${h.tagName[1]}`}><button type="button" onClick={() => canvas.current?.goTo(h)}>{heads[i] || "Empty heading"}</button></li>) : <li className="emuted">Headings you add show here.</li>}</ol></section>
          <section><h2>Checks <span className={cx("count ck-count", errors && "red")}>{checks.length || ""}</span></h2><div className="ecklist eckl" aria-live="polite"><CheckList checks={checks} here="write" onFix={onStep} /></div></section>
          {imported && <section className="eimport"><h2>Import</h2><ImportLines d={imported} /><button type="button" className="link" onClick={onImport}>See what changed</button></section>}
        </aside>
      </div>
      <input ref={picker} type="file" hidden accept=".docx,.md,.markdown,.txt" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
      {dialog === "table" && <TableDialog onClose={() => setDialog(null)} onInsert={(c, r, h) => { setDialog(null); setTimeout(() => canvas.current?.insertTable(c, r, h), 0); }} />}
      {dialog === "keys" && <ShortcutsDialog editor onClose={() => setDialog(null)} />}
      {dialog === "why" && <Dialog title="Why can’t I change colours?" onClose={() => setDialog(null)} foot={<Btn variant="pri" onClick={() => setDialog(null)}>OK</Btn>}><p className="dlg-intro">Admins set one style for every SOP, so they’re easy to read and search. Use headings for structure and bold for emphasis.</p></Dialog>}
      {file && <Confirm title="Replace all the content of this draft?" ok="Replace content" onClose={() => setFile(null)} onOk={() => { const { r } = file; setFile(null); canvas.current?.replace(r.html); const gone = describe(r.report).removed.map((x) => x.label); toast(`Content replaced. ${gone.length ? `${gone.join(", ")} removed.` : "Nothing needed changing."}`); }}>
        <p className="dlg-intro">We converted “{file.name}”. Its text replaces everything in the editor. The title and details stay the same. You can undo this with Ctrl+Z.</p></Confirm>}
    </>
  );
}
function ImportLines({ d }: { d: ImportSummary }) {
  const lines = [...d.removed.map((x) => `Removed ${x.label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}.`), ...d.changed.map((t) => t.split(/(?<=\.) /)[0]), ...(d.formatting ? ["Colours, fonts and text sizes were removed."] : [])];
  return lines.length ? <ul className="eimp-list">{lines.map((l) => <li key={l}>{l}</li>)}</ul> : <p>Nothing needed changing.</p>;
}
function TableDialog({ onClose, onInsert }: { onClose: () => void; onInsert: (cols: number, rows: number, header: boolean) => void }) {
  const [cols, setCols] = useState("3"), [rows, setRows] = useState("3"), [header, setHeader] = useState(true), [error, setError] = useState<{ cols?: string; rows?: string }>({}), ok = (v: string) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 10;
  const save = () => { if (!ok(cols)) return setError({ cols: "Choose 1 to 10 columns." }); if (!ok(rows)) return setError({ rows: "Choose 1 to 10 rows." }); onInsert(Number(cols), Number(rows), header); };
  return (
    <Dialog title="Insert a table" sub="Up to 10 columns and 10 rows. You can add more later." onClose={onClose} onSubmit={save} foot={<><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" variant="pri">Insert table</Btn></>}>
      <div className="form"><TextField label="Columns" type="number" min={1} max={10} value={cols} onValue={setCols} error={error.cols} /><TextField label="Rows" type="number" min={1} max={10} value={rows} onValue={setRows} error={error.rows} help="Not counting the header row." />
        <label className="check echk full"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} /><span>The first row is a header row</span></label></div>
    </Dialog>
  );
}
