// SOP text is worked on as DOM nodes in both places: the browser's own parser there, linkedom on the server (server/dom.ts).
type Parse = (html: string) => HTMLElement;
let parse: Parse | null = null;
export const setParser = (p: Parse) => { parse = p; };

/** Parses HTML into a detached <body>. Nothing in it runs or loads. */
export function parseBody(html: string): HTMLElement {
  if (parse) return parse(html);
  return new DOMParser().parseFromString(`<!doctype html><html><head></head><body>${html}</body></html>`, "text/html").body;
}
export const all = (sel: string, root: ParentNode) => [...root.querySelectorAll<HTMLElement>(sel)];
export const HEADS = "h2,h3,h4,h5,h6";
