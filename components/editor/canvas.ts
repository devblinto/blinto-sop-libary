// The writing area: a small block editor on contenteditable. It only knows paragraphs, Headings 2 to 6, lists, checklists
// and tables, with bold, italic and links. There are no colour, size or font controls: reading styles are set once, for every SOP.
// Undo keeps its own snapshots, so typing, block changes, table tools and paste all undo the same way.
import { cleanHTML } from "@/lib/html/clean";
import type { IconName } from "@/lib/icons";
import { BLOCKED_MEDIA, forEditor } from "@/lib/import";
import { debounce, esc, plural, squash } from "@/lib/text";
import { iconHtml as ic } from "../ui";

export type Sop = { slug: string; title: string };
export type Host = {
  /** The page part that menus and bars are drawn in. */
  view: HTMLElement;
  ed: HTMLElement;
  title: HTMLTextAreaElement;
  sops: Sop[];
  say: (text: string) => void;
  toast: (text: string) => void;
  /** A line above the text, with Undo paste. */
  note: (text: string) => void;
  onChange: () => void;
  onSave: () => void;
  open: (what: "table" | "keys" | "why" | "discard" | "file") => void;
};
type Block = { id: string; label: string; icon: IconName; glyph?: string; md?: string; keys?: string; kw?: string };
type Item = Partial<Block> & { id: string; label: string; danger?: boolean; disabled?: boolean };
type MenuOpts = { role?: "listbox" | "menu"; label: string; title?: string; selected?: string; sizeHint?: boolean; mdOnly?: boolean; combo?: boolean; slash?: Element; empty?: string; rect?: () => { left: number; top: number; bottom: number }; onPick: (id: string) => void };
type Ctx = { top: HTMLElement | null; li: HTMLElement | null; cell: HTMLTableCellElement | null };
type Snap = { html: string; sel: [number[], number, number[], number] | null };

const BLOCKS: Block[] = [
  { id: "p", label: "Text", icon: "text", keys: "Ctrl+Alt+0", kw: "paragraph text normal body" },
  { id: "h2", label: "Heading 2", icon: "format", glyph: "H2", md: "##", kw: "heading h2 section title" },
  { id: "h3", label: "Heading 3", icon: "format", glyph: "H3", md: "###", kw: "heading h3 subsection" },
  { id: "h4", label: "Heading 4", icon: "format", glyph: "H4", md: "####", kw: "heading h4" },
  { id: "h5", label: "Heading 5", icon: "format", glyph: "H5", md: "#####", kw: "heading h5" },
  { id: "h6", label: "Heading 6", icon: "format", glyph: "H6", md: "######", kw: "heading h6 smallest" },
  { id: "ul", label: "Bulleted list", icon: "bullets", md: "-", kw: "bulleted list bullets unordered ul" },
  { id: "ol", label: "Numbered list", icon: "numbers", md: "1.", kw: "numbered list numbers ordered ol steps" },
  { id: "check", label: "Checklist", icon: "checkbox", md: "[ ]", kw: "checklist checkbox task todo tick" },
  { id: "table", label: "Table", icon: "spreadsheet", kw: "table grid rows columns" },
];
const LABEL: Record<string, string> = { ...Object.fromEntries(BLOCKS.map((b) => [b.id, b.label])), cell: "Table cell", mark: "Removed image" };
const TEXT = /^(P|H[2-6])$/, TURNS = /^(p|h[2-6]|ul|ol|check)$/;
const NO_TABLE_PHONE = "Use a computer to change table structure.";
const PROMPTS: Record<string, string> = { purpose: "Why this SOP exists, in a sentence or two.", scope: "Who and what this covers.", responsibilities: "Who does what.", policy: "The rules, one at a time.", procedure: "The steps, in order.", "related documents": "Links to other SOPs, forms or tools." };
const isPhone = () => matchMedia("(max-width: 767px)").matches;
const make = (tag: string, html = "") => { const e = document.createElement(tag); if (html) e.innerHTML = html; return e; };
const line = () => make("p", "<br>");
const all = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode) => [...root.querySelectorAll<T>(sel)];
const elOf = (n: Node) => (n.nodeType === 1 ? (n as HTMLElement) : n.parentElement!);
const len = (n: Node) => (n.nodeType === 3 ? (n as Text).length : n.childNodes.length);
const isMark = (e: Element | null) => !!e?.classList.contains("removed-mark");
const isList = (e: Element | null) => !!e && (e.tagName === "UL" || e.tagName === "OL");
const listKind = (l: Element) => (l.tagName === "OL" ? "ol" : l.classList.contains("contains-task-list") ? "check" : "ul");
function newList(kind: string) { const l = make(kind === "ol" ? "ol" : "ul"); if (kind === "check") l.className = "contains-task-list"; return l; }
function retag(el: Element, tag: string) {
  const n = document.createElement(tag);
  if (/^h[2-6]$/.test(tag) && /^H[2-6]$/.test(el.tagName) && el.id) n.id = el.id;
  if (el.className && /^(ul|ol|li)$/.test(tag)) n.className = el.className;
  n.append(...el.childNodes);
  el.replaceWith(n);
  return n;
}
const dropClass = (e: Element, c: string) => { e.classList.remove(c); if (!e.className) e.removeAttribute("class"); };

/* ---------- Saved text to canvas, and back ---------- */
function marker(kind: "video" | "image") {
  const v = kind === "video" ? "Video" : "Image";
  return `<p class="removed-mark" contenteditable="false" data-kind="${kind}" tabindex="0" aria-label="${v} removed here. Press Delete to remove this marker."><span class="mtext">${ic("warning")}${v} removed here. Describe it in words.</span><button type="button" class="mark-x" data-ed="mark-x" tabindex="-1" aria-label="Remove this marker">${ic("close")}</button></p>`;
}
function toCanvasPart(html: string) {
  const box = make("div", html);
  for (const n of [...box.childNodes]) if (n.nodeType === 8 || (n.nodeType === 3 && !n.textContent?.trim())) n.remove();
  for (const i of all("li > input", box)) { const nx = i.nextSibling; i.remove(); if (nx?.nodeType === 3) nx.textContent = nx.textContent!.replace(/^\s+/, ""); }
  for (const m of all(".removed-mark", box)) m.outerHTML = marker(/video/i.test(m.textContent ?? "") ? "video" : "image");
  for (const c of all("td,th", box)) if (!c.textContent?.trim() && !c.querySelector("br")) c.innerHTML = "<br>";
  return box;
}
export function toCanvas(html: string) {
  const box = toCanvasPart(html), kids = [...box.children];
  // An outline gets a line to write on under each heading, with a prompt.
  if (kids.length && kids.every((c) => /^H[2-6]$/.test(c.tagName))) for (const h of kids) {
    const p = line(), prompt = PROMPTS[(h.textContent ?? "").trim().toLowerCase()];
    if (prompt) p.dataset.ph = prompt;
    h.after(p);
  }
  if (!box.firstElementChild) box.append(line());
  const last = box.lastElementChild!;
  if (last.tagName === "TABLE" || isMark(last) || /^H[2-6]$/.test(last.tagName)) last.after(line());
  if (box.firstElementChild!.tagName === "TABLE") box.prepend(line());
  return box.innerHTML;
}
export function fromCanvas(ed: HTMLElement, markers = true) {
  const box = ed.cloneNode(true) as HTMLElement;
  // cleanHTML writes markers itself, from the media they stand for.
  for (const m of all(".removed-mark", box)) if (markers) m.replaceWith(document.createElement(m.dataset.kind === "video" ? "video" : "img")); else m.remove();
  for (const li of all("ul.contains-task-list > li", box)) {
    for (const x of all("input", li)) if (x.parentElement === li) x.remove();
    const c = make("input");
    c.setAttribute("type", "checkbox");
    li.prepend(c, " ");
  }
  for (const b of all("p,h2,h3,h4,h5,h6,li,td,th", box)) { const l = b.lastChild; if (l?.nodeName === "BR" && b.childNodes.length > 1) l.remove(); }
  for (const c of all("td,th", box)) if (!c.textContent?.trim() && !c.querySelector("a")) c.innerHTML = "";
  return cleanHTML(box.innerHTML, { markers: true }).html;
}

export class Canvas {
  private ed: HTMLElement;
  private view: HTMLElement;
  private off = new AbortController();
  private undoStack: Snap[] = [];
  private redoStack: Snap[] = [];
  private lastRange: Range | null = null;
  private lastKind = "";
  private lastAt = 0;
  private escaped = false;
  private plain = false;
  private dragging = false;
  private skipClick = false;
  private slashOff: Element | null = null;
  private menu: { el: HTMLElement; anchor: HTMLElement; items: Item[]; o: MenuOpts; at: number } | null = null;
  private link: HTMLElement | null = null;
  private card: HTMLElement | null = null;
  private cardFor: HTMLAnchorElement | null = null;
  private cardTimer = 0;
  private bubble!: HTMLElement;
  private tips = new Set<string>();

  constructor(private host: Host) {
    this.ed = host.ed;
    this.view = host.view;
    try { document.execCommand("defaultParagraphSeparator", false, "p"); document.execCommand("styleWithCSS", false, "false"); } catch { /* older browsers */ }
    this.normalize();
    this.wire();
  }
  destroy() {
    this.off.abort();
    clearTimeout(this.cardTimer);
    this.closeMenu();
    this.link?.remove();
    this.card?.remove();
    this.bubble.remove();
  }
  html(markers = true) { return fromCanvas(this.ed, markers); }
  headings() { return all("h2,h3,h4,h5,h6", this.ed); }
  focusStart() { this.placeAt(this.ed.firstElementChild); }
  goTo(h: HTMLElement) { h.scrollIntoView({ block: "center" }); this.placeAt(h, true); }
  /** Replaces everything, as one step to undo. */
  replace(html: string, raw = false) { this.checkpoint(); this.ed.innerHTML = raw ? html : toCanvas(html); this.placeAt(this.ed.firstElementChild); this.changed(); }
  raw() { return this.ed.innerHTML; }

  private on<K extends keyof HTMLElementEventMap>(t: EventTarget, type: K | string, f: (e: HTMLElementEventMap[K]) => void, o: AddEventListenerOptions = {}) {
    t.addEventListener(type, f as EventListener, { ...o, signal: this.off.signal });
  }
  private tip(key: string, text: string) { if (!this.tips.has(key)) { this.tips.add(key); this.host.toast(text); } }
  private say(t: string) { this.host.say(t); }
  private $<T extends HTMLElement = HTMLElement>(sel: string) { return this.view.querySelector<T>(sel); }

  /* ---------- Selection ---------- */
  private caret() {
    const s = getSelection();
    if (!s?.rangeCount) return null;
    const r = s.getRangeAt(0);
    return this.ed.contains(r.startContainer) && this.ed.contains(r.endContainer) ? r : null;
  }
  private range() { return this.caret() ?? (this.lastRange && this.ed.contains(this.lastRange.startContainer) ? this.lastRange : null); }
  private select(r: Range) { const s = getSelection()!; s.removeAllRanges(); s.addRange(r); this.lastRange = r.cloneRange(); }
  private setRange(sc: Node, so: number, ec = sc, eo = so) {
    const r = document.createRange();
    try { r.setStart(sc, Math.min(so, len(sc))); r.setEnd(ec, Math.min(eo, len(ec))); } catch { return; }
    this.select(r);
  }
  private placeAt(el: Element | null, atEnd = false) {
    if (!el) return;
    this.ed.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(!atEnd);
    this.select(r);
    const b = el.getBoundingClientRect();
    if (b.top < 120 || b.bottom > innerHeight - 40) el.scrollIntoView({ block: "center" });
  }
  restore() { this.ed.focus({ preventScroll: true }); const r = this.lastRange; if (r && this.ed.contains(r.startContainer)) this.select(r); }
  private keep<T>(fn: () => T): T {
    const r = this.range(), s = r && ([r.startContainer, r.startOffset, r.endContainer, r.endOffset] as const), out = fn();
    if (s && s[0].isConnected && s[2].isConnected && this.ed.contains(s[0])) this.setRange(...s);
    return out;
  }
  private pathOf(node: Node) {
    const p: number[] = [];
    let n: Node | null = node;
    while (n && n !== this.ed) { if (!n.parentNode) return null; p.unshift([...n.parentNode.childNodes].indexOf(n as ChildNode)); n = n.parentNode; }
    return n ? p : null;
  }
  private nodeAt(path: number[]) { let n: Node | undefined = this.ed; for (const i of path) n = n?.childNodes[i]; return n ?? null; }
  private ctxAt(node: Node): Ctx {
    if (!this.ed.contains(node) || node === this.ed) return { top: null, li: null, cell: null };
    let top: Node = node;
    while (top.parentNode !== this.ed) top = top.parentNode!;
    if (top.nodeType !== 1) return { top: null, li: null, cell: null };
    const el = elOf(node), li = el.closest("li"), cell = el.closest<HTMLTableCellElement>("td,th");
    return { top: top as HTMLElement, li: li && this.ed.contains(li) ? li : null, cell: cell && this.ed.contains(cell) ? cell : null };
  }
  private ctx(): Ctx { const r = this.range(); return r ? this.ctxAt(r.startContainer) : { top: null, li: null, cell: null }; }
  private kind(c = this.ctx()) {
    if (!c.top) return "";
    return c.cell ? "cell" : isMark(c.top) ? "mark" : c.li ? listKind(c.li.parentElement!) : c.top.tagName.toLowerCase();
  }
  private tops() {
    const r = this.range();
    if (!r) return [];
    const a = this.ctxAt(r.startContainer).top, b = this.ctxAt(r.endContainer).top, out: HTMLElement[] = [];
    for (let n: Element | null = a; n; n = n.nextElementSibling) { out.push(n as HTMLElement); if (n === b || !b) break; }
    return out;
  }

  /* ---------- Undo ---------- */
  private snap(): Snap {
    const r = this.range(), a = r && this.pathOf(r.startContainer), b = r && this.pathOf(r.endContainer);
    return { html: this.ed.innerHTML, sel: a && b ? [a, r.startOffset, b, r.endOffset] : null };
  }
  checkpoint() {
    const s = this.snap();
    if (this.undoStack[this.undoStack.length - 1]?.html !== s.html) { this.undoStack.push(s); if (this.undoStack.length > 200) this.undoStack.shift(); }
    this.redoStack = [];
    this.lastKind = "";
  }
  private back(s: Snap) {
    this.ed.innerHTML = s.html;
    this.ed.focus({ preventScroll: true });
    if (s.sel) { const a = this.nodeAt(s.sel[0]), b = this.nodeAt(s.sel[2]); if (a && b) this.setRange(a, s.sel[1], b, s.sel[3]); }
    this.lastKind = "";
    this.changed(false);
  }
  undo() {
    const cur = this.snap();
    let s = this.undoStack.pop();
    while (s && s.html === cur.html) s = this.undoStack.pop();
    if (!s) return this.say("Nothing to undo.");
    this.redoStack.push(cur); this.back(s); this.say("Undone.");
  }
  redo() {
    const s = this.redoStack.pop();
    if (!s) return this.say("Nothing to redo.");
    this.undoStack.push(this.snap()); this.back(s); this.say("Redone.");
  }

  /* ---------- Keeping the canvas to the blocks an SOP can have ---------- */
  private normalize() {
    const ed = this.ed;
    this.keep(() => {
      let wrap: HTMLElement | null = null;
      for (const n of [...ed.childNodes]) {
        if (n.nodeType === 8) { n.remove(); continue; }
        if (n.nodeType === 3 && /^[ \t\n\r]*$/.test(n.textContent!)) { if (!wrap) n.remove(); continue; }
        const tag = (n as Element).tagName;
        if (n.nodeType === 3 || !/^(P|H[1-6]|UL|OL|TABLE|DIV|BLOCKQUOTE|PRE|SECTION)$/.test(tag)) { if (!wrap) { wrap = make("p"); n.before(wrap); } wrap.appendChild(n); continue; }
        wrap = null;
        const el = n as HTMLElement;
        if (/^(DIV|BLOCKQUOTE|PRE|SECTION)$/.test(tag)) { if (el.querySelector("p,h1,h2,h3,h4,h5,h6,ul,ol,table,div")) el.replaceWith(...el.childNodes); else retag(el, "p"); }
        else if (tag === "H1") retag(el, "h2");
      }
      if (!ed.firstElementChild) ed.append(line());
      for (const li of all("ul.contains-task-list > li:not(.task-list-item)", ed)) li.classList.add("task-list-item");
      for (const li of all("ol > li.task-list-item, ul:not(.contains-task-list) > li.task-list-item", ed)) dropClass(li, "task-list-item");
      for (const e of all("[style]", ed)) e.removeAttribute("style");
      for (const f of all("font, span:not([class])", ed)) if (!f.closest(".removed-mark")) f.replaceWith(...f.childNodes);
      for (const c of all("td:empty, th:empty, li:empty", ed)) c.append(make("br"));
      const last = ed.lastElementChild!;
      if (last.tagName === "TABLE" || isMark(last)) last.after(line());
      if (ed.firstElementChild!.tagName === "TABLE") ed.prepend(line());
    });
  }
  private changed(tidy = true) { if (tidy) this.normalize(); this.host.onChange(); this.paint(); }

  /* ---------- Blocks ---------- */
  private turnInto(type: string, saved = false) {
    const c = this.ctx();
    if (!c.top) return;
    if (c.cell) { this.host.toast("Table cells hold text, bold, italic and links. Put headings and lists outside the table."); return; }
    if (type === "table") return this.host.open("table");
    const tops = this.tops().filter((t) => !isMark(t) && t.tagName !== "TABLE"), lists = ["ul", "ol", "check"];
    if (!tops.length) return;
    if (!saved) this.checkpoint();
    const target = lists.includes(type) && tops.every((t) => isList(t) && listKind(t) === type) ? "p" : type;
    let lastLi: HTMLElement | null = null;
    this.keep(() => {
      if (!lists.includes(target)) {
        for (const t of tops) if (isList(t)) this.listToBlocks(t, target); else if (t.tagName.toLowerCase() !== target) retag(t, target);
        return;
      }
      let group: HTMLElement | null = null;
      for (const t of tops) {
        if (isList(t)) { group = this.setListKind(t, target); continue; }
        const li = make("li");
        li.append(...t.childNodes);
        if (!li.firstChild) li.append(make("br"));
        if (target === "check") li.className = "task-list-item";
        if (!group || group.nextElementSibling !== t) { group = newList(target); t.before(group); }
        group.append(li);
        t.remove();
        lastLi = li;
      }
      if (group) this.mergeLists(group);
    });
    // An empty line has no text to keep the caret in, so put it in the new list item.
    const r = this.caret(), li = lastLi as HTMLElement | null;
    if (li?.isConnected && (!r || r.startContainer === this.ed)) this.placeAt(li);
    this.changed();
    this.say(LABEL[target]);
  }
  private setListKind(list: HTMLElement, kind: string) {
    const want = kind === "ol" ? "ol" : "ul", l = list.tagName.toLowerCase() === want ? list : retag(list, want), on = kind === "check";
    if (on) l.classList.add("contains-task-list"); else dropClass(l, "contains-task-list");
    for (const li of [...l.children]) if (on) li.classList.add("task-list-item"); else dropClass(li, "task-list-item");
    return l;
  }
  private mergeLists(l: HTMLElement) {
    const same = (a: Element | null, b: Element) => isList(a) && listKind(a!) === listKind(b), prev = l.previousElementSibling as HTMLElement | null;
    if (same(prev, l)) { prev!.append(...l.childNodes); l.remove(); l = prev!; }
    const next = l.nextElementSibling;
    if (same(next, l)) { l.append(...next!.childNodes); next!.remove(); }
  }
  private listToBlocks(list: HTMLElement, tag: string) {
    const r = this.range(), items = [...list.children] as HTMLElement[], sel = items.filter((li) => r?.intersectsNode(li));
    if (!sel.length) return;
    const after = items.slice(items.indexOf(sel[sel.length - 1]) + 1), kind = listKind(list);
    let anchor: Element = list;
    for (const li of sel) {
      const b = make(tag), nested = [...li.children].filter(isList);
      nested.forEach((n) => n.remove());
      b.append(...li.childNodes);
      if (!b.firstChild) b.append(make("br"));
      anchor.after(b, ...nested);
      anchor = nested[nested.length - 1] ?? b;
      li.remove();
    }
    if (after.length) { const rest = newList(kind); rest.append(...after); anchor.after(rest); }
    if (!list.children.length) list.remove();
  }
  private depth(li: Element) { let d = 0; for (let n: Element | null = li; n && n !== this.ed; n = n.parentElement) if (isList(n)) d++; return d; }
  private indent(li: HTMLElement) {
    const prev = li.previousElementSibling, parent = li.parentElement!;
    if (!prev) return this.say("The first item can’t be indented.");
    if (this.depth(li) >= 3) return this.say("Lists go 3 levels deep at most.");
    this.checkpoint();
    this.keep(() => {
      let sub = [...prev.children].reverse().find((x) => x.tagName === parent.tagName);
      if (!sub) { sub = newList(listKind(parent)); prev.append(sub); }
      sub.append(li);
    });
    this.changed(); this.say("Indented.");
  }
  private outdent(li: HTMLElement) {
    const list = li.parentElement!, up = list.parentElement;
    this.checkpoint();
    if (up?.tagName === "LI") {
      this.keep(() => {
        const rest: Element[] = [];
        for (let n = li.nextElementSibling; n; n = n.nextElementSibling) rest.push(n);
        if (rest.length) { const sub = newList(listKind(list)); sub.append(...rest); li.append(sub); }
        up.after(li);
        if (!list.children.length) list.remove();
      });
      this.changed(); this.say("Outdented.");
    } else { this.keep(() => this.listToBlocks(list, "p")); this.changed(); this.say("Paragraph."); }
  }
  private move(dir: -1 | 1) {
    const c = this.ctx(), u = c.li ?? c.top, sib = dir < 0 ? u?.previousElementSibling : u?.nextElementSibling;
    if (!u) return;
    if (!sib) return this.say(dir < 0 ? "Already at the top." : "Already at the bottom.");
    this.checkpoint();
    this.keep(() => (dir < 0 ? sib.before(u) : sib.after(u)));
    this.changed(); this.say(dir < 0 ? "Moved up." : "Moved down.");
  }
  private duplicate() {
    const c = this.ctx(), u = c.li ?? c.top;
    if (!u) return;
    this.checkpoint();
    const copy = u.cloneNode(true) as HTMLElement;
    copy.removeAttribute("id");
    for (const x of all("[id]", copy)) x.removeAttribute("id");
    u.after(copy);
    this.placeAt(copy, true); this.changed(); this.say("Duplicated.");
  }
  private remove(u: HTMLElement, said: string) {
    this.checkpoint();
    const next = u.nextElementSibling ?? u.previousElementSibling, list = u.tagName === "LI" ? u.parentElement : null;
    u.remove();
    if (list && !list.children.length) list.remove();
    if (!this.ed.firstElementChild) this.ed.append(line());
    this.placeAt(next?.isConnected ? next : this.ed.firstElementChild); this.changed(); this.say(said);
  }

  /* ---------- Dragging blocks, and the + between them ---------- */
  private units(): HTMLElement[] {
    const r = this.range();
    if (!r) return [];
    const a = this.ctxAt(r.startContainer), b = r.collapsed ? a : this.ctxAt(r.endContainer);
    let from = a.li ?? a.top, to = b.li ?? b.top;
    if (!from || !to) return [];
    if (from.parentNode !== to.parentNode) { from = a.top!; to = b.top!; }
    if (to !== from && !r.collapsed) {
      const t = document.createRange();
      t.setStart(to, 0); t.setEnd(r.endContainer, r.endOffset);
      if (!t.toString() && to.previousElementSibling) to = to.previousElementSibling as HTMLElement;
    }
    const out: HTMLElement[] = [];
    for (let n: Element | null = from; n; n = n.nextElementSibling) { out.push(n as HTMLElement); if (n === to) return out; }
    return [from];
  }
  private drag(handle: HTMLElement, e: PointerEvent) {
    const units = this.units();
    if (e.button || !units.length) return;
    const box = units[0].parentElement!, canvas = this.$(".ecanvas")!, y0 = e.clientY, stop = new AbortController();
    let on = false, before: Element | null = null, mark: HTMLElement | null = null, timer = 0;
    const place = (y: number) => {
      const rest = [...box.children].filter((x) => !units.includes(x as HTMLElement)), last = rest[rest.length - 1], cr = canvas.getBoundingClientRect(), br = box.getBoundingClientRect();
      before = rest.find((x) => { const q = x.getBoundingClientRect(); return y < q.top + q.height / 2; }) ?? null;
      const at = before ? before.getBoundingClientRect().top : last ? last.getBoundingClientRect().bottom : br.bottom;
      Object.assign(mark!.style, { top: `${at - cr.top - 1}px`, left: `${br.left - cr.left}px`, width: `${br.width}px` });
    };
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener("pointermove", (ev) => {
      if (!on) {
        if (Math.abs(ev.clientY - y0) < 4) return;
        on = true;
        units.forEach((u) => u.classList.add("is-dragging"));
        document.body.classList.add("ed-dragging");
        mark = make("div"); mark.className = "edrop"; canvas.append(mark);
        this.closeMenu();
      }
      clearInterval(timer);
      const edge = ev.clientY < 80 ? -14 : ev.clientY > innerHeight - 80 ? 14 : 0;
      if (edge) timer = window.setInterval(() => { scrollBy(0, edge); place(ev.clientY); }, 16);
      place(ev.clientY);
    }, { signal: stop.signal });
    const up = () => {
      stop.abort();
      clearInterval(timer);
      if (!on) return;
      this.skipClick = true;
      setTimeout(() => { this.skipClick = false; }, 0);
      units.forEach((u) => dropClass(u, "is-dragging"));
      document.body.classList.remove("ed-dragging");
      mark?.remove();
      const last = units[units.length - 1];
      if (before === last.nextElementSibling) return this.paint();
      this.checkpoint();
      this.keep(() => units.forEach((u) => box.insertBefore(u, before)));
      this.changed(); this.say(units.length > 1 ? `${units.length} blocks moved.` : "Block moved.");
    };
    handle.addEventListener("pointerup", up, { signal: stop.signal });
    handle.addEventListener("pointercancel", up, { signal: stop.signal });
  }
  private wireInserter() {
    const canvas = this.$(".ecanvas")!, ins = this.$(".eins")!, btn = ins.querySelector("button")!;
    let prev: Element | null = null, next: Element | null = null;
    this.on(canvas, "mousemove", (e: MouseEvent) => {
      if ((e.target as Element).closest(".eins")) return;
      ins.hidden = true;
      if (isPhone() || document.body.classList.contains("ed-dragging")) return;
      const kids = [...this.ed.children], er = this.ed.getBoundingClientRect(), cr = canvas.getBoundingClientRect(), rect = (x: Element) => x.getBoundingClientRect();
      let best = 11, at = 0;
      for (let i = 0; i <= kids.length; i++) {
        const a = kids[i - 1], b = kids[i], y = !a ? rect(b).top - 4 : !b ? rect(a).bottom + 4 : (rect(a).bottom + rect(b).top) / 2;
        if (Math.abs(y - e.clientY) < best) { best = Math.abs(y - e.clientY); at = y; prev = a ?? null; next = b ?? null; }
      }
      if (best > 10) return;
      Object.assign(ins.style, { top: `${at - cr.top}px`, left: `${er.left - cr.left}px`, width: `${er.width}px` });
      ins.hidden = false;
    });
    this.on(canvas, "mouseleave", () => { ins.hidden = true; });
    this.on(btn, "mousedown", (e) => e.preventDefault());
    this.on(btn, "click", () => {
      this.checkpoint();
      const p = line();
      if (next?.isConnected) next.before(p); else if (prev?.isConnected) prev.after(p); else this.ed.append(p);
      this.placeAt(p); this.changed(); this.say("Empty block added. Choose a block type, or start typing.");
      ins.hidden = true;
      const plus = this.$(".eplus")!;
      this.insertMenu(plus.hidden ? btn : plus, true);
    });
  }

  /* ---------- Tables ---------- */
  insertTable(cols: number, rows: number, header: boolean) {
    this.restore();
    this.checkpoint();
    const row = (tag: string) => `<tr>${`<${tag}><br></${tag}>`.repeat(cols)}</tr>`, t = make("table", `${header ? `<thead>${row("th")}</thead>` : ""}<tbody>${row("td").repeat(rows)}</tbody>`), c = this.ctx();
    if (c.top?.tagName === "P" && !c.top.textContent?.trim()) c.top.replaceWith(t); else if (c.top) c.top.after(t); else this.ed.append(t);
    if (!t.nextElementSibling) t.after(line());
    this.placeAt(t.querySelector("th,td")); this.changed(); this.say(`Table with ${cols} columns and ${rows + Number(header)} rows.`);
  }
  private table(op: string) {
    const c = this.ctx(), cell = c.cell;
    if (!cell) return;
    if (isPhone()) return this.host.toast(NO_TABLE_PHONE);
    const t = cell.closest("table")!, row = cell.parentElement as HTMLTableRowElement, ri = [...t.rows].indexOf(row), ci = [...row.cells].indexOf(cell), inHead = row.parentElement!.tagName === "THEAD";
    const cols = Math.max(0, ...[...t.rows].map((r) => r.cells.length)), body = () => t.tBodies[0] ?? t.createTBody(), newRow = () => { const tr = make("tr", "<td><br></td>".repeat(cols)) as HTMLTableRowElement; return tr; };
    if (op === "del-table" || (op === "del-row" && t.rows.length <= 1) || (op === "del-col" && cols <= 1)) return this.remove(t, "Table deleted. Press Ctrl+Z to undo.");
    if (op === "row-above" && inHead) return this.host.toast("The header row is always the first row. Add the row below it instead.");
    this.checkpoint();
    let focus: Element | undefined, said = "";
    if (op === "row-above" || op === "row-below") {
      const tr = newRow();
      if (op === "row-above") row.before(tr); else if (inHead) body().prepend(tr); else row.after(tr);
      focus = tr.cells[ci]; said = op === "row-above" ? "Row added above." : "Row added below.";
    } else if (op === "col-left" || op === "col-right") {
      for (const r of t.rows) { const x = make(r.parentElement!.tagName === "THEAD" ? "th" : "td", "<br>"), ref = r.cells[ci]; if (!ref) r.append(x); else if (op === "col-left") ref.before(x); else ref.after(x); }
      focus = row.cells[op === "col-left" ? ci : ci + 1]; said = op === "col-left" ? "Column added to the left." : "Column added to the right.";
    } else if (op === "del-row") {
      const next = t.rows[ri + 1] ?? t.rows[ri - 1];
      row.remove();
      if (t.tHead && !t.tHead.rows.length) t.tHead.remove();
      focus = next.cells[Math.min(ci, next.cells.length - 1)]; said = "Row deleted.";
    } else if (op === "del-col") {
      for (const r of t.rows) r.cells[ci]?.remove();
      focus = row.cells[Math.max(0, ci - 1)]; said = "Column deleted.";
    } else if (op === "header") {
      if (t.tHead?.rows.length) { const b = body(); for (const r of [...t.tHead.rows].reverse()) { for (const x of [...r.cells]) retag(x, "td"); b.prepend(r); } t.tHead.remove(); said = "Header row off."; }
      else { const r = t.rows[0]; for (const x of [...r.cells]) retag(x, "th"); t.createTHead().append(r); said = "Header row on."; }
      focus = t.rows[ri]?.cells[ci];
    }
    this.placeAt(focus ?? null, true); this.changed(); this.say(said);
  }
  private addLastRow(t: HTMLTableElement) {
    this.checkpoint();
    const tr = make("tr", "<td><br></td>".repeat(Math.max(...[...t.rows].map((r) => r.cells.length)))) as HTMLTableRowElement;
    (t.tBodies[0] ?? t.createTBody()).append(tr);
    this.placeAt(tr.cells[0]); this.changed(); this.say("Row added.");
  }

  /* ---------- Links ---------- */
  private sopOf(href: string) { return href.startsWith("/sop/") ? this.host.sops.find((s) => s.slug === href.slice(5).replace(/[/#].*$/, "")) : undefined; }
  private openLink() {
    const r = this.range();
    if (!r) return this.ed.focus();
    this.lastRange = r.cloneRange();
    const a = elOf(r.startContainer).closest("a"), was = a && this.ed.contains(a) ? a : null, needText = !was && r.collapsed, href0 = was?.getAttribute("href") ?? "";
    this.closeLink(); this.hideCard();
    const box = make("div");
    box.className = "elinked";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", was ? "Edit link" : "Add a link");
    box.innerHTML = `<form class="elk-row" novalidate>
      <button type="button" class="lkbtn" data-lk aria-label="Back to the text" title="Back">${ic("chevleft")}</button>
      ${needText ? '<label class="sr" for="elk-text">Link text</label><input id="elk-text" class="elk-in elk-text" placeholder="Link text" autocomplete="off">' : ""}
      <label class="sr" for="elk-href">Web address or SOP title</label>
      <input id="elk-href" class="elk-in" list="ed-sops" autocomplete="off" placeholder="Paste a link or type an SOP title" value="${esc(this.sopOf(href0)?.title ?? href0)}" aria-describedby="elk-help">
      <datalist id="ed-sops">${this.host.sops.map((s) => `<option value="${esc(s.title)}"></option>`).join("")}</datalist>
      <button type="submit" class="btn pri sm elk-apply">Apply</button>
      <button type="button" class="lkbtn" data-lk aria-label="Close" title="Close">${ic("close")}</button></form>
      <p class="elk-help" id="elk-help">${was ? "Clear the address and press Apply to remove the link." : "Web (https://) and email links work, or choose another SOP."}</p>`;
    this.view.append(box);
    this.link = box;
    this.bubble.hidden = true;
    let rect = r.getBoundingClientRect();
    if (!rect.width && !rect.height) rect = (this.ctx().top ?? this.ed).getBoundingClientRect();
    const right = Math.min(innerWidth, this.$(".ecanvas")!.getBoundingClientRect().right), w = box.offsetWidth, below = rect.bottom + 8;
    box.style.left = `${w > innerWidth - 16 ? 8 : Math.max(8, Math.min(rect.left, right - w - 8))}px`;
    box.style.top = `${below + box.offsetHeight > innerHeight - 8 ? Math.max(72, rect.top - box.offsetHeight - 8) : below}px`;
    const form = box.querySelector("form")!, input = box.querySelector<HTMLInputElement>("#elk-href")!, textIn = box.querySelector<HTMLInputElement>("#elk-text"), help = box.querySelector(".elk-help")!;
    (textIn ?? input).focus();
    const back = () => { this.closeLink(); this.restore(); };
    const fail = (m: string) => { help.textContent = m; help.classList.add("err"); input.setAttribute("aria-invalid", "true"); input.focus(); this.say(m); };
    box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); back(); } });
    box.addEventListener("click", (e) => { if ((e.target as Element).closest("[data-lk]")) back(); });
    box.addEventListener("focusout", () => setTimeout(() => { if (box.isConnected && !box.contains(document.activeElement) && document.activeElement !== document.body) this.closeLink(); }, 0));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const typed = input.value.trim(), sop = this.host.sops.find((s) => s.title.toLowerCase() === typed.toLowerCase());
      if (!typed && was) { back(); this.unlink(was); return; }
      if (!typed) return fail("Add a web address, or choose an SOP.");
      let href = sop ? `/sop/${sop.slug}` : typed.startsWith(location.origin + "/sop/") ? typed.slice(location.origin.length) : typed;
      if (/^www\./i.test(href)) href = `https://${href}`;
      else if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(href)) href = `mailto:${href}`;
      if (!/^(https?:\/\/[^\s]+\.[^\s]+|mailto:[^\s]+@[^\s]+|\/sop\/[a-z0-9-]+(#[\w-]+)?)$/i.test(href)) return fail("Use a web or email link, or choose an SOP from the list.");
      back();
      this.checkpoint();
      if (was) was.setAttribute("href", href);
      else if (needText) {
        const l = make("a"), at = this.range()!;
        l.setAttribute("href", href);
        l.textContent = textIn?.value.trim() || sop?.title || typed;
        at.insertNode(l);
        this.setRange(l.parentNode!, [...l.parentNode!.childNodes].indexOf(l) + 1);
      } else document.execCommand("createLink", false, href);
      this.changed(); this.say(was ? "Link saved." : "Link added.");
    });
  }
  private closeLink() { this.link?.remove(); this.link = null; }
  private unlink(a: Element) { this.checkpoint(); this.keep(() => a.replaceWith(...a.childNodes)); this.changed(); this.say("Link removed."); }
  /** Where a link goes, with open, copy, edit and remove. Shown on hover, and when the caret is in it. */
  private showCard(a: HTMLAnchorElement) {
    if (!this.ed.contains(a) || this.link || this.dragging) return;
    if (!this.card) {
      const c = (this.card = make("div")), b = (act: string, label: string, icon: IconName) => `<button type="button" class="lkbtn" data-lc="${act}" aria-label="${label}" title="${label}">${ic(icon)}</button>`;
      c.className = "elcard";
      c.setAttribute("role", "group");
      c.setAttribute("aria-label", "Link");
      c.innerHTML = `${ic("link")}<a class="elc-url" target="_blank" rel="noopener"></a><span class="bsep" aria-hidden="true"></span>${b("open", "Open link in a new tab", "external")}${b("copy", "Copy link", "copy")}${b("edit", "Edit link", "pencil")}${b("remove", "Remove link", "close")}`;
      this.view.append(c);
      c.addEventListener("mousedown", (e) => { if ((e.target as Element).closest("button")) e.preventDefault(); });
      c.addEventListener("mouseenter", () => clearTimeout(this.cardTimer));
      c.addEventListener("mouseleave", () => this.hideCardSoon());
      c.addEventListener("click", (e) => {
        const act = (e.target as Element).closest<HTMLElement>("[data-lc]")?.dataset.lc, l = this.cardFor;
        if (!act || !l?.isConnected) return;
        const url = new URL(l.getAttribute("href") ?? "", location.origin).href;
        if (act === "open") window.open(url, "_blank", "noopener");
        else if (act === "copy") void navigator.clipboard?.writeText(url).then(() => this.host.toast("Link copied."));
        else { this.hideCard(); if (act === "remove") this.unlink(l); else { this.ed.focus({ preventScroll: true }); const r = document.createRange(); r.selectNodeContents(l); this.select(r); this.openLink(); } }
      });
    }
    clearTimeout(this.cardTimer);
    const c = this.card, href = a.getAttribute("href") ?? "", u = c.querySelector<HTMLAnchorElement>(".elc-url")!, at = a.getBoundingClientRect();
    u.textContent = this.sopOf(href)?.title ?? href.replace(/^mailto:|^https?:\/\//, "");
    u.href = href;
    this.cardFor = a;
    c.hidden = false;
    c.style.left = `${Math.max(8, Math.min(at.left, innerWidth - c.offsetWidth - 8))}px`;
    c.style.top = `${at.bottom + 6 + c.offsetHeight > innerHeight - 8 ? at.top - c.offsetHeight - 6 : at.bottom + 6}px`;
  }
  private hideCard() { if (this.card) this.card.hidden = true; this.cardFor = null; }
  private hideCardSoon() { clearTimeout(this.cardTimer); this.cardTimer = window.setTimeout(() => this.hideCard(), 280); }

  /* ---------- Paste ---------- */
  private paste(html: string, text: string, plain = false) {
    if (!html && !text) return;
    let res: ReturnType<typeof forEditor>;
    try { res = forEditor(html, text, plain); } catch { return this.host.toast("We couldn’t read that paste. Try pasting as plain text with Ctrl+Shift+V."); }
    const r = res.report;
    if (!res.html.trim()) { if (r.images || r.videos) this.host.toast(BLOCKED_MEDIA); return; }
    this.checkpoint();
    this.insert(res.html);
    this.changed();
    const parts = [
      (r.images || r.videos) && `${[r.images && plural(r.images, "image"), r.videos && plural(r.videos, "video")].filter(Boolean).join(" and ")} removed`,
      r.styles && "colours and fonts dropped", r.removed.length && "underline and other formatting dropped",
      (r.shifted || r.headingsMoved) && "Heading 1 moved down to Heading 2", r.deepHeadings && "headings deeper than 6 became Heading 6",
    ].filter(Boolean);
    if (parts.length) this.host.note(`We tidied your paste: ${parts.join(", ")}.${r.images || r.videos ? " SOPs are text only, so every SOP looks the same." : ""}`);
  }
  private insert(html: string) {
    const blocks = [...toCanvasPart(html).children] as HTMLElement[];
    let r = this.range();
    if (!r) { this.placeAt(this.ed.lastElementChild, true); r = this.range()!; }
    if (!r.collapsed) { r.deleteContents(); r.collapse(true); }
    const c = this.ctxAt(r.startContainer), one = blocks.length === 1 && blocks[0].tagName === "P" && !isMark(blocks[0]);
    if (one || c.cell || (c.li && blocks.every((b) => b.tagName === "P"))) {
      const frag = document.createDocumentFragment();
      if (one) frag.append(...blocks[0].childNodes);
      else blocks.filter((b) => !isMark(b)).forEach((b, i) => { if (i) frag.append(make("br")); frag.append(squash(b.textContent ?? "")); });
      const last = frag.lastChild;
      r.insertNode(frag);
      if (last) this.setRange(last.parentNode!, [...last.parentNode!.childNodes].indexOf(last) + 1);
      return;
    }
    const top = c.top ?? (this.ed.lastElementChild as HTMLElement);
    if (TEXT.test(top.tagName)) {
      const tail = document.createRange();
      tail.selectNodeContents(top);
      tail.setStart(r.startContainer, r.startOffset);
      const rest = tail.extractContents();
      top.after(...blocks);
      if (rest.textContent?.trim()) { const t = make(top.tagName.toLowerCase()); t.append(rest); blocks[blocks.length - 1].after(t); }
      if (!top.textContent?.trim()) top.remove();
    } else top.after(...blocks);
    const last = [...blocks].reverse().find((b) => b.isConnected && !isMark(b)) ?? blocks[blocks.length - 1];
    if (last.isConnected) this.placeAt(last.tagName === "TABLE" ? last.querySelector("td,th") : last, true);
  }

  /* ---------- Menus ---------- */
  private menuHtml(items: Item[], o: MenuOpts) {
    const size = (id: string) => { const n = TURNS.test(id) && !/^(ul|ol|check)$/.test(id) ? parseFloat(getComputedStyle(this.ed).getPropertyValue(`--doc-${id === "p" ? "body" : id}`)) : 0; return n ? `${Math.round(n)} px` : ""; };
    return (o.title && items.length ? `<p class="emt" role="presentation">${esc(o.title)}</p>` : "") + items.map((it) => {
      const list = o.role === "listbox", sel = list && o.selected === it.id, hint = o.sizeHint ? size(it.id) : o.mdOnly ? (it.md ?? "") : (it.keys ?? "");
      return `<button type="button" role="${list ? "option" : "menuitem"}" id="em-${it.id}" data-id="${it.id}" class="emi${it.danger ? " danger" : ""}" tabindex="-1"${list ? ` aria-selected="${sel}"` : ""}${it.disabled ? ' aria-disabled="true"' : ""}>${it.glyph ? `<span class="emg" aria-hidden="true">${it.glyph}</span>` : it.icon ? ic(it.icon) : ""}<span class="eml">${esc(it.label)}</span>${hint ? `<small class="emk">${esc(hint)}</small>` : ""}${sel ? `<span class="emck">${ic("check")}</span>` : ""}</button>`;
    }).join("") || `<p class="emempty">${esc(o.empty ?? "No blocks match.")}</p>`;
  }
  private menuBtns() { return this.menu ? all<HTMLButtonElement>("[data-id]", this.menu.el) : []; }
  private openMenu(anchor: HTMLElement, items: Item[], o: MenuOpts) {
    this.closeMenu();
    const el = make("div", this.menuHtml(items, o));
    el.className = "emenu";
    el.id = "ed-menu";
    el.setAttribute("role", o.role ?? "menu");
    el.setAttribute("aria-label", o.label);
    this.view.append(el);
    this.menu = { el, anchor, items, o, at: Math.max(0, items.findIndex((x) => (o.selected ? x.id === o.selected : !x.disabled))) };
    this.placeMenu();
    el.addEventListener("mousedown", (e) => e.preventDefault());
    el.addEventListener("click", (e) => { const b = (e.target as Element).closest<HTMLElement>("[data-id]"); if (b && b.getAttribute("aria-disabled") !== "true") this.pick(b.dataset.id!); });
    el.addEventListener("keydown", (e) => {
      const i = this.menuBtns().indexOf(document.activeElement as HTMLButtonElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key];
      if (to !== undefined) { e.preventDefault(); this.point(to); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.closeMenu(true); }
      else if (e.key === "Tab") this.closeMenu();
    });
    if (o.combo) { this.ed.setAttribute("aria-controls", "ed-menu"); this.point(this.menu.at); } else { anchor.setAttribute("aria-expanded", "true"); this.menuBtns()[this.menu.at]?.focus(); }
  }
  private placeMenu() {
    const M = this.menu;
    if (!M) return;
    const v = this.view.getBoundingClientRect(), a = M.o.rect?.() ?? M.anchor.getBoundingClientRect(), h = M.el.offsetHeight, up = a.bottom + 4 + h > innerHeight - 8 && a.top - h - 4 > 72;
    M.el.style.top = `${(up ? a.top - h - 4 : a.bottom + 4) - v.top}px`;
    M.el.style.left = `${Math.max(0, Math.min(a.left - v.left, v.width - M.el.offsetWidth))}px`;
  }
  private point(i: number) {
    const M = this.menu, bs = this.menuBtns();
    if (!M || !bs.length) return this.ed.removeAttribute("aria-activedescendant");
    M.at = (i + bs.length) % bs.length;
    bs.forEach((b, k) => b.classList.toggle("active", k === M.at));
    if (M.o.combo) { this.ed.setAttribute("aria-activedescendant", bs[M.at].id); bs[M.at].scrollIntoView({ block: "nearest" }); } else bs[M.at].focus();
  }
  closeMenu(focus = false) {
    const M = this.menu;
    if (!M) return;
    M.el.remove();
    this.menu = null;
    if (M.o.combo) { this.ed.removeAttribute("aria-activedescendant"); this.ed.removeAttribute("aria-controls"); } else { M.anchor.setAttribute("aria-expanded", "false"); if (focus) M.anchor.focus(); }
  }
  private pick(id: string) { const M = this.menu; if (!M) return; this.closeMenu(!M.o.combo); M.o.onPick(id); }

  /** "/" on an empty line opens a list of blocks. Focus stays in the text. */
  private slash() {
    const c = this.ctx(), m = c.top?.tagName === "P" && !c.cell && !c.li ? c.top.textContent?.match(/^\/([^\s/]{0,20})$/) : null;
    if (!m || !c.top) { if (this.menu?.o.slash) this.closeMenu(); this.slashOff = null; return; }
    const block = c.top, q = m[1].toLowerCase();
    if (this.slashOff === block) return;
    const items = BLOCKS.filter((b) => !q || b.label.toLowerCase().includes(q) || b.kw!.includes(q) || b.md === q), media = !items.length && /^(im|vi|pic|pho|emb|you|aud|fil|gal)/.test(q);
    const o: MenuOpts = {
      role: "listbox", combo: true, slash: block, mdOnly: true, label: "Blocks", empty: media ? BLOCKED_MEDIA : "No blocks match. Press Escape to keep the text.",
      rect: () => { const b = block.getBoundingClientRect(), r = this.range()?.getBoundingClientRect(); return { left: b.left, top: b.top, bottom: r?.bottom || b.bottom }; },
      onPick: (id) => { block.innerHTML = "<br>"; this.placeAt(block); this.turnInto(id); },
    };
    if (this.menu?.o.slash === block) { this.menu.items = items; this.menu.o = o; this.menu.el.innerHTML = this.menuHtml(items, o); this.point(0); this.placeMenu(); } else this.openMenu(block, items, o);
    this.say(items.length ? `${plural(items.length, "block")} available. Use the arrow keys, then Enter.` : o.empty!);
  }
  private turnMenu(anchor: HTMLElement) {
    const k = this.kind();
    this.openMenu(anchor, BLOCKS.slice(0, 9), { role: "listbox", label: "Turn into", title: "Turn into", sizeHint: true, selected: TURNS.test(k) ? k : undefined, onPick: (id) => { this.restore(); this.turnInto(id); } });
  }
  private insertMenu(anchor: HTMLElement, here: boolean) {
    this.openMenu(anchor, BLOCKS, { label: "Insert a block", title: "Insert", mdOnly: true, onPick: (id) => {
      this.restore();
      const c = this.ctx();
      if (!here && c.top && !c.cell && !(c.top.tagName === "P" && !c.top.textContent?.trim())) { this.checkpoint(); const p = line(); c.top.after(p); this.placeAt(p); this.changed(); }
      this.turnInto(id);
    } });
  }
  private blockMenu(anchor: HTMLElement) {
    const c = this.ctx(), u = c.li ?? c.top, isTable = !c.li && c.top?.tagName === "TABLE";
    if (!u) return;
    this.openMenu(anchor, [
      { id: "up", icon: "chevup", label: "Move up", keys: "Ctrl+Shift+Up", disabled: !u.previousElementSibling }, { id: "down", icon: "chevdown", label: "Move down", keys: "Ctrl+Shift+Down", disabled: !u.nextElementSibling },
      { id: "dup", icon: "copy", label: "Duplicate", keys: "Ctrl+Shift+D" }, { id: "del", icon: "del", label: c.li ? "Delete list item" : isTable ? "Delete table" : "Delete block", danger: true },
    ], { label: "Block actions", onPick: (id) => { this.restore(); if (id === "up") this.move(-1); else if (id === "down") this.move(1); else if (id === "dup") this.duplicate(); else this.remove(u, isTable ? "Table deleted. Press Ctrl+Z to undo." : "Block deleted."); } });
  }
  private moreMenu(anchor: HTMLElement) {
    this.openMenu(anchor, [
      { id: "file", icon: "import", label: "Replace content from a file…" }, { id: "plain", icon: "text", label: "Paste as plain text", keys: "Ctrl+Shift+V" }, { id: "keys", icon: "keyboard", label: "Keyboard shortcuts", keys: "Ctrl+/" },
      { id: "why", icon: "info", label: "Why can’t I change colours?" }, { id: "discard", icon: "del", label: "Discard draft", danger: true },
    ], { label: "More", onPick: (id) => { if (id === "plain") this.host.toast("Press Ctrl+Shift+V (Cmd+Shift+V on a Mac) to paste as plain text."); else this.host.open(id as "file" | "keys" | "why" | "discard"); } });
  }

  /** "## " becomes a heading, "- " a list, "1. " a numbered list and "[ ] " a checklist, as you type. */
  private autoformat(data: string) {
    const r = this.caret(), c = r?.collapsed ? this.ctxAt(r.startContainer) : null;
    if (!r || !c?.top || c.cell || c.li || c.top.tagName !== "P") return;
    const pre = document.createRange();
    pre.selectNodeContents(c.top);
    pre.setEnd(r.startContainer, r.startOffset);
    const t = pre.toString().replace(/\u00a0/g, " "), m = t.match(/^(#+|[-*]|1[.)]|(?:- )?\[[ xX]?\]) /);
    // Only when this keystroke finished the prefix.
    if (!m || t.length - data.length >= m[0].length) return;
    const p = m[1];
    if (p === "#") return this.tip("h1", "Heading 1 is the SOP title. Type ## for a section heading.");
    this.checkpoint();
    const node = r.startContainer, off = r.startOffset, top = c.top;
    let left = m[0].length;
    const w = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode() as Text | null; n && left > 0; n = w.nextNode() as Text | null) { const k = Math.min(left, n.length); n.deleteData(0, k); left -= k; }
    if (!top.textContent) { top.innerHTML = "<br>"; this.placeAt(top); } else if (node.isConnected) this.setRange(node, Math.max(0, off - (node === top.firstChild ? m[0].length : 0)));
    this.turnInto(p[0] === "#" ? `h${Math.min(p.length, 6)}` : p === "-" || p === "*" ? "ul" : p[0] === "1" ? "ol" : "check", true);
    if (p.length > 6 && p[0] === "#") this.host.toast("There are 6 heading levels. This is now Heading 6.");
  }

  /* ---------- What the toolbar and gutter show ---------- */
  private paint() {
    if (!this.ed.isConnected) return;
    const c = this.ctx(), k = this.kind(c), r = this.range(), inside = !!this.caret(), at = r && elOf(r.startContainer), has = (sel: string) => { const x = inside && at?.closest(sel); return !!x && this.ed.contains(x); };
    const label = LABEL[k] ?? "Text", turn = this.$(".tblock"), set = (cmd: string, on: boolean) => this.$(`[data-cmd="${cmd}"]`)?.setAttribute("aria-pressed", String(on));
    if (turn) { turn.textContent = label; turn.parentElement!.setAttribute("aria-label", `Turn into: ${label}`); }
    set("bold", has("strong,b")); set("italic", has("em,i")); set("link", has("a")); set("ul", k === "ul"); set("ol", k === "ol"); set("check", k === "check");
    this.$(".ewrite")?.classList.toggle("in-table", k === "cell");
    if (c.cell) set("t-header", !!c.cell.closest("table")!.tHead?.rows.length);
    const plus = this.$(".eplus"), handle = this.$(".ehandle"), canvas = this.$(".ecanvas"), empty = c.top?.tagName === "P" && !c.top.textContent?.trim() && !isMark(c.top);
    if (plus && handle && canvas) {
      const unit = c.li ?? c.top, show = !!unit && !isPhone() && inside;
      plus.hidden = !show || !empty;
      handle.hidden = !show || !!empty || k === "mark";
      if (show) { const u = unit.getBoundingClientRect(), lh = parseFloat(getComputedStyle(unit).lineHeight) || 26; plus.style.top = handle.style.top = `${u.top - canvas.getBoundingClientRect().top + Math.max(0, (Math.min(lh, u.height) - 28) / 2)}px`; }
    }
    for (const p of all(".is-empty", this.ed)) if (p !== c.top || !empty || !inside) dropClass(p, "is-empty");
    if (empty && inside) c.top!.classList.add("is-empty");
  }
  private command(cmd: string, b: HTMLElement) {
    if (cmd === "bold" || cmd === "italic") { this.restore(); if (this.kind() === "mark") return; this.checkpoint(); document.execCommand(cmd); this.changed(); }
    else if (cmd === "link") this.openLink();
    else if (cmd === "ul" || cmd === "ol" || cmd === "check") { this.restore(); this.turnInto(cmd); }
    else if (cmd === "table") { this.restore(); if (isPhone()) this.host.toast(NO_TABLE_PHONE); else if (this.ctx().cell) this.host.toast("Put the caret outside the table to add another one."); else this.host.open("table"); }
    else if (cmd === "undo") this.undo();
    else if (cmd === "redo") this.redo();
    else if (cmd === "block" || cmd === "turn") this.turnMenu(b);
    else if (cmd === "insert") this.insertMenu(b, false);
    else if (cmd === "more") this.moreMenu(b);
    else if (cmd.startsWith("t-")) { this.restore(); this.table(cmd.slice(2)); }
  }
  private unmark(m: HTMLElement) { this.remove(m, "Marker removed."); }

  /** Select text and a small bar appears above it. */
  private makeBubble() {
    const b = (cmd: string, inner: string, title: string) => `<button type="button" class="bbtn" data-bcmd="${cmd}" title="${title}" aria-label="${title}" aria-pressed="false">${inner}</button>`, sep = '<span class="bsep" aria-hidden="true"></span>';
    const el = (this.bubble = make("div"));
    el.className = "ebubble";
    el.hidden = true;
    el.setAttribute("role", "toolbar");
    el.setAttribute("aria-label", "Format the selected text");
    el.innerHTML = `<div class="bgrp"><button type="button" class="bbtn bsel" data-bcmd="turn" title="Turn into" aria-label="Turn into: Text" aria-haspopup="listbox" aria-expanded="false">${ic("text")}<span class="bbl">Text</span>${ic("chevdown", 12)}</button></div>${sep}<div class="bgrp">${b("bold", "<b>B</b>", "Bold")}${b("italic", '<span class="tital">I</span>', "Italic")}</div>${sep}<div class="bgrp">${b("ul", ic("bullets", 15), "Bulleted list")}${b("ol", ic("numbers", 15), "Numbered list")}${b("check", ic("checkbox", 15), "Checklist")}</div>${sep}<div class="bgrp">${b("link", ic("link", 15), "Link")}</div>`;
    this.view.append(el);
    el.addEventListener("mousedown", (e) => e.preventDefault());
    el.addEventListener("click", (e) => { const x = (e.target as Element).closest<HTMLElement>("[data-bcmd]"); if (x) { this.command(x.dataset.bcmd!, x); requestAnimationFrame(() => this.placeBubble()); } });
    el.addEventListener("keydown", (e) => {
      const list = all(".bbtn", el).filter((x) => x.offsetParent), i = list.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape") { e.preventDefault(); this.restore(); }
      else if (i >= 0 && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { e.preventDefault(); list[(i + (e.key === "ArrowRight" ? 1 : -1) + list.length) % list.length].focus(); }
    });
  }
  private placeBubble() {
    const b = this.bubble, r = this.caret();
    if (!b.isConnected) return;
    if (!r || r.collapsed || !r.toString().trim() || this.link || document.querySelector("#overlay .back") || !this.ed.offsetParent) { b.hidden = true; return; }
    const k = this.kind(), at = elOf(r.startContainer), cell = !!at.closest("td,th"), groups = all(".bgrp", b), seps = all(".bsep", b), label = TURNS.test(k) ? LABEL[k] : "Text", turn = b.querySelector("[data-bcmd=turn]")!;
    groups[0].hidden = seps[0].hidden = groups[2].hidden = seps[2].hidden = cell;
    turn.querySelector(".bbl")!.textContent = label;
    turn.setAttribute("aria-label", `Turn into: ${label}`);
    for (const x of all("[data-bcmd]:not([data-bcmd=turn])", b)) { const c = x.dataset.bcmd!; x.setAttribute("aria-pressed", String(c === "bold" ? !!at.closest("strong,b") : c === "italic" ? !!at.closest("em,i") : c === "link" ? !!at.closest("a") : k === c)); }
    b.hidden = false;
    // Inside the writing area, and below the selection when above would cover the title or the toolbar.
    const s = r.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight, area = this.$(".ecanvas")!.getBoundingClientRect(), title = this.host.title.getBoundingClientRect(), bar = Math.max(72, (this.$(".estick")?.getBoundingClientRect().bottom ?? 0) + 4), wide = w > area.width - 16;
    const min = wide ? 8 : Math.max(8, area.left), max = (wide ? innerWidth : Math.min(innerWidth, area.right)) - 8;
    let top = s.top - h - 8;
    if (top < bar || (top < title.bottom && top + h > title.top)) top = s.bottom + 8;
    b.style.left = `${Math.max(min, Math.min(s.left + s.width / 2 - w / 2, max - w))}px`;
    b.style.top = `${top}px`;
  }

  /* ---------- Events ---------- */
  private wire() {
    const ed = this.ed;
    this.makeBubble();
    this.wireInserter();
    // The toolbar is one tab stop, with arrow keys between buttons.
    for (const bar of all(".etool, .ttools", this.view)) {
      const btns = () => all(".tbtn", bar).filter((b) => b.offsetParent), stop = (b: HTMLElement) => { all(".tbtn", bar).forEach((x) => { x.tabIndex = -1; }); b.tabIndex = 0; };
      const firstBtn = bar.querySelector<HTMLElement>(".tbtn");
      if (firstBtn) stop(firstBtn);
      this.on(bar, "mousedown", (e) => { if ((e.target as Element).closest(".tbtn")) e.preventDefault(); });
      this.on(bar, "click", (e) => { const b = (e.target as Element).closest<HTMLElement>("[data-cmd]"); if (b) { stop(b); this.command(b.dataset.cmd!, b); } });
      this.on(bar, "keydown", (e: KeyboardEvent) => {
        const l = btns(), i = l.indexOf(document.activeElement as HTMLElement), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: l.length - 1 }[e.key];
        if (i < 0) return;
        if (e.key === "Escape") { e.preventDefault(); this.restore(); } else if (n !== undefined) { e.preventDefault(); const b = l[(n + l.length) % l.length]; stop(b); b.focus(); }
      });
    }
    this.on(ed, "beforeinput", (e: InputEvent) => {
      const t = e.inputType;
      if (t === "historyUndo" || t === "historyRedo") { e.preventDefault(); if (t === "historyUndo") this.undo(); else this.redo(); return; }
      if (/^format/.test(t) && t !== "formatBold" && t !== "formatItalic") { e.preventDefault(); if (t === "formatUnderline") this.tip("u", "SOPs use one style set by Admin. Use bold for emphasis."); return; }
      if (t === "insertFromPaste" || t === "insertFromDrop") return;
      const kind = /^delete/.test(t) ? "del" : /^insert(Paragraph|LineBreak)$/.test(t) ? "para" : "ins", now = Date.now();
      if (kind !== this.lastKind || now - this.lastAt > 1200 || t === "insertParagraph" || /^format/.test(t)) this.checkpoint();
      this.lastKind = kind;
      this.lastAt = now;
    });
    this.on(ed, "input", (e: InputEvent) => { if (e.inputType === "insertText" && e.data && /[ \u00a0]/.test(e.data)) this.autoformat(e.data); this.changed(); this.slash(); });
    this.on(ed, "keydown", (e: KeyboardEvent) => this.keys(e));
    this.on(ed, "paste", (e: ClipboardEvent) => {
      e.preventDefault();
      const dt = e.clipboardData, html = this.plain ? "" : (dt?.getData("text/html") ?? ""), text = dt?.getData("text/plain") ?? "";
      if ([...(dt?.files ?? [])].some((f) => /^(image|video|audio)\//.test(f.type)) && !text.trim() && !html.replace(/<[^>]*>/g, "").trim()) return this.host.toast(BLOCKED_MEDIA);
      this.paste(html, text, this.plain);
    });
    this.on(ed, "dragstart", () => { this.dragging = true; });
    this.on(ed, "dragend", () => { this.dragging = false; });
    this.on(ed, "dragover", (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "none"; } });
    this.on(ed, "drop", (e: DragEvent) => {
      const dt = e.dataTransfer!;
      if (dt.files.length) { e.preventDefault(); return this.host.toast([...dt.files].some((f) => /^(image|video|audio)\//.test(f.type)) ? BLOCKED_MEDIA : "To use a file, choose More, then Replace content from a file."); }
      const html = dt.getData("text/html");
      if (this.dragging || !html) return;
      e.preventDefault();
      const at = document.caretRangeFromPoint?.(e.clientX, e.clientY);
      if (at && ed.contains(at.startContainer)) { ed.focus({ preventScroll: true }); this.setRange(at.startContainer, at.startOffset); }
      this.paste(html, dt.getData("text/plain"));
    });
    this.on(ed, "click", (e: MouseEvent) => {
      const t = e.target as Element, x = t.closest('[data-ed="mark-x"]'), a = t.closest("a");
      if (x) { e.preventDefault(); this.unmark(x.closest<HTMLElement>(".removed-mark")!); } else if (a) { e.preventDefault(); if (e.ctrlKey || e.metaKey) window.open(a.getAttribute("href")!, "_blank", "noopener"); }
    });
    this.on(ed, "mouseover", (e) => { const a = (e.target as Element).closest("a"); if (a) { clearTimeout(this.cardTimer); this.cardTimer = window.setTimeout(() => this.showCard(a), 250); } });
    this.on(ed, "mouseout", (e) => { if ((e.target as Element).closest("a")) this.hideCardSoon(); });
    this.on(ed, "focus", () => this.paint());
    this.on(ed, "blur", () => setTimeout(() => { if (this.ed.isConnected && document.activeElement !== this.ed && !this.menu) this.paint(); }, 0));
    const plus = this.$(".eplus")!, handle = this.$(".ehandle")!, write = this.$(".ewrite")!;
    for (const b of [plus, handle]) this.on(b, "mousedown", (e) => e.preventDefault());
    this.on(plus, "click", () => this.insertMenu(plus, true));
    this.on(handle, "click", () => { if (!this.skipClick) this.blockMenu(handle); });
    this.on(handle, "pointerdown", (e: PointerEvent) => this.drag(handle, e));
    this.on(ed, "keydown", (e: KeyboardEvent) => { if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key.length === 1 || /^(Backspace|Delete|Enter)$/.test(e.key))) write.classList.add("is-typing"); });
    this.on(this.$(".ecanvas")!, "mousemove", () => write.classList.remove("is-typing"));

    this.on(document, "selectionchange", () => {
      if (!ed.isConnected) return;
      const r = this.caret();
      if (r) this.lastRange = r.cloneRange();
      this.paint();
      requestAnimationFrame(() => this.placeBubble());
      const a = r?.collapsed ? elOf(r.startContainer).closest("a") : null;
      if (a) this.showCard(a); else if (r && this.cardFor && !this.card?.matches(":hover")) this.hideCard();
      if (this.menu?.o.slash && !this.menu.o.slash.textContent?.startsWith("/")) this.closeMenu();
    });
    this.on(document, "mousedown", (e) => { const M = this.menu, t = e.target as Node; if (M && !M.el.contains(t) && (M.o.combo || !M.anchor.contains(t))) this.closeMenu(); });
    this.on(window, "scroll", () => { if (!this.bubble.hidden) this.placeBubble(); this.hideCard(); }, { passive: true });
    this.on(window, "resize", debounce(() => { this.placeMenu(); this.paint(); }, 100));
  }
  private keys(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey, k = e.key, lk = k.length === 1 ? k.toLowerCase() : k, digit = e.code.match(/^(?:Digit|Numpad)(\d)$/)?.[1], M = this.menu, t = e.target as HTMLElement;
    const did = (f: () => void) => { e.preventDefault(); f(); };
    if (t !== this.ed && isMark(t)) { if (k === "Delete" || k === "Backspace") did(() => this.unmark(t)); return; }
    if (M?.o.combo) {
      if (k === "ArrowDown" || k === "ArrowUp") return did(() => this.point(M.at + (k === "ArrowDown" ? 1 : -1)));
      const b = this.menuBtns()[M.at];
      if ((k === "Enter" || k === "Tab") && b) return did(() => this.pick(b.dataset.id!));
      if (k === "Escape") { e.stopPropagation(); return did(() => { this.slashOff = M.o.slash ?? null; this.closeMenu(); this.say("Menu closed. The / stays as text."); }); }
    }
    if (mod && !e.altKey && !e.shiftKey) {
      if (lk === "k") return did(() => this.openLink());
      if (lk === "z") return did(() => this.undo());
      if (lk === "y") return did(() => this.redo());
      if (lk === "u") return did(() => this.tip("u", "SOPs use one style set by Admin. Use bold for emphasis."));
      if (lk === "s") return did(() => { this.host.onSave(); this.host.toast("Saved automatically. You don’t need to press Ctrl+S."); });
    }
    if (mod && e.shiftKey && !e.altKey) {
      if (lk === "z") return did(() => this.redo());
      if (lk === "d") return did(() => this.duplicate());
      if (lk === "v") { this.plain = true; setTimeout(() => { this.plain = false; }, 500); return; }
      if (k === "ArrowUp" || k === "ArrowDown") return did(() => this.move(k === "ArrowUp" ? -1 : 1));
      if (digit && "789".includes(digit)) return did(() => this.turnInto({ 7: "ol", 8: "ul", 9: "check" }[digit]!));
    }
    if (mod && e.altKey && digit) return did(() => { const n = Number(digit); if (n === 1) this.tip("h1", "Heading 1 is the SOP title. Type ## for a section heading."); else if (n <= 6) this.turnInto(n ? `h${n}` : "p"); });
    if (mod && (k === "/" || e.code === "Slash")) return did(() => this.host.open("keys"));
    if (e.altKey && k === "F10") return did(() => (this.bubble.hidden ? this.$('.etool [tabindex="0"]') : all(".bbtn", this.bubble).find((b) => b.offsetParent))?.focus());
    if (k === "Escape") { this.bubble.hidden = true; this.escaped = true; return this.say("Press Tab to leave the editor."); }
    const c = this.ctx();
    if (k === "Tab" && !mod && !e.altKey && !this.escaped) {
      if (c.cell) return did(() => { const at = c.cell!; if (e.shiftKey || all("th,td", at.closest("table")!).pop() !== at) this.step(at, e.shiftKey ? -1 : 1); else if (!isPhone()) this.addLastRow(at.closest("table")!); });
      if (c.li) return did(() => (e.shiftKey ? this.outdent(c.li!) : this.indent(c.li!)));
    }
    if (k !== "Shift") this.escaped = false;
    if (k === "ArrowDown" && !e.shiftKey && c.cell) { const tb = c.cell.closest("table")!; if (c.cell.parentElement === tb.rows[tb.rows.length - 1] && !tb.nextElementSibling) did(() => { this.checkpoint(); const p = line(); tb.after(p); this.placeAt(p); this.changed(); }); }
  }
  private step(cell: HTMLElement, dir: number) {
    const cells = all("th,td", cell.closest("table")!), next = cells[cells.indexOf(cell) + dir];
    if (!next) return;
    this.ed.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(next);
    this.select(r);
  }
}
