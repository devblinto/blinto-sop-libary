import "@/server/dom";
import { expect, it } from "vitest";
import { cleanHTML } from "@/lib/html/clean";
import { looksLikeMarkdown, mdToRaw, txtToRaw } from "@/lib/import/text";

const md = (s: string) => cleanHTML(mdToRaw(s).html).html;

it("reads the old library's files", () => {
  const r = mdToRaw("---\ntitle: Leave Policy\ntype: policy\ndepartment: People & Culture\ntags:\n  - leave\n  - time-off\nrelated: [a, b]\n---\n\n## Purpose\n\nSee [Handover](../people-and-culture/leave-request-and-handover.md#steps) and [HRMS](https://hrms.test).");
  expect(r.meta).toMatchObject({ title: "Leave Policy", type: "policy", department: "People & Culture", tags: ["leave", "time-off"], related: ["a", "b"] });
  expect(r.html).toContain('<a href="/sop/leave-request-and-handover#steps">Handover</a>');
  expect(r.html).toContain('<a href="https://hrms.test">HRMS</a>');
});
it("reads lists, checklists and tables", () => {
  expect(md("1. One\n2. Two\n   - Sub\n3. Three")).toBe("<ol><li>One</li><li>Two<ul><li>Sub</li></ul></li><li>Three</li></ol>");
  expect(md("- a\n- b\n\n1. c")).toBe("<ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>");
  expect(md("- [ ] Do it\n- [x] Done")).toMatch(/^<ul class="contains-task-list"><li class="task-list-item"><input [^>]+> Do it<\/li><li/);
  expect(md("| A | B |\n|---|---|\n| 1 | **2** |")).toBe("<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><strong>2</strong></td></tr></tbody></table>");
  expect(md("- a\n  - b\n    - c\n      - d")).toBe("<ul><li>a<ul><li>b<ul><li>c</li><li>d</li></ul></li></ul></li></ul>");
});
it("never turns text into markup", () => {
  expect(md("Use <script>alert(1)</script> & `<b>`")).toBe("<p>Use &lt;script&gt;alert(1)&lt;/script&gt; &amp; <code>&lt;b&gt;</code></p>");
  expect(md('[x](javascript:alert(1)) [y](https://a.test/"onclick="x)')).not.toMatch(/javascript:|onclick="/);
});
it("reads plain text", () => {
  expect(txtToRaw("Office Hours\n\nWe start\nat nine.\n\n- One\n- Two").html).toBe("<h1>Office Hours</h1><p>We start at nine.</p><ul><li>One</li><li>Two</li></ul>");
  expect([looksLikeMarkdown("## Hi"), looksLikeMarkdown("Just a line.")]).toEqual([true, false]);
});
