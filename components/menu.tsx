"use client";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { IconName } from "@/lib/icons";
import { Icon, cx } from "./ui";

export type MenuItem = { icon?: IconName; label: string; href?: string; onPick?: () => void; danger?: boolean } | "divider";

/** A button with a menu. Arrow keys, Home and End move, Escape closes and goes back to the button. */
export function Menu({ items, button, buttonClass, buttonLabel, menuClass, menuLabel, head, wrap }: {
  items: MenuItem[]; button: ReactNode; buttonClass: string; buttonLabel?: string; menuClass: string; menuLabel: string; head?: ReactNode;
  /** Draws the button and menu inside their box, told whether the menu is open. */
  wrap?: (open: boolean, children: ReactNode) => ReactNode;
}) {
  const [open, setOpen] = useState<false | "first" | "last">(false), [up, setUp] = useState(false);
  const id = useId(), btn = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const list = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
  const shut = (focus: boolean) => { setOpen(false); if (focus) btn.current?.focus(); };

  useLayoutEffect(() => {
    if (!open || !menu.current || !btn.current) return;
    const r = menu.current.getBoundingClientRect();
    setUp(menuClass.includes("dmenu") && r.bottom > innerHeight - 8 && btn.current.getBoundingClientRect().top > r.height + 72);
    const l = list();
    (open === "last" ? l[l.length - 1] : l[0])?.focus({ preventScroll: true });
  }, [open, menuClass]);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("click", out);
    return () => document.removeEventListener("click", out);
  }, [open]);

  function keys(e: KeyboardEvent) {
    const l = list(), i = l.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(true); }
    else if (e.key === "Tab") setOpen(false);
    else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      l[e.key === "Home" ? 0 : e.key === "End" ? l.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length]?.focus();
    }
  }
  const body = (
    <>
      <button ref={btn} type="button" className={buttonClass} aria-haspopup="menu" aria-expanded={!!open} aria-controls={id} aria-label={buttonLabel} onClick={() => setOpen(open ? false : "first")}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setOpen(e.key === "ArrowUp" ? "last" : "first"); } }}>{button}</button>
      <div ref={menu} id={id} className={cx("smenu", menuClass, up && "up")} role="menu" aria-label={menuLabel} hidden={!open} onKeyDown={keys}>
        {open && <>
          {head}
          {items.map((it, i) => {
            if (it === "divider") return <div key={i} className="mdiv" role="separator" />;
            const inner = <>{it.icon && <Icon name={it.icon} />}<span>{it.label}</span></>, p = { role: "menuitem", tabIndex: -1, className: cx("mi", it.danger && "danger") };
            return it.href ? <Link key={i} href={it.href} {...p} onClick={() => setOpen(false)}>{inner}</Link>
              : <button key={i} type="button" {...p} onClick={() => { shut(true); it.onPick?.(); }}>{inner}</button>;
          })}
        </>}
      </div>
    </>
  );
  return wrap ? wrap(!!open, body) : body;
}
/** "More actions" on a row or a tile. */
export function MoreMenu({ title, items, className }: { title: string; items: MenuItem[]; className?: string }) {
  return <Menu items={items} button={<Icon name="more" />} buttonClass="iconbtn sm dmbtn" buttonLabel={`More actions for ${title}`} menuClass="dmenu" menuLabel={title}
    wrap={(open, children) => <div className={cx("dmore", className, open && "open")}>{children}</div>} />;
}
