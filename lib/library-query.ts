/** The top bar search and the Library page share one search: typing in the bar filters the page. */
let q = "";
const subs = new Set<() => void>();
export const libraryQuery = {
  get: () => q,
  set: (v: string) => { if (v !== q) { q = v; subs.forEach((f) => f()); } },
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};
