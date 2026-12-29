import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Home } from "@/components/home";
import { View } from "@/components/ui";
import { dhakaHour } from "@/lib/dates";
import { query } from "@/lib/docs";
import { isEditable, isPending } from "@/lib/labels";
import { viewer } from "@/server/auth";
import { docsNow } from "@/server/page-data";
import { myRevs, queueFor } from "@/server/queries";

export const metadata: Metadata = { title: "Home" };

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  // Links from the old site: /?department=development&q=leave
  if (q.department || q.q) redirect("/library" + query({ department: q.department, q: q.q }));
  const { db, org, me } = await viewer();
  const [docs, mine, queue, jar] = await Promise.all([docsNow(), myRevs(db, me.id), queueFor(db, org, me.id), cookies()]);
  const hour = dhakaHour();
  return (
    <View name="home">
      <Home docs={docs} list={jar.get("sop-view")?.value === "list"} hello={hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}
        counts={{ waiting: queue.length, submitted: mine.filter((r) => isPending(r.state)).length, drafts: mine.filter((r) => isEditable(r.state)).length }} />
    </View>
  );
}
