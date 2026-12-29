import { countWords, sameContent } from "./html/clean";
import { HEADS, all, parseBody } from "./html/dom";
import { fingerprint, normTitle, squash } from "./text";
import type { RevState, Source } from "./types";

export type Step = "write" | "details";
export type Check = { kind: "error" | "warn"; text: string; step: Step };
export type TitleRow = { id: string; slug: string | null; title: string; state: RevState };
export type Draft = { id: string; slug: string | null; title: string; html: string; deptId: string | null; source: Source; summary: string; tags: string[]; state: RevState };
export type CheckContext = {
  /** Published SOPs and SOPs in review, to catch a second one with the same title. */
  titles: TitleRow[];
  /** The live version an update started from. */
  base: { html: string; title: string } | null;
  /** The text when changes were asked for, and who asked. */
  asked: { print: string; by: string } | null;
};

export const LONG_WORDS = 10000;
/** What the author can change after being asked for changes. */
export const askedPrint = (r: Pick<Draft, "html" | "title" | "summary">) =>
  fingerprint(JSON.stringify([squash(parseBody(r.html).textContent ?? ""), all("h2,h3,h4,h5,h6,p,li,th,td,strong,em,a", parseBody(r.html)).map((e) => e.tagName + (e.getAttribute("href") ?? "")).join(), r.title.trim(), r.summary.trim()]));

export function sameTitle(r: Pick<Draft, "id" | "slug" | "title">, titles: TitleRow[]) {
  const t = normTitle(r.title);
  return t.length < 3 ? null : (titles.find((x) => x.id !== r.id && (!r.slug || x.slug !== r.slug) && normTitle(x.title) === t) ?? null);
}
const SECRET = /(password|passwd|api[_ -]?key|secret)\s*[:=]\s*\S{6,}/i;

/** What to fix before an SOP is sent. Errors block it, warnings don't. Runs while you write, and again on the server. */
export function runChecks(r: Draft, c: CheckContext): Check[] {
  const out: Check[] = [], box = parseBody(r.html), title = r.title.trim();
  const add = (kind: Check["kind"], step: Step, text: string) => out.push({ kind, step, text });

  if (!title) add("error", "details", "Add a title.");
  else if (title.length < 5) add("error", "details", "Use a title of at least 5 characters.");
  const dup = sameTitle(r, c.titles);
  if (dup) add("error", "details", dup.state === "published"
    ? `An SOP called “${dup.title}” already exists. Choose a different title, or propose an update to that SOP instead.`
    : `An SOP called “${dup.title}” is already in review. Choose a different title.`);
  if (!r.deptId) add("error", "details", "Choose the department that owns this SOP.");
  if (r.source === "update") {
    const s = r.summary.trim();
    if (!s) add("error", "details", "Say what changed, in a sentence. Readers see it in “What changed”.");
    else if (s.length < 10) add("error", "details", "Say a little more about what changed: at least 10 characters.");
  }
  if (r.tags.length > 8) add("error", "details", "Use 8 tags or fewer.");

  const text = box.textContent ?? "";
  const marks = all(".removed-mark", box).length;
  if (!text.trim() || all(".removed-mark", box).reduce((n, m) => n + (m.textContent ?? "").length, 0) >= text.trim().length) add("error", "write", "The SOP is empty.");
  if (SECRET.test(text)) add("error", "write", "This looks like it contains a password or key. Remove it before you submit.");
  const emptyLi = all("li", box).filter((li) => !li.textContent?.trim() && !li.querySelector("ul,ol")).length;
  if (emptyLi) add("error", "write", emptyLi === 1 ? "A list item is empty. Fill it in or remove it." : `${emptyLi} list items are empty. Fill them in or remove them.`);
  if (r.source === "update" && c.base && c.base.title === r.title && sameContent(c.base.html, r.html)) add("error", "write", "Nothing has changed yet.");
  if (r.state === "changes" && c.asked && c.asked.print === askedPrint(r)) add("error", "write", `You haven't changed anything since ${c.asked.by} asked for changes.`);

  if (!all("h2", box).some((h) => /purpose/i.test(h.textContent ?? ""))) add("warn", "write", "There is no “Purpose” section. Most SOPs start with one.");
  let last = 1;
  for (const h of all(HEADS, box)) {
    const l = Number(h.tagName[1]);
    if (l > last + 1) add("warn", "write", `“${(h.textContent ?? "").trim()}” skips a heading level (Heading ${last} to Heading ${l}).`);
    last = l;
  }
  for (const t of all("table", box)) if (!t.textContent?.trim()) add("warn", "write", "A table is empty.");
  if (marks) add("warn", "write", `${marks === 1 ? "1 image was" : `${marks} images or videos were`} removed here. Add a description or delete the ${marks === 1 ? "marker" : "markers"}. Markers are never shown to readers.`);
  if (all("a", box).some((a) => /^(click here|here|this|link|this link|read more)$/i.test((a.textContent ?? "").trim()))) add("warn", "write", "Use link text that says where it goes, not “click here”.");
  if (all("table", box).some((t) => Math.max(0, ...all("tr", t).map((tr) => tr.children.length)) > 6)) add("warn", "write", "A table has more than 6 columns. It will scroll sideways on phones.");
  if (countWords(r.html) > LONG_WORDS) add("warn", "write", "Long SOPs are hard to follow. Consider splitting this one.");
  return out.sort((a, b) => Number(a.kind === "warn") - Number(b.kind === "warn"));
}
