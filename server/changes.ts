import "./dom";
import { diffHTML } from "@/lib/html/diff";
import { all, parseBody } from "@/lib/html/dom";
import { squash } from "@/lib/text";
import { readerLinks } from "./reader";

export type ChangedSection = { title: string; first: string; add: number; del: number; chg: number };
/** The difference between two versions, with a stop at every change and a list of the sections they're in. */
export function changesBetween(from: string, to: string) {
  const d = diffHTML(from, to), box = parseBody(d.html), sections: ChangedSection[] = [];
  let heading = "", key: Element | null = null, last: Element | null | undefined, n = 0;
  readerLinks(box);
  for (const el of all("h2,h3,h4,h5,h6,.dadd,.ddel,.dchg", box)) {
    if (/^H[2-6]$/.test(el.tagName)) { heading = squash(el.textContent ?? ""); key = el; }
    const kind = el.classList.contains("dadd") ? "add" : el.classList.contains("ddel") ? "del" : el.classList.contains("dchg") ? "chg" : null;
    if (!kind) continue;
    el.id = `chg-${++n}`;
    (el.tagName === "TR" ? el.firstElementChild : el)?.insertAdjacentHTML("afterbegin", `<span class="sr">${{ add: "Added", del: "Removed", chg: "Edited" }[kind]}: </span>`);
    if (last === undefined || last !== key) { sections.push({ title: heading || "Before the first heading", first: el.id, add: 0, del: 0, chg: 0 }); last = key; }
    sections[sections.length - 1][kind]++;
  }
  return { ...d, html: box.innerHTML, list: sections, total: n };
}
