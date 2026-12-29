import type { Metadata } from "next";
import { Inbox } from "@/components/inbox";
import { View } from "@/components/ui";
import { viewer } from "@/server/auth";
import { notesFor } from "@/server/queries";

export const metadata: Metadata = { title: "Inbox" };
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { db, me } = await viewer(), { tab } = await searchParams;
  return <View name="inbox"><Inbox notes={await notesFor(db, me.id)} tab={tab === "action" || tab === "info" ? tab : ""} /></View>;
}
