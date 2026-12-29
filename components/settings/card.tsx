"use client";
import { useId, useRef, type ReactNode } from "react";
import { Icon, cx } from "../ui";

/** A settings card. The (i) beside the title explains it, on hover, focus and tap. */
export function SettingsCard({ title, tip, right, className, children }: { title: string; tip?: string; right?: ReactNode; className?: string; children: ReactNode }) {
  const id = useId(), btn = useRef<HTMLButtonElement>(null);
  // The tooltip stays on screen: near an edge it moves sideways.
  const place = () => {
    const t = btn.current?.querySelector<HTMLElement>(".tip");
    if (!t) return;
    t.style.setProperty("--tip-x", "0px");
    const r = t.getBoundingClientRect(), dx = r.left < 12 ? 12 - r.left : r.right > innerWidth - 12 ? innerWidth - 12 - r.right : 0;
    t.style.setProperty("--tip-x", `${Math.round(dx)}px`);
  };
  return (
    <section className={cx("card scard", className)}><header><h2>{title}</h2>
      {tip && <button ref={btn} type="button" className="infotip" aria-label={`About ${title}`} aria-describedby={id} onMouseEnter={place} onFocus={place}><Icon name="info" size={14} /><span className="tip" role="tooltip" id={id}>{tip}</span></button>}
      {right && <div className="right">{right}</div>}</header>{children}</section>
  );
}
