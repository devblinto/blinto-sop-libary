import type { Metadata } from "next";
import { NewSop } from "@/components/new-sop";
import { View } from "@/components/ui";
import { normType } from "@/lib/labels";
import { viewer } from "@/server/auth";
import { takenTitles } from "@/server/queries";

type Props = { searchParams: Promise<{ type?: string }> };
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> { return { title: normType((await searchParams).type?.toLowerCase()) === "policy" ? "New policy" : "New SOP" }; }
export default async function NewPage({ searchParams }: Props) {
  const { db } = await viewer();
  return <View name="new"><NewSop type={normType((await searchParams).type?.toLowerCase())} titles={await takenTitles(db)} /></View>;
}
