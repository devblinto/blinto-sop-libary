// Turns a paste or an uploaded file into clean SOP text, in the browser, and says exactly what changed on the way.
import { cleanHTML, countWords } from "../html/clean";
import { HEADS, all, parseBody } from "../html/dom";
import { listAnd, plural, squash } from "../text";
import { MACROS, docxToRaw } from "./docx";
import { looksLikeMarkdown, mdToRaw, txtToRaw } from "./text";
import { ImportError, type ImportReport, type Imported, type Raw } from "./types";

export { ImportError };
export type { ImportReport, Imported };
export const STAGES = ["Reading file", "Keeping headings, lists and tables", "Checking for images"];
export const BLOCKED_MEDIA = "Images and video can’t be added to SOPs. Describe the step in words, or add a link to where the file is kept.";
const LIMITS = { bytes: 10 * 1024 * 1024, words: 50000, longWords: 10000, ms: 30000 };
const SUPPORTED = "Word (.docx), Markdown (.md) or plain text (.txt)";
const num = (n: number) => n.toLocaleString("en-GB");

/* ---------- Files, checked before anything is read ---------- */
const size = (n: number) => { const m = n / 1048576; return m >= 1 ? `${m >= 10.5 ? Math.round(m) : Math.round(m * 10) / 10} MB` : `${Math.max(1, Math.round(n / 1024))} KB`; };
function unsupported(ext: string, mime: string) {
  if (ext === "pdf") return `We can’t import PDF files. Open the PDF in Word or Google Docs, save it as .docx, then upload that. We accept ${SUPPORTED}.`;
  if (["docm", "dotm", "xlsm"].includes(ext)) return MACROS;
  if (["doc", "rtf", "odt", "pages", "wps", "dot", "dotx"].includes(ext)) return `We can’t import .${ext} files. Open it in Word or Google Docs, save it as .docx, then upload that. We accept ${SUPPORTED}.`;
  if (/^(image|video|audio)\//.test(mime) || /^(png|jpe?g|gif|webp|heic|bmp|svg|tiff?|mp4|mov|avi|webm|mkv|mp3|wav|m4a)$/.test(ext)) return `${BLOCKED_MEDIA} To import a document, upload ${SUPPORTED}.`;
  if (["html", "htm"].includes(ext)) return `We can’t import web pages. Copy the text from the page and paste it instead, or upload ${SUPPORTED}.`;
  return `We can’t import ${ext ? `.${ext} files` : "this file"}. Upload ${SUPPORTED}, up to 10 MB. Using Google Docs? Choose File > Download > Microsoft Word (.docx). For a PDF, open it in Word or Google Docs and save it as .docx.`;
}
function checkFile(file: File): "docx" | "md" | "txt" {
  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase(), kind = ext === "markdown" ? "md" : ext;
  if (kind !== "docx" && kind !== "md" && kind !== "txt") throw new ImportError(unsupported(ext, file.type));
  if (file.size > LIMITS.bytes) throw new ImportError(`This file is ${size(file.size)}. The limit is 10 MB. Paste the text instead, or remove the images from the file and try again.`);
  if (!file.size) throw new ImportError("This file is empty. We found no text in it.");
  return kind;
}
function decode(buf: ArrayBuffer) {
  const u = new Uint8Array(buf);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder("utf-16le").decode(u.subarray(2));
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder("utf-16be").decode(u.subarray(2));
  return new TextDecoder("utf-8").decode(u);
}
export async function fromFile(file: File, o: { signal?: AbortSignal; onStage?: (n: number) => void } = {}): Promise<Imported> {
  const kind = checkFile(file), stage = (n: number) => o.onStage?.(n);
  const work = async () => {
    stage(0);
    const buf = await file.arrayBuffer();
    if (kind === "docx") return finish(await docxToRaw(buf, stage), kind, file.name);
    stage(1);
    const raw = (kind === "md" ? mdToRaw : txtToRaw)(decode(buf));
    stage(2);
    return finish(raw, kind, file.name);
  };
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new ImportError("This is taking too long. Nothing was saved.", "timeout")), LIMITS.ms);
    o.signal?.addEventListener("abort", () => { clearTimeout(t); no(new ImportError("Import cancelled. Nothing was saved.", "cancel")); });
    work().then(ok, (e) => no(e instanceof ImportError ? e : new ImportError("We couldn’t read this file. Save it again in Word, then try again.", "damaged"))).finally(() => clearTimeout(t));
  });
}

/* ---------- Paste ---------- */
/** Images and video move out of their paragraph first, so the marker left behind sits on its own line. */
function hoistMedia(box: HTMLElement) {
  const M = "img,picture,svg,canvas,video,iframe,embed,object,audio", after = new Map<Element, Element>();
  for (const m of all(M, box)) {
    if (m.parentElement?.closest(M)) continue;
    let top: Element = m;
    while (top.parentElement && top.parentElement !== box) top = top.parentElement;
    if (top === m) continue;
    (after.get(top) ?? top).after(m);
    after.set(top, m);
  }
}
function stripPrefix(el: Element, re: RegExp) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let pre = "";
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const whole = pre + n.textContent, m = whole.match(re);
    if (m) { n.textContent = whole.slice(m[0].length); return; }
    if (n.textContent?.trim()) return;
    pre += n.textContent;
    n.textContent = "";
  }
}
/** Typed bullets and numbers ("• item", "1) item") become real lists. */
function typedLists(box: HTMLElement) {
  let open = null as { list: HTMLElement; kind: string } | null;
  for (const el of [...box.children]) {
    const t: string = el.tagName === "P" ? (el.textContent ?? "").replace(/^\s+/, "") : "";
    const k: string = /^([•·▪◦‣]|[-*])\s+/.test(t) || (open?.kind === "ul" && /^o\s/.test(t)) ? "ul" : /^\d{1,2}[.)]\s+/.test(t) ? "ol" : "";
    if (!k) { open = null; continue; }
    if (open?.kind !== k) { open = { list: document.createElement(k), kind: k }; el.before(open.list); }
    const li = document.createElement("li");
    stripPrefix(el, k === "ul" ? /^\s*([•·▪◦‣o]|[-*])\s+/ : /^\s*\d{1,2}[.)]\s+/);
    li.append(...el.childNodes);
    open.list.appendChild(li);
    el.remove();
  }
}
/** Word pastes lists as paragraphs styled "mso-list: l0 level2", with the bullet in a span of its own. */
function wordLists(box: HTMLElement) {
  let stack: { el: HTMLElement; tag: string }[] = [];
  for (const el of all("p", box)) {
    const style = el.getAttribute("style") ?? "", m = style.match(/mso-list:\s*l\d+\s+level(\d)/i);
    if (!m) { if (el.parentElement === box || !el.closest("li")) stack = []; continue; }
    const level = Math.min(Number(m[1]) - 1, 2), mark = all("[style]", el).find((s) => /mso-list:\s*Ignore/i.test(s.getAttribute("style")!)), glyph = mark?.textContent?.trim() ?? "";
    mark?.remove();
    const tag = /^[\da-z]{1,3}[.)]$/i.test(glyph) ? "ol" : "ul";
    if (!stack.length || el.previousElementSibling !== stack[0].el) stack = [];
    while (stack.length > level + 1) stack.pop();
    if (stack.length === level + 1 && stack[level].tag !== tag) stack.pop();
    while (stack.length < level + 1) {
      const l = document.createElement(tag), up = stack[stack.length - 1]?.el;
      if (up) { if (!up.lastElementChild) up.appendChild(document.createElement("li")); up.lastElementChild!.appendChild(l); } else el.before(l);
      stack.push({ el: l, tag });
    }
    const li = document.createElement("li");
    li.append(...el.childNodes);
    stack[level].el.appendChild(li);
    el.remove();
  }
}
function pasted(html: string, text: string): Raw {
  if ((html && html.replace(/<[^>]*>/g, "").trim()) || /<(img|video|iframe|table)/i.test(html)) {
    const box = parseBody(html);
    // Google Docs wraps the whole paste in a <b> that isn't bold.
    for (const b of all("b", box)) if (/^docs-internal-guid/.test(b.id) || /font-weight:\s*(normal|400)/i.test(b.getAttribute("style") ?? "")) b.replaceWith(...b.childNodes);
    wordLists(box);
    typedLists(box);
    return { html: box.innerHTML, extra: {} };
  }
  return looksLikeMarkdown(text) ? mdToRaw(text) : txtToRaw(text);
}
export const fromPaste = (html: string, text: string) => finish(pasted(html, text), "paste", "");

/* ---------- Finishing: title, heading levels, tables, then the allow-list ---------- */
const ANY_HEAD = "h1,h2,h3,h4,h5,h6,h7,h8,h9";
/** When Heading 1 is used for sections, every heading moves down one level, so the order is kept. */
function shiftHeadings(box: HTMLElement) {
  const heads = all(ANY_HEAD, box), deep = heads.filter((h) => Number(h.tagName[1]) > 6).length, shifted = heads.some((h) => h.tagName === "H1");
  if (shifted) for (const h of heads) { const n = box.ownerDocument.createElement(`h${Math.min(Number(h.tagName[1]) + 1, 9)}`); n.append(...h.childNodes); h.replaceWith(n); }
  return { shifted, deep };
}
function finish(raw: Raw, source: ImportReport["source"], fileName: string): Imported {
  const box = parseBody(raw.html), first = box.querySelector(ANY_HEAD);
  let title = "", titleFrom: ImportReport["titleFrom"] = "";
  // The Title style, or a first Heading 1, is the SOP's title.
  if (first?.tagName === "H1") { title = squash(first.textContent ?? ""); first.remove(); titleFrom = "heading"; }
  const { shifted, deep } = shiftHeadings(box);
  for (const t of all("table", box)) {
    const rows = all("tr", t);
    if (t.querySelector("th") || t.parentElement?.closest("table") || rows.length < 2) continue;
    const head = document.createElement("thead"), tr = document.createElement("tr");
    for (const c of [...rows[0].children]) { const th = document.createElement("th"); th.append(...c.childNodes); if (c.getAttribute("colspan")) th.setAttribute("colspan", c.getAttribute("colspan")!); tr.appendChild(th); }
    head.appendChild(tr);
    rows[0].remove();
    t.prepend(head);
  }
  hoistMedia(box);
  const clean = cleanHTML(box.innerHTML, { markers: true }), d = parseBody(clean.html), lists = all("ul,ol", d).filter((l) => !l.parentElement?.closest("li")), isCheck = (l: Element | null) => !!l?.classList.contains("contains-task-list");
  if (!title && fileName) { title = squash(fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ")).replace(/^./, (c) => c.toUpperCase()); titleFrom = "file"; }
  else if (!title) { title = squash(d.querySelector(HEADS)?.textContent ?? ""); if (title) titleFrom = "first-heading"; }
  const fm = raw.meta?.title;
  if (typeof fm === "string" && fm.trim()) { title = fm.trim(); titleFrom = "front-matter"; }

  const words = countWords(clean.html);
  if (!words && !d.querySelector(".removed-mark")) throw new ImportError(`We found no text in ${source === "paste" ? "what you pasted" : "this file"}.`, "empty");
  if (words > LIMITS.words) throw new ImportError(`This has ${num(words)} words. The limit is ${num(LIMITS.words)}. Split it into several SOPs, then import each one.`, "long");
  const x = { styles: 0, footnotes: 0, comments: 0, tracked: 0, merged: 0, flattened: 0, textboxes: 0, objects: 0, toc: 0, nestedTables: 0, code: 0, quotes: 0, hr: 0, ...raw.extra };
  const report: ImportReport = {
    ...x, ...clean.report, styles: clean.report.styles + x.styles, source, fileName, title, titleFrom, shifted, words, long: words > LIMITS.longWords,
    headingsMoved: shifted ? 0 : clean.report.headingsMoved, deepHeadings: shifted ? deep : clean.report.deepHeadings,
    kept: {
      headings: all(HEADS, d).length, lists: lists.filter((l) => !isCheck(l)).length, checklists: lists.filter(isCheck).length, items: all("li", d).filter((li) => !isCheck(li.parentElement)).length,
      tables: all("table", d).length, links: all("a[href]", d).length, bold: !!d.querySelector("strong"), italic: !!d.querySelector("em"),
    },
  };
  return { html: clean.html, report, title: title.slice(0, 120), meta: raw.meta ?? {} };
}
/** A paste inside the editor: the same cleaning, but no title is taken out. */
export function forEditor(html: string, text: string, plain: boolean) {
  const box = parseBody((plain ? txtToRaw(text) : pasted(html, text)).html), { shifted, deep } = shiftHeadings(box);
  hoistMedia(box);
  const clean = cleanHTML(box.innerHTML, { markers: true });
  return { html: clean.html, report: { ...clean.report, shifted, deepHeadings: shifted ? deep : clean.report.deepHeadings, headingsMoved: shifted ? 0 : clean.report.headingsMoved } };
}

/* ---------- What changed, in plain words ---------- */
export type ImportSummary = { kept: string; removed: { label: string; text: string }[]; changed: string[]; formatting: string; notImported: string; long: string };
export function describe(r: ImportReport): ImportSummary {
  const k = r.kept, removed: ImportSummary["removed"] = [], changed: string[] = [], was = (n: number) => (n === 1 ? "was" : "were");
  const kept = [k.headings && plural(k.headings, "heading"), k.lists && `${plural(k.lists, "list")} (${plural(k.items, "item")})`, k.checklists && plural(k.checklists, "checklist"), k.tables && plural(k.tables, "table"), k.links && plural(k.links, "link")].filter(Boolean) as string[];
  const styled = k.bold && k.italic ? "bold and italic" : k.bold ? "bold" : k.italic ? "italic" : "", media = [r.images && plural(r.images, "image"), r.videos && plural(r.videos, "video")].filter(Boolean) as string[], one = r.images + r.videos === 1;
  if (media.length) removed.push({ label: listAnd(media), text: `Removed ${listAnd(media)}. SOPs are text only, so describe what ${one ? "it" : "they"} showed in words. We’ve marked where ${one ? "it was" : "they were"}.` });
  if (r.objects) removed.push({ label: plural(r.objects, "embedded object"), text: `${plural(r.objects, "embedded object")}, such as a spreadsheet or chart, ${was(r.objects)} removed.` });
  if (r.footnotes) removed.push({ label: plural(r.footnotes, "footnote"), text: `${plural(r.footnotes, "footnote")} ${was(r.footnotes)} removed, and ${r.footnotes === 1 ? "its" : "their"} text wasn’t kept. Add anything important to the text itself.` });
  if (r.toc) removed.push({ label: "Table of contents", text: "The table of contents was removed. Readers get one automatically from your headings." });
  if (r.hr) removed.push({ label: plural(r.hr, "horizontal line"), text: `${plural(r.hr, "horizontal line")} ${was(r.hr)} removed. Headings separate the sections instead.` });
  if (r.titleFrom === "heading") changed.push(`The first Heading 1${r.source === "docx" ? " or Title" : ""}, “${r.title}”, became the SOP title.`);
  if (r.shifted) changed.push(`Your ${r.source === "paste" ? "text" : "file"} used Heading 1 for sections, and Heading 1 is the SOP title. So Heading 1 became Heading 2, and every other heading moved down one level to keep the order.`);
  else if (r.headingsMoved) changed.push(`${plural(r.headingsMoved, "Heading 1")} became Heading 2. Heading 1 is the SOP title.`);
  if (r.deepHeadings) changed.push(r.deepHeadings === 1 ? "1 heading was Heading 7 or lower. It’s now Heading 6, the smallest level." : `${r.deepHeadings} headings were Heading 7 or lower. They’re now Heading 6, the smallest level.`);
  if (r.merged) changed.push(`${plural(r.merged, "merged table cell")} ${was(r.merged)} split. The text stays in the first cell.`);
  if (r.nestedTables) changed.push("A table inside a table became plain text in its cell.");
  if (r.flattened) changed.push("Lists nested more than 3 levels deep were moved up to level 3.");
  if (r.textboxes) changed.push(`Text from ${plural(r.textboxes, "text box", "text boxes")} was kept as normal paragraphs.`);
  if (r.tracked) changed.push("Tracked changes were accepted: insertions kept, deletions dropped.");
  if (r.removed.some((t) => t === "BLOCKQUOTE" || t === "PRE") || r.code || r.quotes) changed.push("Quotes and code blocks became normal paragraphs.");
  const FMT: Record<string, string> = { U: "underline", S: "strikethrough", DEL: "strikethrough", MARK: "highlights", SUP: "superscript", SUB: "subscript" }, names = [...new Set(r.removed.map((t) => FMT[t]).filter(Boolean))];
  return {
    kept: kept.length ? listAnd(kept) + (styled && `, plus ${styled}`) : styled ? `Your paragraphs, with ${styled}` : "Your text, as paragraphs", removed, changed,
    formatting: r.styles || names.length ? `Colours, fonts and text sizes were removed${r.styles ? ` in ${plural(r.styles, "place")}` : ""}${names.length ? `, along with ${listAnd(names)}` : ""}, so every SOP looks the same. Your text is unchanged.` : "",
    notImported: r.source === "docx" ? `Not imported: page headers, footers, page numbers${r.comments ? ` and ${plural(r.comments, "comment")}` : " and comments"}.` : "",
    long: r.long ? `This has ${num(r.words)} words. Long SOPs are hard to follow. Consider splitting this one.` : "",
  };
}
export const hasChanges = (r: ImportReport) => { const d = describe(r); return !!(d.removed.length || d.changed.length > Number(r.titleFrom === "heading") || d.formatting || d.long); };
