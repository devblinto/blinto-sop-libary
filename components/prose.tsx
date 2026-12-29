"use client";
import { useRouter } from "next/navigation";
import { memo, useMemo, type MouseEvent } from "react";
import { iconHtml, cx } from "./ui";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export function flash(el: HTMLElement) {
  if (calm()) return;
  el.classList.remove("rdflash");
  void el.offsetWidth;
  el.classList.add("rdflash");
  setTimeout(() => el.classList.remove("rdflash"), 1300);
}
export function goTo(id: string) {
  const t = id && document.getElementById(id);
  if (!t) return false;
  t.scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: "start" });
  if (!t.hasAttribute("tabindex")) t.tabIndex = -1;
  t.focus({ preventScroll: true });
  flash(t);
  return true;
}
/** Wide tables scroll in their own box, with a hint and a tab stop. */
export function markWideTables(root: HTMLElement) {
  const tables = [...root.querySelectorAll<HTMLTableElement>(".prose table")];
  if (!tables.length) return undefined;
  const check = () => tables.forEach((t, i) => {
    const over = t.scrollWidth > t.clientWidth + 1;
    let hint = t.previousElementSibling?.classList.contains("tblhint") ? (t.previousElementSibling as HTMLElement) : null;
    t.classList.toggle("scrolls", over);
    if (over && !hint) {
      const cols = Math.max(...[...t.rows].map((r) => [...r.cells].reduce((n, c) => n + c.colSpan, 0)));
      hint = document.createElement("p");
      hint.className = "tblhint";
      hint.id = `tblhint${i}`;
      hint.innerHTML = `${iconHtml("chevright", 14)}<span>Scroll sideways to see all ${cols} columns</span>`;
      t.before(hint);
    }
    if (hint) hint.hidden = !over;
    if (over) { t.tabIndex = 0; t.setAttribute("aria-describedby", hint!.id); } else { t.removeAttribute("tabindex"); t.removeAttribute("aria-describedby"); }
  });
  check();
  const ro = new ResizeObserver(check);
  ro.observe(root);
  return () => ro.disconnect();
}

/** SOP text. The HTML comes from the server, which cleans everything it stores. Links to other SOPs open in place. */
export const Prose = memo(function Prose({ html, className }: { html: string; className?: string }) {
  const router = useRouter(), inner = useMemo(() => ({ __html: html }), [html]);
  function onClick(e: MouseEvent) {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
    if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || a.target) return;
    const href = a.getAttribute("href")!;
    if (href.startsWith("#")) { if (goTo(decodeURIComponent(href.slice(1)))) { e.preventDefault(); history.replaceState(history.state, "", href); } }
    else if (href.startsWith("/")) { e.preventDefault(); router.push(href); }
  }
  return <div className={cx("prose", className)} onClick={onClick} dangerouslySetInnerHTML={inner} />;
});
