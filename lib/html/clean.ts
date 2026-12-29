import { slugify } from "../text";
import { HEADS, all, parseBody } from "./dom";

export type CleanReport = { images: number; videos: number; headingsMoved: number; deepHeadings: number; styles: number; removed: string[]; links: number; tables: number };

const ALLOWED = new Set(["H2", "H3", "H4", "H5", "H6", "P", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "STRONG", "EM", "A", "BR", "CODE"]);
const DROP = new Set(["SCRIPT", "STYLE", "SOURCE", "FORM", "BUTTON", "SELECT", "TEXTAREA", "META", "LINK", "TITLE", "HEAD", "NOSCRIPT", "TEMPLATE", "MATH"]);
const IMAGES = new Set(["IMG", "PICTURE", "SVG", "CANVAS"]);
const MEDIA = new Set(["VIDEO", "IFRAME", "EMBED", "OBJECT", "AUDIO"]);
const BLOCKISH = new Set(["DIV", "SECTION", "ARTICLE", "HEADER", "FOOTER", "MAIN", "BLOCKQUOTE", "PRE", "FIGURE", "FIGCAPTION", "ADDRESS", "DD", "DT"]);
const NOTED = new Set(["BLOCKQUOTE", "HR", "PRE", "U", "S", "DEL", "MARK", "SUP", "SUB"]);
export const SAFE_HREF = /^(https?:|mailto:|\/(?![/\\])|#)/i;

const childOf = (n: Element, test: (c: Element) => boolean) => [...n.children].some(test);
const isCheckbox = (c: Element) => c.tagName === "INPUT" && c.getAttribute("type") === "checkbox";

/* The one allow-list for SOP text: Headings 2 to 6, paragraphs, lists, checklists, tables, bold, italic, links and line breaks.
   Anything else is unwrapped, keeping its text, or dropped. Paste, upload and every save go through it. The server also runs
   its own sanitizer after this (server/content.ts).
   markers: leave a "removed" marker where an image or video was, for the editor. */
export function cleanHTML(input: string, o: { markers?: boolean } = {}): { html: string; report: CleanReport } {
  const report: CleanReport = { images: 0, videos: 0, headingsMoved: 0, deepHeadings: 0, styles: 0, removed: [], links: 0, tables: 0 };
  const src = parseBody(input), doc = src.ownerDocument, out = doc.createElement("div");
  const make = (tag: string, text = "", cls = "") => {
    const e = doc.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const walk = (node: Node, parent: Element) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) { parent.appendChild(doc.createTextNode(child.textContent ?? "")); continue; }
      if (child.nodeType !== 1) continue;
      const n = child as HTMLElement;
      let tag = n.tagName.toUpperCase();
      if (n.getAttribute("style") || n.getAttribute("color") || n.getAttribute("face") || /color|font|size/i.test(n.getAttribute("class") ?? "")) report.styles++;
      if (IMAGES.has(tag)) { report.images++; if (o.markers) parent.appendChild(make("p", "Image removed", "removed-mark")); continue; }
      if (MEDIA.has(tag)) {
        report.videos++;
        const url = n.getAttribute("src") || n.querySelector("source")?.getAttribute("src") || "";
        if (/^https?:/i.test(url)) { const p = make("p"), a = make("a", url); a.setAttribute("href", url); p.appendChild(a); parent.appendChild(p); }
        else if (o.markers) parent.appendChild(make("p", "Video removed", "removed-mark"));
        continue;
      }
      if (DROP.has(tag)) continue;
      if (tag === "B") tag = "STRONG";
      if (tag === "I") tag = "EM";
      if (tag === "H1") { tag = "H2"; report.headingsMoved++; }
      if (/^H[7-9]$/.test(tag)) { tag = "H6"; report.deepHeadings++; }
      // Word and Google Docs mark bold and italic with styles on spans.
      if (tag === "SPAN") {
        const st = (n.getAttribute("style") || "").toLowerCase();
        const bold = /font-weight:\s*(bold|[6-9]00)/.test(st), ital = /font-style:\s*italic/.test(st);
        if (bold || ital) {
          let target = parent;
          if (bold) { const s = make("strong"); target.appendChild(s); target = s; }
          if (ital) { const e = make("em"); target.appendChild(e); target = e; }
          walk(n, target);
          continue;
        }
      }
      if (tag === "INPUT") {
        if (isCheckbox(n) && n.closest("li")) { const c = make("input"); c.setAttribute("type", "checkbox"); c.setAttribute("disabled", ""); parent.appendChild(c); }
        continue;
      }
      if (!ALLOWED.has(tag)) {
        if (BLOCKISH.has(tag) && parent === out && !n.querySelector("p,h1,h2,h3,h4,h5,h6,ul,ol,table,div")) {
          const p = make("p");
          walk(n, p);
          if (p.textContent?.trim()) parent.appendChild(p);
        } else walk(n, parent);
        if (NOTED.has(tag) && !report.removed.includes(tag)) report.removed.push(tag);
        continue;
      }
      const el = make(tag.toLowerCase());
      if (tag === "A") {
        const h = (n.getAttribute("href") || "").trim();
        if (!SAFE_HREF.test(h)) { walk(n, parent); continue; }
        el.setAttribute("href", h);
        report.links++;
      }
      const span = Number(n.getAttribute("colspan")), start = Number(n.getAttribute("start"));
      if ((tag === "TH" || tag === "TD") && span > 1) el.setAttribute("colspan", String(Math.min(Math.floor(span), 12)));
      if (tag === "UL" && (n.classList.contains("contains-task-list") || childOf(n, (li) => li.tagName === "LI" && childOf(li, isCheckbox)))) el.className = "contains-task-list";
      if (tag === "LI" && (n.classList.contains("task-list-item") || childOf(n, isCheckbox))) el.className = "task-list-item";
      if (tag === "OL" && start > 1) el.setAttribute("start", String(Math.floor(start)));
      if (/^H[2-6]$/.test(tag) && n.id) el.id = slugify(n.id);
      if (tag === "P" && o.markers && n.classList.contains("removed-mark")) el.className = "removed-mark";
      if (tag === "TABLE") report.tables++;
      parent.appendChild(el);
      walk(n, el);
    }
  };
  walk(src, out);
  for (const e of all(`p,${HEADS}`, out)) if (!e.textContent?.trim() && !e.querySelector("input") && !e.classList.contains("removed-mark")) e.remove();
  // Every heading gets an id of its own, for links and "On this page".
  const used = new Set<string>();
  for (const h of all(HEADS, out)) {
    const base = h.id || slugify(h.textContent) || "section";
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    h.id = id;
  }
  return { html: out.innerHTML, report };
}

export const headingsOf = (html: string) =>
  all(HEADS, parseBody(html)).map((h) => ({ level: Number(h.tagName[1]), id: h.id, text: (h.textContent ?? "").replace(/\s+/g, " ").trim() }));

export function stripMarkers(html: string) {
  const b = parseBody(html);
  all(".removed-mark", b).forEach((m) => m.remove());
  return cleanHTML(b.innerHTML).html;
}
/** Same text and formatting, whichever parser wrote the HTML. */
export const sameContent = (a: string, b: string) => a === b || cleanHTML(a).html === cleanHTML(b).html;

/** Words in the text. Block edges and line breaks count as spaces. */
export function countWords(html: string) {
  const d = parseBody(html);
  all(".removed-mark", d).forEach((m) => m.remove());
  all("br", d).forEach((b) => b.replaceWith(" "));
  all("p,h1,h2,h3,h4,h5,h6,li,ul,ol,table,thead,tbody,tr,td,th", d).forEach((el) => { el.before(" "); el.after(" "); });
  const t = (d.textContent ?? "").trim();
  return t ? t.split(/\s+/).length : 0;
}
