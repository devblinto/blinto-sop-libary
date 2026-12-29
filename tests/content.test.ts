import { describe, expect, it } from "vitest";
import { excerptOf, storedHtml } from "@/server/content";
import { cleanHTML, countWords, headingsOf, sameContent } from "@/lib/html/clean";
import { diffHTML, diffSummary } from "@/lib/html/diff";
import { addMonths, dayOf, fmt, rel, workDays } from "@/lib/dates";
import { bump, clampWords, slugify } from "@/lib/text";

describe("stored text", () => {
  it.each([
    ["scripts", "<p>Hi<script>alert(1)</script></p>"],
    ["event handlers", '<p onclick="alert(1)" onmouseover=alert(1)>Hi</p>'],
    ["javascript links", '<p><a href="javascript:alert(1)">Hi</a><a href=" JaVaScRiPt:alert(1)">x</a><a href="data:text/html,x">y</a></p>'],
    ["other sites without a scheme", '<p><a href="//evil.test">Hi</a><a href="/\\evil.test">z</a></p>'],
    ["svg and math tricks", '<svg><style><img src=x onerror=alert(1)></style></svg><math><mtext><script>alert(1)</script></mtext></math><p>Hi</p>'],
    ["frames and forms", '<iframe src="javascript:alert(1)"></iframe><form action="//evil.test"><input name=a><button>x</button></form><p>Hi</p>'],
    ["styles", '<p style="position:fixed;inset:0">Hi</p><style>*{display:none}</style>'],
    ["noscript tricks", '<noscript><p title="</noscript><img src=x onerror=alert(1)>">Hi</p></noscript><p>Hi</p>'],
  ])("has no %s", (_, html) => {
    const out = storedHtml(html);
    expect(out).toContain("Hi");
    expect(out).not.toMatch(/script|onerror|onclick|onmouseover|<svg|<style|style=|<iframe|<form|evil|data:|position|<img/i);
  });
  it("keeps what an SOP can contain", () => {
    const html = '<h2 id="purpose">Purpose</h2><p>Some <strong>bold</strong> and <em>italic</em> <a href="/sop/leave">text</a>.<br>Next</p><ol start="3"><li>One<ul><li>Two</li></ul></li></ol><ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" disabled> Tick</li></ul><table><thead><tr><th colspan="2">H</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>';
    const out = storedHtml(html);
    for (const s of ['<h2 id="purpose">', "<strong>bold</strong>", "<em>italic</em>", '<a href="/sop/leave">', "<br", '<ol start="3">', 'class="contains-task-list"', 'class="task-list-item"', 'type="checkbox"', 'colspan="2"', "<thead>"]) expect(out).toContain(s);
    expect(storedHtml(out)).toBe(out);
    expect(sameContent(html, out)).toBe(true);
  });
  it("moves Heading 1 down, keeps headings' ids apart, and turns Word formatting into bold", () => {
    const { html, report } = cleanHTML('<h1>A</h1><h2>A</h2><h9>Deep</h9><p><span style="font-weight:700">B</span><u>u</u></p><img src=x>', { markers: true });
    expect(headingsOf(html).map((h) => [h.level, h.id])).toEqual([[2, "a"], [2, "a-2"], [6, "deep"]]);
    expect(html).toContain("<strong>B</strong>");
    expect(html).toContain('<p class="removed-mark">Image removed</p>');
    expect(report).toMatchObject({ headingsMoved: 1, images: 1, removed: ["U"] });
  });
  it("makes a summary from the first real paragraph", () => {
    expect(excerptOf("<h2>Purpose</h2><p>Short.</p><p>This paragraph is long enough to say what it is about.</p>")).toBe("This paragraph is long enough to say what it is about.");
    expect(countWords("<h2>Purpose</h2><p>One two</p><ul><li>three</li><li>four</li></ul>")).toBe(5);
  });
});

it("shows what changed", () => {
  const d = diffHTML("<h2>Steps</h2><p>Lunch is at one o'clock every day.</p><ul><li>Same</li><li>Gone</li></ul>", "<h2>Steps</h2><p>Lunch is at two o'clock every day.</p><ul><li>Same</li></ul><h2>New</h2><p>Added &lt;b&gt;</p>");
  expect(d).toMatchObject({ added: 2, removed: 1, changed: 1, sections: ["steps", "new"] });
  expect(d.html).toContain("<del>one</del> <ins>two</ins>");
  expect(d.html).toContain("&lt;b&gt;");
  expect(diffSummary(d)).toBe("2 sections changed: 2 added, 1 removed, 1 edited");
  expect(diffSummary(diffHTML("<p>a</p>", "<p>a</p>"))).toBe("No changes to the text");
});

it("handles dates in Dhaka", () => {
  expect(dayOf("2026-12-28T19:30:00Z")).toBe("2026-12-29");
  expect(fmt("2026-09-05")).toBe("5 Sep 2026");
  expect(rel("2026-12-28", "2026-12-29", true)).toBe("yesterday");
  expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
  expect(workDays("2026-12-11", "2026-12-17")).toBe(3); // Friday to Thursday, with Victory Day
});
it("handles text", () => {
  expect(slugify("Leave & Time-Off  Policy!")).toBe("leave-and-time-off-policy");
  expect([bump("1.0"), bump("1.9"), bump("2")]).toEqual(["1.1", "1.10", "2.1"]);
  expect(clampWords("one two three", 8)).toBe("one two…");
});
