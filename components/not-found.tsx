"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon, LinkBtn } from "./ui";

export function SearchBox({ start = "" }: { start?: string }) {
  const router = useRouter(), [q, setQ] = useState(start);
  return (
    <form className="search nfsearch" role="search" onSubmit={(e) => { e.preventDefault(); router.push(`/library?q=${encodeURIComponent(q.trim())}`); }}>
      <Icon name="search" /><label className="sr" htmlFor="nfq">Search policies and SOPs</label><input id="nfq" type="search" placeholder="Search policies & SOPs" value={q} onChange={(e) => setQ(e.target.value)} />
    </form>
  );
}
export function NotFound() {
  return (
    <div className="nf"><h1>We can't find that page</h1><p>It may have moved, or the link may be wrong.</p><SearchBox />
      <div className="nfact"><LinkBtn variant="pri" href="/">Go to Home</LinkBtn></div><p className="nflinks"><Link className="link" href="/library">Browse the library</Link></p></div>
  );
}
