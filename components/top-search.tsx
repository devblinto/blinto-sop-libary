"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { libraryQuery } from "@/lib/library-query";
import type { SearchResult } from "@/lib/search-types";
import { Icon } from "./ui";
import { useApp } from "./app-context";

/** Search in the top bar: quick results as you type, Enter for the Library. On the Library page it filters the page instead. */
export function TopSearch({ children }: { children: ReactNode }) {
  const router = useRouter(), inLibrary = usePathname() === "/library", { org } = useApp();
  const libQ = useSyncExternalStore(libraryQuery.subscribe, libraryQuery.get, () => "");
  const [q, setQ] = useState(""), [res, setRes] = useState<{ q: string; r: SearchResult } | null>(null), [pop, setPop] = useState(false), [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null), openBtn = useRef<HTMLButtonElement>(null), box = useRef<HTMLFormElement>(null);
  const path = usePathname();
  useEffect(() => { setPop(false); setOpen(false); setQ(""); }, [path]);

  useEffect(() => {
    if (inLibrary || !q.trim()) return;
    const ac = new AbortController(), t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ac.signal });
        if (r.ok) setRes({ q, r: await r.json() });
      } catch { /* a newer search replaced this one, or we're offline */ }
    }, 120);
    return () => { clearTimeout(t); ac.abort(); };
  }, [q, inLibrary]);
  useEffect(() => {
    const keys = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement, typing = t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
      if ((e.key === "/" && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !t.isContentEditable)) {
        e.preventDefault(); setOpen(true); setTimeout(() => { input.current?.focus(); input.current?.select(); }, 0);
      }
    };
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setPop(false); };
    document.addEventListener("keydown", keys);
    document.addEventListener("click", out);
    return () => { document.removeEventListener("keydown", keys); document.removeEventListener("click", out); };
  }, []);
  // On phones the search opens across the header. The rest of the header hides (styles/sop.css).
  useEffect(() => { box.current?.closest(".top")?.classList.toggle("searchopen", open); }, [open]);
  const close = () => { setOpen(false); setPop(false); openBtn.current?.focus(); };

  function keys(e: KeyboardEvent) {
    const links = [...(box.current?.querySelectorAll<HTMLElement>(".qpop a") ?? [])], i = links.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.stopPropagation(); if (pop) { setPop(false); input.current?.focus(); } else if (open) close(); }
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && pop && links.length) { e.preventDefault(); (links[i + (e.key === "ArrowDown" ? 1 : -1)] ?? input.current)?.focus(); }
  }
  const show = !inLibrary && pop && !!q.trim() && res?.q.trim() !== "" && !!res;
  const found = show ? res.r.hits : [], top = found.slice(0, 6);
  const groups = (["sop", "policy"] as const).map((t) => ({ t, rows: top.filter((d) => d.type === t), n: found.filter((d) => d.type === t).length })).filter((g) => g.rows.length).sort((a, b) => top.indexOf(a.rows[0]) - top.indexOf(b.rows[0]));
  const all = `/library?q=${encodeURIComponent(q.trim())}`;

  return (
    <>
      <form ref={box} className="search topsearch" id="topsearch" role="search" onKeyDown={keys} onSubmit={(e) => { e.preventDefault(); if (inLibrary) { if (matchMedia("(max-width: 767px)").matches) input.current?.blur(); } else { setPop(false); router.push(all); } }}>
        <Icon name="search" /><label className="sr" htmlFor="q">Search policies and SOPs</label>
        <input ref={input} id="q" name="q" type="search" placeholder="Search policies & SOPs" autoComplete="off" value={inLibrary ? libQ : q} aria-controls="qpop" aria-expanded={show}
          onChange={(e) => { if (inLibrary) libraryQuery.set(e.target.value); else { setQ(e.target.value); setPop(true); } }} onFocus={() => setPop(true)} />
        <button type="button" className="iconbtn search-x" onClick={close} aria-label="Close search"><Icon name="close" size={20} /></button>
        <div className="qpop" id="qpop" role="listbox" aria-label="Search results" hidden={!show}>
          {show && <>
            {res.r.corrected && <p className="qhint">Showing results for <b>{res.r.corrected}</b></p>}
            {groups.map((g) => (
              <div key={g.t} className="qgrp" role="group" aria-label={g.t === "policy" ? "Policies" : "SOPs"}>
                <p className="qsec"><span>{g.t === "policy" ? "Policies" : "SOPs"}</span><span aria-label={`${g.n} found`}>{g.n}</span></p>
                {g.rows.map((d) => <Link key={d.slug} role="option" aria-selected={false} href={`/sop/${d.slug}`}><span className="qtile"><Icon name="document" /></span><span><b>{d.title.join("")}</b><small>{org.deptName(d.deptId)}</small></span></Link>)}
              </div>
            ))}
            {found.length ? <Link className="qall" href={all}>See all {found.length} results</Link> : <p className="qhint">No documents match "{q.trim()}". <Link className="link" href={all}>Search the library</Link></p>}
          </>}
        </div>
      </form>
      <div className="actions">
        <button ref={openBtn} type="button" className="iconbtn ph-only" onClick={() => { setOpen(true); setTimeout(() => input.current?.focus(), 30); }} aria-label="Search" aria-controls="topsearch" aria-expanded={open}><Icon name="search" size={20} /></button>
        {children}
      </div>
    </>
  );
}
