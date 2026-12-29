import { RECENT_DAYS } from "./labels";
import { addDays, dayOf, fmt } from "./dates";
import type { DocMeta } from "./types";

export const isRecentUpdate = (d: DocMeta, today: string) => d.updated && dayOf(d.publishedAt) >= addDays(today, -RECENT_DAYS);
/** "Updated" for documents with an older version, where the list asks for it. */
export const docDate = (d: DocMeta, updated = false) => `${updated && d.updated ? "Updated" : "Published"} ${fmt(d.publishedAt)}`;
export const query = (q: Record<string, string | number | boolean | null | undefined>) => {
  const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== "" && v != null && v !== false).map(([k, v]) => [k, String(v)])).toString();
  return s ? "?" + s : "";
};
export const tagWords = (t: string) => t.replace(/-/g, " ");
