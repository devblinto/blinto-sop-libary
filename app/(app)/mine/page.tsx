import type { Metadata } from "next";
import { MySops } from "@/components/my-sops";
import { View } from "@/components/ui";
import { viewer } from "@/server/auth";
import { myRevs } from "@/server/queries";

export const metadata: Metadata = { title: "My SOPs" };
export default async function MinePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { db, me } = await viewer(), q = await searchParams;
  return <View name="mine"><MySops key={JSON.stringify(q)} sops={await myRevs(db, me.id)} params={q} /></View>;
}
