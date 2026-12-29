// Search: title, then tags, headings and text. It forgives a typo, and says when it did.
import { inArray } from "drizzle-orm";
import { parseBody } from "@/lib/html/dom";
import type { Hit, Marked, SearchResult } from "@/lib/search-types";
import type { DocMeta } from "@/lib/types";
import type { Db } from "./db";
import { revisions } from "./db/schema";
import { blockText, sectionsOf, type Section } from "./reader";

type Index = { title: string; tagList: string[]; tags: string; heads: string; body: string; sections: Section[] };
/** A published version's text never changes, so its index is kept while the server runs. */
const cache = new Map<string, Index>();

async function indexes(db: Db, docs: DocMeta[]) {
  const missing = docs.filter((d) => !cache.has(d.revId));
  if (missing.length) {
    const rows = await db.select({ id: revisions.id, html: revisions.html }).from(revisions).where(inArray(revisions.id, missing.map((d) => d.revId)));
    const html = new Map(rows.map((r) => [r.id, r.html]));
    if (cache.size > 2000) cache.clear();
    for (const d of missing) {
      const h = html.get(d.revId) ?? "", sections = sectionsOf(h);
      cache.set(d.revId, { title: d.title.toLowerCase(), tagList: d.tags, tags: d.tags.join(" ").replace(/-/g, " "), heads: sections.map((s) => s.title).join(" \n ").toLowerCase(), body: blockText(parseBody(h)).toLowerCase(), sections });
    }
  }
  return new Map(docs.map((d) => [d.slug, cache.get(d.revId)!]));
}

const STOP = new Set("the and for how what with are can do to of in on a an is my i".split(" "));
const tokens = (q: string) => q.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t)).slice(0, 12);

function distance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** Swaps a word nobody uses for the closest one from titles, tags and headings: "onbording" for "onboarding". */
function correct(words: string[], idx: Index[]) {
  const vocab = new Set(idx.flatMap((x) => `${x.title} ${x.tags} ${x.heads}`.split(/[^a-z0-9]+/)).filter((w) => w.length > 3));
  let changed = false;
  const out = words.map((t) => {
    if (t.length < 5 || vocab.has(t) || [...vocab].some((w) => w.startsWith(t)) || idx.some((x) => x.body.includes(t))) return t;
    let best = "", bd = 9;
    for (const w of vocab) { const d = distance(t, w); if (d < bd) { bd = d; best = w; } }
    if (!best || bd > (t.length >= 8 ? 2 : 1)) return t;
    changed = true;
    return best;
  });
  return { words: out, changed };
}

const mark = (text: string, words: string[]): Marked => (words.length ? text.split(new RegExp(`\\b(${words.join("|")})`, "gi")) : [text]);
function snippet(x: Index, words: string[], fallback: string): Marked {
  for (const s of x.sections) {
    const i = Math.min(...words.map((t) => { const at = s.text.search(new RegExp(`\\b${t}`, "i")); return at < 0 ? Infinity : at; }));
    if (i === Infinity) continue;
    const dot = s.text.lastIndexOf(". ", i - 1);
    const from = Math.min(i, dot >= 0 && i - dot < 150 ? dot + 2 : s.text.lastIndexOf(" ", Math.max(0, i - 80)) + 1);
    let t = s.text.slice(from, from + 200);
    if (from + 200 < s.text.length) t = t.slice(0, t.lastIndexOf(" ")).replace(/[,;:]$/, "") + "…";
    return mark((from > 0 && dot + 2 !== from ? "…" : "") + t, words);
  }
  return mark(fallback, words);
}

export async function search(db: Db, docs: DocMeta[], q: string, o: { exact?: boolean; depts?: { id: string }[] } = {}): Promise<SearchResult> {
  const typed = tokens(q.slice(0, 200));
  if (!typed.length) return { hits: [], corrected: null, suggestion: null, words: false };
  const idx = await indexes(db, docs), fixed = correct(typed, [...idx.values()]), words = o.exact ? typed : fixed.words;
  const found: { d: DocMeta; hit: Hit; score: number }[] = [];
  for (const d of docs) {
    const x = idx.get(d.slug)!;
    let score = 0, where: Hit["where"] | null = null, every = true;
    for (const t of words) {
      const re = new RegExp(`\\b${t}`), inTitle = re.test(x.title), inTags = re.test(x.tags), inHeads = re.test(x.heads), n = (x.body.match(new RegExp(`\\b${t}`, "g")) ?? []).length;
      if (!inTitle && !inTags && !inHeads && !n) { every = false; break; }
      score += (inTitle ? 100 : 0) + (x.tagList.includes(t) ? 60 : inTags ? 15 : 0) + (inHeads ? 20 : 0) + Math.min(n, 15);
      where ??= inTitle ? "title" : inTags ? "tags" : inHeads ? "headings" : "body";
    }
    if (!every || !where) continue;
    // Words that sit together, as typed, come first.
    if (words.length > 1) { const ph = new RegExp("\\b" + words.join("\\W+")); score += ph.test(x.title) ? 200 : ph.test(x.heads) ? 120 : ph.test(x.body) ? 80 : 0; }
    const res = words.map((t) => new RegExp(`\\b${t}`, "i"));
    const secs = where === "headings" || where === "body" ? x.sections.filter((s) => res.some((re) => re.test(s.title) || re.test(s.text))) : [];
    found.push({ d, score, hit: {
      slug: d.slug, type: d.type, deptId: d.deptId, where, title: mark(d.title, words), snippet: where === "title" ? mark(d.excerpt, words) : snippet(x, words, d.excerpt),
      tags: where === "tags" ? d.tags.map((t) => t.replace(/-/g, " ")).filter((t) => res.some((re) => re.test(t))) : [], sections: secs.slice(0, 3).map(({ id, title }) => ({ id, title })), more: Math.max(0, secs.length - 3),
    } });
  }
  const near = (d: DocMeta) => Number(!!o.depts?.some((x) => x.id === d.deptId));
  found.sort((a, b) => b.score - a.score || near(b.d) - near(a.d) || a.d.title.localeCompare(b.d.title));
  const better = fixed.changed ? fixed.words.join(" ") : null;
  return { hits: found.map((f) => f.hit), corrected: o.exact ? null : better, suggestion: o.exact ? better : null, words: true };
}
