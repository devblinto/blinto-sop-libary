import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Library } from "@/components/library";
import { View } from "@/components/ui";
import { viewer } from "@/server/auth";
import { docsNow } from "@/server/page-data";
import { search } from "@/server/search";
import { tagWords } from "@/lib/docs";
import { slugify } from "@/lib/text";

export const metadata: Metadata = { title: "Library" };
export default async function LibraryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams, { db, org, me } = await viewer(), [docs, jar] = await Promise.all([docsNow(), cookies()]);
  const q = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
  // Old ?tag= links search for the tag.
  const text = q.q ?? (q.tag ? tagWords(slugify(q.tag)) : ""), exact = q.exact === "1";
  const found = text.trim() ? await search(db, docs, text, { exact, depts: org.deptsOf(me.id) }) : null;
  return <View name="library"><Library key={JSON.stringify(q)} docs={docs} params={{ ...q, q: text }} found={found} list={q.view === "list" || (q.view !== "grid" && jar.get("sop-view")?.value === "list")} /></View>;
}
