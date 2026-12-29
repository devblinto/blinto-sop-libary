// Compares two versions of an SOP, block by block, then word by word inside a changed block.
import { esc, plural, slugify, squash } from "../text";
import { cleanHTML } from "./clean";
import { parseBody } from "./dom";

type Block = { tag: string; html: string; text: string; heading: string; id: string; list?: string; task?: boolean };
export type Diff = { html: string; added: number; removed: number; changed: number; sections: string[] };

function blocks(html: string): Block[] {
  const out: Block[] = [];
  let heading = "";
  const take = (el: Element, tag: string, o: Partial<Block> = {}) =>
    out.push({ tag, html: el.innerHTML, text: squash(el.textContent ?? ""), heading, id: el.id || "", ...o });
  for (const el of [...parseBody(html).children]) {
    const tag = el.tagName.toUpperCase();
    if (/^H[1-6]$/.test(tag)) heading = el.id || slugify(el.textContent);
    if (tag === "UL" || tag === "OL") for (const li of [...el.children]) take(li, "LI", { list: tag, task: el.classList.contains("contains-task-list"), id: "" });
    else if (tag === "TABLE") for (const tr of [...el.querySelectorAll("tr")]) take(tr, "TR", { id: "" });
    else take(el, tag);
  }
  return out;
}

type Op<T> = ["same", T, T] | ["del", T] | ["add", T];
function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): Op<T>[] {
  const n = a.length, m = b.length, t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = eq(a[i], b[j]) ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const ops: Op<T>[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (eq(a[i], b[j])) ops.push(["same", a[i++], b[j++]]);
    else if (t[i + 1][j] >= t[i][j + 1]) ops.push(["del", a[i++]]);
    else ops.push(["add", b[j++]]);
  }
  while (i < n) ops.push(["del", a[i++]]);
  while (j < m) ops.push(["add", b[j++]]);
  return ops;
}

function words(a: string, b: string) {
  const wa = a.split(/(\s+)/), wb = b.split(/(\s+)/);
  if (wa.length * wb.length > 250000) return `<del>${esc(a)}</del> <ins>${esc(b)}</ins>`;
  // Runs of removed or added words, with the spaces between them, become one mark.
  const runs: { k: string; t: string }[] = [];
  for (const [k, x] of lcs(wa, wb, (x, y) => x === y)) {
    const last = runs[runs.length - 1];
    if (last?.k === k) last.t += x; else runs.push({ k, t: x });
  }
  return runs.map(({ k, t }) => {
    if (k === "same" || !t.trim()) return k === "del" ? "" : esc(t);
    const lead = t.match(/^\s*/)![0], trail = t.match(/\s*$/)![0], tag = k === "del" ? "del" : "ins";
    return `${k === "add" ? lead : ""}<${tag}>${esc(t.trim())}</${tag}>${k === "add" ? trail : " "}`;
  }).join("");
}
function similar(a: string, b: string) {
  if (!a || !b) return false;
  const A = new Set(a.toLowerCase().split(/\W+/)), B = b.toLowerCase().split(/\W+/);
  return B.filter((w) => A.has(w)).length / Math.max(A.size, B.length) > 0.5;
}

function wrap(b: Block, inner: string, cls: string) {
  const tag = b.tag.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return `<${tag} class="${cls}"${b.id ? ` id="${esc(b.id)}"` : ""}>${inner}</${tag}>`;
  if (tag === "li") {
    const l = b.list === "OL" ? "ol" : "ul";
    return `<${l} class="dlist${b.task ? " contains-task-list" : ""}"><li class="${cls}${b.task ? " task-list-item" : ""}">${inner}</li></${l}>`;
  }
  if (tag === "tr") return `<table class="dtable"><tbody><tr class="${cls}">${inner}</tr></tbody></table>`;
  return `<${tag} class="${cls}">${inner}</${tag}>`;
}

export function diffHTML(before: string, after: string): Diff {
  const ops = lcs(blocks(cleanHTML(before).html), blocks(cleanHTML(after).html), (x, y) => x.tag === y.tag && x.text === y.text);
  let added = 0, removed = 0, changed = 0, html = "";
  const sections = new Set<string>();
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k], next = ops[k + 1];
    if (op[0] === "same") html += wrap(op[2], op[2].html, "dsame");
    // A removed block followed by a similar added one is one edited block.
    else if (op[0] === "del" && next?.[0] === "add" && next[1].tag === op[1].tag && similar(op[1].text, next[1].text)) {
      const y = next[1];
      changed++; sections.add(y.heading); k++;
      html += wrap(y, y.tag === "TR" ? y.html : words(op[1].text, y.text), "dchg");
    }
    else if (op[0] === "add") { added++; sections.add(op[1].heading); html += wrap(op[1], op[1].html, "dadd"); }
    else { removed++; sections.add(op[1].heading); html += wrap(op[1], op[1].html, "ddel"); }
  }
  // Neighbouring list items and rows go back into one list or table.
  html = html.replace(/<\/ul><ul class="dlist( contains-task-list)?">/g, "").replace(/<\/ol><ol class="dlist">/g, "").replace(/<\/tbody><\/table><table class="dtable"><tbody>/g, "");
  return { html, added, removed, changed, sections: [...sections].filter(Boolean) };
}

export function diffSummary(d: Pick<Diff, "added" | "removed" | "changed" | "sections">) {
  const parts = [d.added && `${d.added} added`, d.removed && `${d.removed} removed`, d.changed && `${d.changed} edited`].filter(Boolean);
  return parts.length ? `${plural(d.sections.length || 1, "section")} changed: ${parts.join(", ")}` : "No changes to the text";
}
