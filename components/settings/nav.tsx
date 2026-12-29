"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** The Settings sections. On phones they scroll sideways, with the open one in view. */
export function SettingsNav({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { const n = ref.current, a = n?.querySelector<HTMLElement>("[aria-current]"); if (n && a) n.scrollLeft = Math.max(0, a.offsetLeft - n.offsetLeft + a.offsetWidth - n.clientWidth); });
  return <nav ref={ref} className="setnav wf-atabs" aria-label="Settings sections"><p className="setcap" aria-hidden="true">Library settings</p>{children}</nav>;
}
