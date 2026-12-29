"use client";
import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Btn, Icon, cx } from "./ui";

type Props = { title: string; sub?: ReactNode; wide?: boolean; className?: string; foot?: ReactNode; onClose: () => void; onSubmit?: () => void; children: ReactNode };

/** A dialog. The page behind it can't be reached until it closes, and focus goes back to where it was. */
export function Dialog({ title, sub, wide, className, foot, onClose, onSubmit, children }: Props) {
  const box = useRef<HTMLDivElement>(null), close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const app = document.getElementById("app"), back = document.activeElement as HTMLElement | null;
    if (app) app.inert = true;
    (box.current?.querySelector<HTMLElement>("[data-autofocus], .inp:not(.selnative), .selbtn, footer .btn") ?? box.current)?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); close.current(); } };
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("keydown", esc);
      if (app && document.querySelectorAll("#overlay .back").length <= 1) app.inert = false;
      if (back && document.contains(back)) back.focus({ preventScroll: true });
    };
  }, []);
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit?.(); };
  return createPortal(
    <div className="back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className={cx("dlg", wide && "wide", className)} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div><button type="button" className="iconbtn sm" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>
        <form noValidate onSubmit={submit}><div className="body">{children}</div>{foot && <footer>{foot}</footer>}</form>
      </div>
    </div>,
    document.getElementById("overlay")!,
  );
}

export function Confirm({ title, ok, danger, busy, onOk, onClose, children, sub }: { title: string; ok: string; danger?: boolean; busy?: boolean; onOk: () => void; onClose: () => void; children: ReactNode; sub?: ReactNode }) {
  return (
    <Dialog title={title} sub={sub} className="wf-dlg" onClose={onClose} onSubmit={onOk} foot={<><Btn onClick={onClose}>Cancel</Btn><Btn type="submit" variant={danger ? "danger" : "pri"} disabled={busy}>{ok}</Btn></>}>
      {children}
    </Dialog>
  );
}
