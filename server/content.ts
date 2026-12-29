import "./dom";
import sanitizeHtml from "sanitize-html";
import { SAFE_HREF, cleanHTML } from "@/lib/html/clean";
import { parseBody } from "@/lib/html/dom";
import { clampWords, squash } from "@/lib/text";

const RULES: sanitizeHtml.IOptions = {
  allowedTags: ["h2", "h3", "h4", "h5", "h6", "p", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "strong", "em", "a", "br", "code", "input"],
  allowedAttributes: {
    a: ["href"], ol: ["start"], th: ["colspan"], td: ["colspan"], input: ["type", "disabled"],
    h2: ["id"], h3: ["id"], h4: ["id"], h5: ["id"], h6: ["id"],
  },
  allowedClasses: { ul: ["contains-task-list"], li: ["task-list-item"], p: ["removed-mark"] },
  allowedSchemes: ["http", "https", "mailto"],
  allowProtocolRelative: false,
  selfClosing: ["br", "input"],
  exclusiveFilter: (f) => (f.tag === "input" && f.attribs.type !== "checkbox") || (f.tag === "a" && !SAFE_HREF.test(f.attribs.href ?? "")),
};

/** What gets stored: the allow-list, then an independent sanitizer. Nothing a browser sends is trusted. */
export const storedHtml = (html: string, o: { markers?: boolean } = {}) => sanitizeHtml(cleanHTML(html, o).html, RULES);

/** One or two lines for lists: the first real paragraph. */
export function excerptOf(html: string) {
  const b = parseBody(html);
  b.querySelectorAll(".removed-mark").forEach((m) => m.remove());
  const p = [...b.querySelectorAll("p")].find((x) => squash(x.textContent ?? "").length > 30);
  return clampWords(p ? (p.textContent ?? "") : [...b.children].map((c) => c.textContent).join(" "), 170);
}
