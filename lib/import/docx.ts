// Reads a Word file in the browser: unzips it, then turns its paragraphs, lists and tables into HTML.
import { ImportError, OPEN_FAIL, type Raw } from "./types";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const MAX_XML = 60 * 1024 * 1024;
export const MACROS = "This file type can contain macros, so we can’t import it. In Word, choose File > Save As > Word Document (.docx), then upload that.";

async function inflate(data: Uint8Array) {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // A small file can unpack to something enormous.
    if (size > MAX_XML) { void reader.cancel(); throw new ImportError(OPEN_FAIL, "damaged"); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
}
function unzip(buf: ArrayBuffer) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), files = new Map<string, { flags: number; method: number; size: number; at: number }>(), damaged = () => new ImportError(OPEN_FAIL, "damaged");
  let end = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw damaged();
  let p = dv.getUint32(end + 16, true);
  for (let k = dv.getUint16(end + 10, true); k > 0; k--) {
    if (p + 46 > buf.byteLength || dv.getUint32(p, true) !== 0x02014b50) throw damaged();
    const name = dv.getUint16(p + 28, true);
    files.set(new TextDecoder().decode(u8.subarray(p + 46, p + 46 + name)), { flags: dv.getUint16(p + 8, true), method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), at: dv.getUint32(p + 42, true) });
    p += 46 + name + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return async (name: string) => {
    const f = files.get(name);
    if (!f) return null;
    if (f.flags & 1) throw new ImportError(OPEN_FAIL, "locked");
    if (f.at + 30 > buf.byteLength) throw damaged();
    const start = f.at + 30 + dv.getUint16(f.at + 26, true) + dv.getUint16(f.at + 28, true), data = u8.subarray(start, start + f.size);
    if (f.method !== 0 && f.method !== 8) throw damaged();
    return new TextDecoder().decode(f.method ? await inflate(data) : data);
  };
}

const isW = (el: Element | null, name: string) => !!el && el.namespaceURI === W && el.localName === name;
const kids = (el: Element | null, name: string) => (el ? [...el.children].filter((c) => isW(c, name)) : []);
const kid = (el: Element | null, name: string) => kids(el, name)[0] ?? null;
const attr = (el: Element | null, name: string) => (el ? (el.getAttributeNS(W, name) ?? el.getAttribute("w:" + name)) : null);
const val = (el: Element | null) => attr(el, "val");
const inside = (el: Element) => kid(el, "sdtContent") ?? el;
function xml(s: string | null) {
  if (!s) return null;
  const d = new DOMParser().parseFromString(s, "application/xml");
  if (d.getElementsByTagName("parsererror").length) throw new ImportError(OPEN_FAIL, "damaged");
  return d;
}
type Kind = "ul" | "ol" | "check";

export async function docxToRaw(buf: ArrayBuffer, stage: (n: number) => void): Promise<Raw> {
  const u8 = new Uint8Array(buf);
  if (!(u8[0] === 0x50 && u8[1] === 0x4b)) throw new ImportError(OPEN_FAIL, u8[0] === 0xd0 && u8[1] === 0xcf ? "locked" : "damaged");
  const read = unzip(buf), types = await read("[Content_Types].xml");
  if (types && /macroEnabled/i.test(types)) throw new ImportError(MACROS);
  const docXml = await read("word/document.xml");
  if (!docXml) throw new ImportError(OPEN_FAIL, "damaged");
  stage(1);
  const [stylesXml, numXml, relsXml] = await Promise.all(["word/styles.xml", "word/numbering.xml", "word/_rels/document.xml.rels"].map(read));
  const main = xml(docXml)!, stylesDoc = xml(stylesXml), numDoc = xml(numXml), relsDoc = xml(relsXml);

  // Custom styles based on "heading 2" still count as headings.
  const styles: Record<string, { name: string; based: string | null; numPr: Element | null }> = {};
  for (const s of stylesDoc?.getElementsByTagNameNS(W, "style") ?? []) { const id = attr(s, "styleId") ?? ""; styles[id] = { name: val(kid(s, "name")) ?? id, based: val(kid(s, "basedOn")), numPr: kid(kid(s, "pPr"), "numPr") }; }
  const styleOf = (id: string | null) => {
    const out = { heading: 0, title: false, toc: false, numPr: null as Element | null };
    for (let cur = id, d = 0; cur && d < 8; d++) {
      const st = styles[cur] as (typeof styles)[string] | undefined, name = st?.name ?? cur, m = name.match(/^heading\s*(\d)$/i);
      if (!out.heading && !out.title) { if (m) out.heading = Number(m[1]); else if (/^title$/i.test(name)) out.title = true; else if (/^toc\s*\d|^toc heading$/i.test(name)) out.toc = true; }
      out.numPr ??= st?.numPr ?? null;
      cur = st?.based ?? null;
    }
    return out;
  };
  const nums: Record<string, string | null> = {}, abs: Record<string, Record<string, { fmt: string | null; text: string }>> = {};
  for (const a of numDoc?.getElementsByTagNameNS(W, "abstractNum") ?? []) abs[attr(a, "abstractNumId") ?? ""] = Object.fromEntries(kids(a, "lvl").map((l) => [attr(l, "ilvl"), { fmt: val(kid(l, "numFmt")), text: val(kid(l, "lvlText")) ?? "" }]));
  for (const n of numDoc?.getElementsByTagNameNS(W, "num") ?? []) nums[attr(n, "numId") ?? ""] = val(kid(n, "abstractNumId"));
  const listKind = (numId: string, lvl: number): Kind => {
    const a = abs[nums[numId] ?? ""], l = a?.[lvl] ?? a?.[0];
    return !l ? "ul" : /[☐☑☒□❑]/.test(l.text) ? "check" : !l.fmt || l.fmt === "bullet" || l.fmt === "none" ? "ul" : "ol";
  };
  const links = new Map([...(relsDoc?.getElementsByTagName("Relationship") ?? [])].map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]));

  const R = { styles: 0, footnotes: 0, comments: 0, tracked: 0, merged: 0, flattened: 0, textboxes: 0, objects: 0, toc: 0, nestedTables: 0 };
  const make = <K extends keyof HTMLElementTagNameMap>(t: K) => document.createElement(t), text = (s: string) => document.createTextNode(s);
  const out = make("div");
  let stack: { el: HTMLElement; kind: Kind }[] = [];

  function media(el: Element, into: Node, extra: Node[], inCell: boolean) {
    const box = el.getElementsByTagNameNS(W, "txbxContent")[0];
    if (box) {
      R.textboxes++;
      const holder = make("div"), saved = stack;
      stack = []; blocks(box, holder, true); stack = saved;
      if (inCell) into.appendChild(text(` ${holder.textContent?.trim()} `)); else extra.push(...holder.childNodes);
    } else if (el.localName === "object" && !el.getElementsByTagNameNS("*", "imagedata").length) R.objects++;
    else extra.push(make("img"));
  }
  function run(r: Element, into: Node, extra: Node[], inCell: boolean) {
    const pr = kid(r, "rPr"), on = (n: string) => { const e = kid(pr, n); return !!e && !/^(0|false|none)$/i.test(val(e) ?? ""); }, color = val(kid(pr, "color")), fill = attr(kid(pr, "shd"), "fill") ?? "";
    if ((color && !/^(auto|000000)$/i.test(color)) || ["highlight", "u", "strike", "dstrike"].some(on) || (fill && !/^(auto|FFFFFF)$/i.test(fill))) R.styles++;
    const holder = make("span");
    let target: HTMLElement = holder;
    for (const [n, tag] of [["b", "strong"], ["i", "em"]] as const) if (on(n)) { const e = make(tag); target.appendChild(e); target = e; }
    for (const c of r.children) {
      const n = c.localName;
      if (c.namespaceURI !== W) { if (n === "AlternateContent") media(c, target, extra, inCell); }
      else if (n === "t") target.appendChild(text(c.textContent ?? ""));
      else if (n === "tab" || n === "ptab") target.appendChild(text(" "));
      else if (n === "noBreakHyphen") target.appendChild(text("-"));
      else if (n === "br" || n === "cr") { if (!/page|column/.test(attr(c, "type") ?? "")) target.appendChild(make("br")); }
      else if (n === "drawing" || n === "pict" || n === "object") media(c, target, extra, inCell);
      else if (n === "footnoteReference" || n === "endnoteReference") R.footnotes++;
      else if (n === "commentReference") R.comments++;
    }
    if (holder.textContent || holder.querySelector("br")) for (const n of [...holder.childNodes]) into.appendChild(n);
  }
  function inline(el: Element, into: Node, extra: Node[], inCell: boolean) {
    for (const c of el.children) {
      const n = c.localName;
      if (c.namespaceURI !== W) { if (n === "AlternateContent") media(c, into, extra, inCell); }
      else if (n === "r") run(c, into, extra, inCell);
      else if (n === "hyperlink") {
        const href = links.get(c.getAttributeNS(REL, "id") ?? c.getAttribute("r:id")) ?? "";
        if (/^(https?:|mailto:)/i.test(href)) { const a = make("a"); a.setAttribute("href", href); into.appendChild(a); inline(c, a, extra, inCell); } else inline(c, into, extra, inCell);
      }
      else if (n === "ins" || n === "moveTo") { R.tracked++; inline(c, into, extra, inCell); }
      else if (n === "del" || n === "moveFrom") R.tracked++;
      else if (n === "sdt") inline(inside(c), into, extra, inCell);
      else if (["smartTag", "customXml", "fldSimple", "bdo", "dir", "sdtContent"].includes(n)) inline(c, into, extra, inCell);
    }
  }
  function listItem(kind: Kind, level: number, frag: HTMLElement) {
    if (level > 2) { R.flattened++; level = 2; }
    while (stack.length > level + 1) stack.pop();
    if (stack.length === level + 1 && stack[level].kind !== kind) stack.pop();
    while (stack.length < level + 1) {
      const l = make(kind === "ol" ? "ol" : "ul"), up = stack[stack.length - 1]?.el;
      if (kind === "check") l.className = "contains-task-list";
      if (up) { if (!up.lastElementChild) up.appendChild(make("li")); up.lastElementChild!.appendChild(l); } else out.appendChild(l);
      stack.push({ el: l, kind });
    }
    const li = make("li");
    if (kind === "check") { const c = make("input"); c.setAttribute("type", "checkbox"); li.append(c, " "); }
    li.append(...frag.childNodes);
    stack[level].el.appendChild(li);
  }
  function para(p: Element, target: Node, inBox: boolean) {
    const pr = kid(p, "pPr"), st = styleOf(val(kid(pr, "pStyle"))), numPr = kid(pr, "numPr") ?? st.numPr, numId = val(kid(numPr, "numId")), lvl = Number(val(kid(numPr, "ilvl")) ?? 0);
    if (st.toc) { R.toc++; return; }
    const frag = make("span"), extra: Node[] = [];
    inline(p, frag, extra, false);
    const has = frag.textContent?.trim() || frag.querySelector("br");
    if (has && numId && numId !== "0" && !st.heading && !st.title && !inBox) listItem(listKind(numId, lvl), lvl, frag);
    else if (has) {
      stack = [];
      const el = document.createElement(st.title ? "h1" : st.heading ? `h${Math.min(st.heading, 9)}` : "p");
      el.append(...frag.childNodes);
      target.appendChild(el);
    }
    if (extra.length) { stack = []; extra.forEach((x) => target.appendChild(x)); }
  }
  function cell(tc: Element, into: HTMLElement) {
    let first = true;
    const lines = (el: Element) => {
      for (const c of el.children) {
        if (isW(c, "p")) {
          const frag = make("span"), extra: Node[] = [];
          inline(c, frag, extra, true);
          if (frag.textContent?.trim()) { if (!first) into.appendChild(make("br")); into.append(...frag.childNodes); first = false; }
          into.append(...extra);
        } else if (isW(c, "tbl")) { R.nestedTables++; for (const tr of kids(c, "tr")) kids(tr, "tc").forEach(lines); }
        else if (isW(c, "sdt")) lines(inside(c));
      }
    };
    lines(tc);
  }
  function table(tbl: Element, target: Node) {
    stack = [];
    const t = make("table"), head = make("thead"), body = make("tbody"), rows = kids(tbl, "tr");
    rows.forEach((tr, i) => {
      const row = make("tr"), tag = i === 0 && rows.length > 1 ? "th" : "td";
      for (const tc of [...tr.children].flatMap((c) => (isW(c, "tc") ? [c] : isW(c, "sdt") ? kids(inside(c), "tc") : []))) {
        const pr = kid(tc, "tcPr"), span = Math.min(Number(val(kid(pr, "gridSpan")) ?? 1), 12), vm = kid(pr, "vMerge"), el = make(tag);
        if (vm && val(vm) !== "restart") R.merged++; else cell(tc, el);
        row.appendChild(el);
        if (span > 1) { R.merged++; for (let k = 1; k < span; k++) row.appendChild(make(tag)); }
      }
      (tag === "th" ? head : body).appendChild(row);
    });
    if (head.children.length) t.appendChild(head);
    t.appendChild(body);
    target.appendChild(t);
  }
  function blocks(parent: Element, target: Node, inBox: boolean) {
    for (const c of parent.children) {
      if (isW(c, "p")) para(c, target, inBox);
      else if (isW(c, "tbl")) table(c, target);
      else if (isW(c, "sdt")) { if (/table of contents/i.test(val(c.getElementsByTagNameNS(W, "docPartGallery")[0] ?? null) ?? "")) R.toc++; else blocks(inside(c), target, inBox); }
      else if (isW(c, "customXml") || isW(c, "ins")) blocks(c, target, inBox);
    }
  }
  const body = main.getElementsByTagNameNS(W, "body")[0];
  if (!body) throw new ImportError(OPEN_FAIL, "damaged");
  blocks(body, out, false);
  stage(2);
  return { html: out.innerHTML, extra: R };
}
