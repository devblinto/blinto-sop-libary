import type { Metadata } from "next";
import { SopView, sopTitle } from "@/components/sop-view";

type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: await sopTitle((await params).slug) }; }
export default async function SopPage({ params }: Props) { return <SopView slug={(await params).slug} />; }
