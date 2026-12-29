// Plain text and Markdown to HTML. cleanHTML has the last word on what's kept.
import { esc } from "../text";
import type { Meta, Raw } from "./types";

/** Blank lines split paragraphs. "- " and "1. " lines become lists. */
export function txtToRaw(text: string): Raw {
  const out: string[] = [];
  for (const block of text.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = block.split("\n").filter((l) => l.trim());
    if (!lines.length) continue;
    // A short first line on its own, with no full stop, is the title.
    if (!out.length && lines.length === 1 && lines[0].trim().length <= 80 && !/[.:;!?]$/.test(lines[0].trim()) && !/^\s*([-*•·]|\d{1,3}[.)])\s+/.test(lines[0])) { out.push(`<h1>${esc(lines[0].trim())}</h1>`); continue; }
    let para: string[] = [], list: string[] | null = null, kind = "";
    const endPara = () => { if (para.length) out.push(`<p>${para.map(esc).join(" ")}</p>`); para = []; };
    const endList = () => { if (list) out.push(`<${kind}>${list.map((t) => `<li>${esc(t)}</li>`).join("")}</${kind}>`); list = null; };
    for (const l of lines) {
      const ul = l.match(/^\s*[-*•·]\s+(.*)$/), ol = l.match(/^\s*\d{1,3}[.)]\s+(.*)$/), k = ul ? "ul" : ol ? "ol" : "";
      if (!k) { endList(); para.push(l.trim()); continue; }
      endPara();
      if (list && kind !== k) endList();
      list ??= [];
      kind = k;
      list.push((ul ?? ol)![1]);
    }
    endPara(); endList();
  }
  return { html: out.join(""), extra: {} };
}

export const looksLikeMarkdown = (t: string) =>
  /^(#{1,7}\s|\s*[-*+]\s+\[[ xX]\]\s|\s*\|.*\|\s*$|\s*([-*+]|\d+[.)])\s+\S|```)/m.test(t) || /\*\*[^*\n]+\*\*|\[[^\]\n]+\]\((https?:|mailto:)/.test(t);

const IMG = "\u0001IMG\u0001";
const styled = (s: string) => s
  .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "<strong>$2</strong>")
  .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\*)/g, "$1<em>$2</em>")
  .replace(/(^|[^_\w])_(?=\S)([^_]*?\S)_(?![_\w])/g, "$1<em>$2</em>")
  .replace(/~~([^~]+)~~/g, "$1");
/** Files from the old library link to each other as "../growth/seo-intake.md". Here that SOP is at /sop/seo-intake. */
const hrefOf = (u: string) => { const m = u.match(/^(?![a-z][a-z+.-]*:|\/|#)(?:.*\/)?([a-z0-9-]+)\.md(#[\w-]+)?$/i); return esc(m ? `/sop/${m[1].toLowerCase()}${m[2] ?? ""}` : u); };
function inline(s: string) {
  const keep: string[] = [], hold = (h: string) => `\u0000${keep.push(h) - 1}\u0000`;
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, () => hold(IMG))
    .replace(/`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`))
    .replace(/\[([^\]]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (_, t, u) => hold(`<a href="${hrefOf(u)}">${styled(esc(t))}</a>`))
    .replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, (_, u) => hold(`<a href="${esc(u)}">${esc(u)}</a>`))
    .replace(/<br\s*\/?>/gi, () => hold("<br>"));
  return styled(esc(s)).replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
}
/** A block, with its images after it. */
function blockOf(tag: string, inner: string) {
  const n = inner.split(IMG).length - 1, text = inner.split(IMG).join("").trim();
  return (text ? `<${tag}>${text}</${tag}>` : "") + "<img>".repeat(n);
}
function frontMatter(text: string): { body: string; meta: Meta } {
  const m = text.match(/^---\s*\n([\s\S]*?)\n---\s*(\n|$)/), meta: Meta = {};
  if (!m) return { body: text, meta };
  let last = "";
  for (const line of m[1].split("\n")) {
    const item = line.match(/^\s+-\s+(.*)$/), kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/), plain = (v: string) => v.trim().replace(/^["']|["']$/g, "");
    if (item && last) { meta[last] = [...(Array.isArray(meta[last]) ? meta[last] : []), plain(item[1])]; continue; }
    if (!kv) continue;
    last = kv[1].toLowerCase();
    const v = kv[2].trim();
    meta[last] = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(",").map(plain).filter(Boolean) : plain(v);
  }
  return { body: text.slice(m[0].length), meta };
}

const LIST = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
const isRule = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes("-");
const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

/** CommonMark basics, with GitHub's tables and task lists. */
export function mdToRaw(src: string): Raw {
  const { body, meta } = frontMatter(src.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "")), lines = body.split("\n"), out: string[] = [], extra = { code: 0, quotes: 0, hr: 0 };
  let i = 0, para: string[] = [];
  const endPara = () => {
    if (para.length) out.push(blockOf("p", para.map((l, k) => inline(l.replace(/(\s{2,}|\\)$/, "")) + (k < para.length - 1 && /(\s{2,}|\\)$/.test(l) ? "<br>" : "")).join(" ")));
    para = [];
  };
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { endPara(); i++; continue; }
    const fence = l.match(/^\s*(```|~~~)/);
    if (fence) {
      endPara(); extra.code++; i++;
      const buf: string[] = [];
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) buf.push(lines[i++]);
      i++;
      if (buf.join("").trim()) out.push(`<p>${buf.map(esc).join("<br>")}</p>`);
      continue;
    }
    const h = l.match(/^\s{0,3}(#{1,})\s+(.*?)(?:\s+#+)?\s*$/) ?? l.match(/^\s{0,3}(#{1,})\s*$/);
    if (h) { endPara(); out.push(blockOf(`h${Math.min(h[1].length, 9)}`, inline(h[2] ?? ""))); i++; continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l) && !para.length) { extra.hr++; i++; continue; }
    if (para.length === 1 && /^\s*(=+|-+)\s*$/.test(l)) { out.push(blockOf(l.includes("=") ? "h1" : "h2", inline(para[0]))); para = []; i++; continue; }
    if (/^\s*>/.test(l)) {
      endPara(); extra.quotes++;
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(blockOf("p", inline(buf.join(" "))));
      continue;
    }
    if (l.includes("|") && i + 1 < lines.length && isRule(lines[i + 1])) {
      endPara();
      const head = cells(l), rows: string[][] = [], cell = (tag: string, c = "") => `<${tag}>${inline(c).split(IMG).join("<img>")}</${tag}>`;
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => cell("th", c)).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => cell("td", r[k])).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    if (LIST.test(l)) {
      endPara();
      const items: Item[] = [];
      while (i < lines.length) {
        const m = lines[i].match(LIST);
        if (m) { items.push({ indent: m[1].replace(/\t/g, "    ").length, ordered: /\d/.test(m[2]), start: parseInt(m[2], 10), text: m[3] }); i++; }
        else if (lines[i].trim() && /^\s{2,}/.test(lines[i])) items[items.length - 1].text += " " + lines[i++].trim();
        else if (!lines[i].trim() && i + 1 < lines.length && LIST.test(lines[i + 1])) i++;
        else break;
      }
      out.push(listHtml(items));
      continue;
    }
    para.push(l.trimStart());
    i++;
  }
  endPara();
  return { html: out.join(""), extra, meta };
}

type Item = { indent: number; ordered: boolean; start: number; text: string };
type Level = { kind: "ul" | "ol" | "check"; start: number; indent: number; items: { html: string; subs: Level[] }[] };
/** Nested by indent, 3 levels at most. Deeper items join level 3. */
function listHtml(items: Item[]) {
  const roots: Level[] = [], stack: Level[] = [];
  let images = 0;
  for (const it of items) {
    const task = it.ordered ? null : it.text.match(/^\[([ xX])\]\s+(.*)$/), kind = it.ordered ? "ol" : task ? "check" : "ul";
    while (stack.length > 1 && it.indent < stack[stack.length - 1].indent) stack.pop();
    const cur = stack[stack.length - 1], nest = !!cur && it.indent > cur.indent && stack.length < 3;
    let top = cur;
    if (!cur || nest || cur.kind !== kind) {
      top = { kind, start: it.start, indent: nest || !cur ? it.indent : cur.indent, items: [] };
      if (nest) cur.items[cur.items.length - 1].subs.push(top);
      else { stack.pop(); const up = stack[stack.length - 1]; (up ? up.items[up.items.length - 1].subs : roots).push(top); }
      stack.push(top);
    }
    const html = inline(task ? task[2] : it.text);
    images += html.split(IMG).length - 1;
    top.items.push({ html: html.split(IMG).join(""), subs: [] });
  }
  const draw = (l: Level): string => {
    const tag = l.kind === "ol" ? "ol" : "ul", li = l.items.map((x) => `<li${l.kind === "check" ? ' class="task-list-item"><input type="checkbox" disabled> ' : ">"}${x.html}${x.subs.map(draw).join("")}</li>`).join("");
    return `<${tag}${l.kind === "check" ? ' class="contains-task-list"' : l.kind === "ol" && l.start > 1 ? ` start="${l.start}"` : ""}>${li}</${tag}>`;
  };
  return roots.map(draw).join("") + "<img>".repeat(images);
}
