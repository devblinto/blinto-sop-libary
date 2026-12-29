"use client";
import { useState, type ReactNode } from "react";

/** A plain link, so it works before the page's scripts load. */
export function GoogleButton({ next, children }: { next: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  return <a className="btn authbtn" href={`/api/auth/google${next === "/" ? "" : `?next=${encodeURIComponent(next)}`}`} aria-disabled={busy || undefined} onClick={() => { setBusy(true); setTimeout(() => setBusy(false), 8000); }}>{children}<span>{busy ? "Opening Google…" : "Continue with Google"}</span></a>;
}
