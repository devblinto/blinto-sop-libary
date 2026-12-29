"use client";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon, cx } from "./ui";

export type Option = { value: string; label: string; disabled?: boolean };
type Props = {
  id?: string; value: string; onChange: (v: string) => void; options: Option[]; label: string;
  /** Shown while nothing is chosen. */
  placeholder?: string;
  /** Toolbar size, where "" is a real choice such as "Any type". */
  filter?: boolean; describedBy?: string; invalid?: boolean; disabled?: boolean;
};

/** Tasky's dropdown: a button and a list, worked with the mouse, arrow keys or typing. */
export function Select({ id, value, onChange, options, label, placeholder, filter, describedBy, invalid, disabled }: Props) {
  const [open, setOpen] = useState(false), [side, setSide] = useState({ r: false, up: false, max: 0 });
  const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", timer: 0 });
  const chosen = options.find((o) => o.value === value), shown = filter ? options : options.filter((o) => o.value !== "");
  const text = chosen?.label ?? placeholder ?? "";
  const items = () => [...(pop.current?.querySelectorAll<HTMLButtonElement>("[role=option]") ?? [])];
  const shut = (focus = true) => { setOpen(false); if (focus) btn.current?.focus(); };
  const pick = (o: Option) => { if (o.disabled) return; shut(); if (o.value !== value) onChange(o.value); };

  useLayoutEffect(() => {
    const p = pop.current, b = btn.current;
    if (!open || !p || !b) return;
    const r = p.getBoundingClientRect(), at = b.getBoundingClientRect();
    // A dialog that scrolls cuts the list off at its own edges, not the window's.
    let clip = b.parentElement;
    while (clip && !/auto|scroll/.test(getComputedStyle(clip).overflowY)) clip = clip.parentElement;
    const edge = clip?.closest(".dlg") ? clip.getBoundingClientRect() : null;
    const below = Math.min(innerHeight, edge?.bottom ?? innerHeight) - at.bottom - 12, above = at.top - Math.max(0, edge?.top ?? 0);
    const tight = below < r.height, up = tight && (below < 160 || !!edge) && above > r.height + (edge ? 6 : 16);
    setSide({ r: r.right > innerWidth - 8, up, max: tight && !up ? Math.max(below, 120) : 0 });
    (p.querySelector<HTMLElement>("[aria-selected=true]") ?? items()[0])?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", out);
    return () => document.removeEventListener("pointerdown", out);
  }, [open]);

  function keys(e: KeyboardEvent) {
    if (!open) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); } return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return shut(); }
    if (e.key === "Tab") return shut();
    const list = items(), i = list.indexOf(document.activeElement as HTMLButtonElement);
    const n = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (n !== undefined) { e.preventDefault(); list[n]?.focus(); return; }
    if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey) {
      const t = typed.current;
      clearTimeout(t.timer);
      t.text += e.key.toLowerCase();
      t.timer = window.setTimeout(() => { t.text = ""; }, 600);
      list.find((x) => x.textContent?.trim().toLowerCase().startsWith(t.text))?.focus();
    }
  }
  return (
    <div className={cx("selw", filter && "selsm")} ref={box} onKeyDown={keys} onBlur={(e) => { if (open && e.relatedTarget && !box.current?.contains(e.relatedTarget)) setOpen(false); }}>
      <select className="inp selnative" aria-hidden="true" tabIndex={-1} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={invalid || undefined}>
        {!chosen && <option value={value} />}
        {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
      </select>
      <button ref={btn} id={id} type="button" className="selbtn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${text}`} aria-describedby={describedBy} aria-invalid={invalid || undefined} disabled={disabled} onClick={() => (open ? shut() : setOpen(true))}>
        <span className={value ? undefined : "ph"}>{text}</span><Icon name="chevdown" size={14} />
      </button>
      <div ref={pop} className={cx("selpop", side.r && "r", side.up && "up")} role="listbox" aria-label={label} hidden={!open} style={side.max ? { maxHeight: side.max } : undefined}>
        {open && shown.map((o) => (
          <button key={o.value} type="button" role="option" tabIndex={-1} aria-selected={o.value === value} aria-disabled={o.disabled || undefined} onClick={() => pick(o)}>
            <span>{o.label}</span>{o.value === value && <Icon name="check" />}
          </button>
        ))}
      </div>
    </div>
  );
}
