"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { squash } from "@/lib/text";
import type { Heading } from "@/server/reader";
import { useApp } from "./app-context";
import { AuthorDialog, ReportDialog, useCopy, usePropose } from "./doc-actions";
import { Prose, flash, goTo, markWideTables } from "./prose";
import { Btn, Chip, Icon, LinkBtn, cx } from "./ui";

type Doc = { slug: string; title: string; deptId: string; ownerId: string; version: string };
/** The section being read, for a problem report. */
const section = () => document.querySelector(".toclist a[aria-current]")?.textContent ?? "";

export function SopActions({ doc, revId, old, version, changes, compare, canUpdate, mine, mineEditable }: {
  doc: Doc; revId: string; old: boolean; version: string; changes: string | null; compare: string | null; canUpdate: boolean; mine: string | null; mineEditable: boolean;
}) {
  const { me } = useApp(), [copy, copyDialog] = useCopy(), [propose, proposeDialog] = usePropose(), [open, setOpen] = useState(false), [dialog, setDialog] = useState<"author" | "report" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: globalThis.MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.querySelector<HTMLElement>(".moretog")?.focus(); } };
    box.current?.querySelector<HTMLElement>("#sopmore .btn")?.focus();
    document.addEventListener("click", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("click", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  const pick = (f: () => void) => () => { setOpen(false); f(); };
  return (
    <div className={cx("sopacts", old && "old")} ref={box}>
      {old && <><LinkBtn variant="pri gocur" href={`/sop/${doc.slug}`}>Go to the current version</LinkBtn><LinkBtn variant="cmpcur" icon="updown" href={compare!}>Compare with current</LinkBtn></>}
      <button type="button" className="iconbtn moretog" aria-label="More actions" aria-expanded={open} aria-controls="sopmore" onClick={() => setOpen(!open)}><Icon name="more" size={18} /></button>
      <div className={cx("moreacts", open && "open")} id="sopmore">
        <Btn icon="copylink" onClick={pick(() => copy(old ? `/sop/${doc.slug}/v/${version}` : `/sop/${doc.slug}`))}>Copy link</Btn>
        <LinkBtn icon="clock" href={`/sop/${doc.slug}/history`}>Version history</LinkBtn>
        {changes && <LinkBtn icon="updown" href={changes} variant={old ? "monly" : undefined}>{old ? `What changed in ${version}` : "What changed"}</LinkBtn>}
        {!old && me.owner && <Btn icon="person" onClick={pick(() => setDialog("author"))}>Change author</Btn>}
        <Btn icon="warning" variant="monly" onClick={pick(() => setDialog("report"))}>Report a problem</Btn>
      </div>
      {mine ? <LinkBtn icon="edit" variant="propose" href={mine}>{mineEditable ? "Continue your update" : "See your update"}</LinkBtn> : canUpdate && <Btn icon="edit" variant="propose" onClick={() => propose(doc, section())}>Propose an update</Btn>}
      {copyDialog}{proposeDialog}
      {dialog === "author" && <AuthorDialog sops={[{ id: revId, title: doc.title, ownerId: doc.ownerId, state: "published" }]} onClose={() => setDialog(null)} />}
      {dialog === "report" && <ReportDialog doc={doc} section={section()} onClose={() => setDialog(null)} />}
    </div>
  );
}
export function SopReport({ doc }: { doc: Doc }) {
  const [open, setOpen] = useState(false);
  return <><Btn icon="warning" onClick={() => setOpen(true)}>Report a problem</Btn>{open && <ReportDialog doc={doc} section={section()} onClose={() => setOpen(false)} />}</>;
}

/** The SOP's text with "On this page", checklists that remember your ticks on this device, and links to every heading. */
export function SopBody({ html, toc, ticksKey, path, old, head, foot }: { html: string; toc: Heading[]; ticksKey: string; path: string; old: string | null; head: ReactNode; foot: ReactNode }) {
  const { toast } = useApp(), [copy, copyDialog] = useCopy(), [active, setActive] = useState(toc[0]?.id ?? ""), [open, setOpen] = useState(false);
  const page = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null), rail = useRef<HTMLElement>(null), panel = useRef<HTMLElement>(null), tocBtn = useRef<HTMLButtonElement>(null);
  const ids = useMemo(() => toc.map((h) => h.id), [toc]);

  // The heading above the reading line is the current one. At the end of the page it's the last one in view.
  useEffect(() => {
    const targets = ids.map((id) => document.getElementById(id)).filter((t): t is HTMLElement => !!t);
    if (!targets.length) return;
    let frame = 0;
    const spy = () => {
      frame = 0;
      const top = (t: Element) => t.getBoundingClientRect().top, atEnd = scrollY > 0 && !!end.current && top(end.current) < innerHeight;
      const seen = targets.filter((t) => top(t) <= (atEnd ? innerHeight - 64 : innerHeight * 0.3));
      setActive((seen[seen.length - 1] ?? targets[0]).id);
    };
    const on = () => { frame ||= requestAnimationFrame(spy); };
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    spy();
    return () => { removeEventListener("scroll", on); removeEventListener("resize", on); cancelAnimationFrame(frame); };
  }, [ids]);
  useEffect(() => {
    const a = rail.current?.offsetParent && rail.current.querySelector<HTMLElement>("a[aria-current]"), r = rail.current;
    if (a && r && (a.offsetTop < r.scrollTop + 48 || a.offsetTop > r.scrollTop + r.clientHeight - 48)) r.scrollTop = a.offsetTop - r.clientHeight / 3;
  }, [active]);

  // Ticks are kept per version, on this device only.
  useEffect(() => {
    const boxes = [...(page.current?.querySelectorAll<HTMLInputElement>(".sopbody input[data-i]") ?? [])];
    let saved: number[] = [];
    try { const v = JSON.parse(localStorage.getItem(ticksKey) ?? "[]"); if (Array.isArray(v)) saved = v; } catch { /* nothing saved */ }
    boxes.forEach((b) => { b.checked = saved.includes(Number(b.dataset.i)); });
    const body = page.current?.querySelector(".sopbody"), save = () => {
      try { localStorage.setItem(ticksKey, JSON.stringify(boxes.filter((b) => b.checked).map((b) => Number(b.dataset.i)))); } catch { toast("Your ticks couldn't be saved on this device."); }
    };
    body?.addEventListener("change", save);
    const off = page.current ? markWideTables(page.current) : undefined;
    return () => { body?.removeEventListener("change", save); off?.(); };
  }, [html, ticksKey, toast]);
  // A link to a section lands on it once the fonts are in, and marks it.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1)), t = id && document.getElementById(id);
    if (!t || !page.current?.contains(t)) return;
    const land = () => t.scrollIntoView({ block: "start" });
    land(); flash(t);
    const y = scrollY;
    void document.fonts?.ready.then(() => { if (Math.abs(scrollY - y) < 2) land(); });
  }, [html]);
  useEffect(() => {
    if (!open) return;
    const p = panel.current!, out = (e: globalThis.MouseEvent) => { if (!p.contains(e.target as Node) && !tocBtn.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); tocBtn.current?.focus(); } };
    p.style.maxHeight = `${Math.max(200, innerHeight - tocBtn.current!.getBoundingClientRect().bottom - 16)}px`;
    p.querySelector<HTMLElement>("a[aria-current]")?.focus({ preventScroll: true });
    document.addEventListener("click", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("click", out); document.removeEventListener("keydown", esc); };
  }, [open]);

  const jump = (id: string) => (e: MouseEvent) => { if (goTo(id)) { e.preventDefault(); setOpen(false); history.replaceState(history.state, "", `#${id}`); } };
  const list = (cls: string) => <ol className={`toclist ${cls}`}>{toc.map((h) => <li key={h.id} className={`l${h.level}`}><a href={`#${h.id}`} onClick={jump(h.id)} aria-current={h.id === active ? "true" : undefined}>{h.text}</a></li>)}</ol>;
  function onClick(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest('[data-rd="hlink"]'), h = b?.closest("h2,h3,h4,h5,h6");
    if (h) copy(`${path}#${h.id}`, `Link to “${squash((h.textContent ?? "").replace(/#$/, ""))}” copied.`);
  }
  return (
    <div className={cx("sopgrid", !toc.length && "notoc")} ref={page}>
      <article className="sopmain" aria-labelledby="soptitle">
        {head}
        {!!toc.length && <div className="tocbar"><button ref={tocBtn} type="button" className="tocbtn" aria-expanded={open} aria-controls="tocpanel" onClick={() => setOpen(!open)}><span className="toclab">On this page:</span><span className="toccur">{toc.find((h) => h.id === active)?.text}</span><Icon name="chevdown" /></button>
          <nav ref={panel} className={cx("tocpanel", open && "open")} id="tocpanel" aria-label="On this page" hidden={!open}>{list("tl-bar")}</nav></div>}
        <div onClick={onClick}><Prose className="sopbody" html={html} /></div>
        <div className="sopend" ref={end} aria-hidden="true" />
        {foot}
      </article>
      {!!toc.length && <aside className="soprail" ref={rail} aria-label="On this page">{old && <p className="railold"><Chip tone="warn">Version {old}</Chip><Link className="link" href={path.replace(/\/v\/.*$/, "")}>Go to the current version</Link></p>}<h2 className="railh">On this page</h2>{list("tl-rail")}</aside>}
      {copyDialog}
    </div>
  );
}
