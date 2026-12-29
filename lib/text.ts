export const slugify = (s: unknown) =>
  String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80).replace(/-$/, "");
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Cuts on a word boundary and ends with an ellipsis. */
export function clampWords(text: string, n = 170) {
  const s = squash(text);
  if (s.length <= n) return s;
  const cut = s.slice(0, n), space = cut.lastIndexOf(" ");
  return cut.slice(0, space > 0 ? space : n).replace(/[,.;:]$/, "") + "…";
}
export const listAnd = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
export const listOr = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} or ${a[a.length - 1]}`);

export const initials = (name: string) => {
  const w = squash(name).replace(/^Md /, "").split(" ");
  return ([...(w[0] || "?")][0] + (w.length > 1 ? [...w[w.length - 1]][0] : "")).toUpperCase();
};
export const cleanEmail = (s: unknown) => String(s ?? "").trim().toLowerCase();
export const validEmail = (s: string) => s.length <= 120 && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;.]{2,}$/.test(s);
export const nameFromEmail = (s: string) =>
  s.split("@")[0].replace(/\+.*$/, "").split(/[^a-z]+/i).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || s;
export const normTitle = (s: unknown) => String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
export const titleOf = (r: { title: string }) => r.title.trim() || "Untitled SOP";

/** Next version number: an update adds 0.1. */
export const bump = (v: string) => {
  const [a, b] = v.split(".").map(Number);
  return `${a}.${(b || 0) + 1}`;
};
export const byVersion = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Short, stable fingerprint, to tell whether anything changed. Not for security. */
export function fingerprint(s: string) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + s.length.toString(36);
}
export const debounce = <A extends unknown[]>(f: (...a: A) => void, ms = 150) => {
  let t: ReturnType<typeof setTimeout> | undefined;
  const run = (...a: A) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); };
  return Object.assign(run, { cancel: () => clearTimeout(t) });
};
