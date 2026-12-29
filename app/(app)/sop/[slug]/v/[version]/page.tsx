import type { Metadata } from "next";
import { SopView, sopTitle } from "@/components/sop-view";

type Props = { params: Promise<{ slug: string; version: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { const p = await params; return { title: await sopTitle(p.slug, p.version) }; }
export default async function SopVersionPage({ params }: Props) { return <SopView {...await params} />; }
