// Gets one version of an SOP ready to read, and to search.
import "./dom";
import { HEADS, all, parseBody } from "@/lib/html/dom";
import { esc, slugify, squash } from "@/lib/text";

export type Heading = { level: number; id: string; text: string };
export type Section = { id: string; title: string; text: string };

function withHeadings(box: HTMLElement): Heading[] {
  const used = new Set(all("[id]", box).map((e) => e.id));
  return all(HEADS, box).map((h) => {
    if (!h.id) {
      const base = slugify(h.textContent) || "section";
      let id = base;
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
      used.add(id);
      h.id = id;
    }
    return { level: Number(h.tagName[1]), id: h.id, text: squash(h.textContent ?? "") };
  });
}
/** The text under each heading, so a search result can link to the section that matched. */
export function sectionsOf(html: string): Section[] {
  const box = parseBody(html), out: Section[] = [];
  withHeadings(box);
  let cur: Section | null = null;
  for (const el of [...box.children]) {
    if (/^H[2-6]$/.test(el.tagName)) { cur = { id: el.id, title: squash(el.textContent ?? ""), text: "" }; out.push(cur); }
    else if (cur) cur.text = squash(`${cur.text} ${blockText(el)}`);
  }
  return out;
}
/** Text with a space between blocks, so "Purpose" and "Test" in two rows aren't one word. */
export function blockText(root: Element) {
  return squash([...root.querySelectorAll("*")].length ? walkText(root) : (root.textContent ?? ""));
}
const walkText = (n: Node): string => [...n.childNodes].map((c) => (c.nodeType === 3 ? c.textContent : `${/^(LI|TD|TH|P|TR|BR|H[1-6]|UL|OL)$/.test((c as Element).tagName) ? " " : ""}${walkText(c)}`)).join("");

/** Links to other sites open in a new tab, and say so. */
export function readerLinks(box: HTMLElement) {
  for (const a of all("a[href]", box)) {
    if (!/^https?:/i.test(a.getAttribute("href")!)) continue;
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
    a.insertAdjacentHTML("beforeend", '<span class="sr"> (opens in a new tab)</span>');
  }
}
export function readerDoc(html: string) {
  const box = parseBody(html), doc = box.ownerDocument, heads = withHeadings(box);
  readerLinks(box);
  // Checklists can be ticked. The whole row is the label.
  let ticks = 0;
  for (const inp of all("li input", box)) {
    const host = inp.parentNode as HTMLElement, label = doc.createElement("label"), span = doc.createElement("span");
    inp.removeAttribute("disabled");
    inp.setAttribute("data-i", String(ticks++));
    for (let n = inp.nextSibling; n && !(n.nodeType === 1 && /^(UL|OL|TABLE|P)$/.test((n as Element).tagName));) { const nx = n.nextSibling; span.appendChild(n); n = nx; }
    label.className = "tick";
    host.insertBefore(label, inp);
    label.append(inp, span);
    inp.closest("li")!.classList.add("task-list-item");
    inp.closest("ul")?.classList.add("contains-task-list");
  }
  for (const h of all(HEADS, box)) h.insertAdjacentHTML("beforeend", `<button type="button" class="hlink" data-rd="hlink" aria-label="Copy link to “${esc(squash(h.textContent ?? ""))}”"><span aria-hidden="true">#</span></button>`);
  return { html: box.innerHTML, heads };
}
/** Whether the one-line summary only repeats the SOP's opening paragraph. */
export function opensWith(html: string, excerpt: string) {
  const kids = [...parseBody(html).children], i = kids.findIndex((k) => /^(P|H[2-6])$/.test(k.tagName)), first = kids[i], p = first?.tagName === "P" ? first : kids[i + 1];
  const sum = excerpt.replace(/…$/, "").trim();
  return !!sum && p?.tagName === "P" && squash(p.textContent ?? "").startsWith(sum);
}
/** The review page leaves out an SOP's "Related resources" section. Readers still see it. */
export function withoutRelated(html: string) {
  const box = parseBody(html), h = all("h2", box).find((x) => x.parentNode === box && (/^related/i.test(x.id) || /^related (resources|documents|sops?)$/i.test(squash(x.textContent ?? ""))));
  for (let n: Element | null = h ?? null; n;) { const next: Element | null = n.nextElementSibling; n.remove(); n = next?.tagName === "H2" ? null : next; }
  return box.innerHTML;
}
