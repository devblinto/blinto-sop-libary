"use client";
import { useState } from "react";
import { initials } from "@/lib/text";

/** Someone's Google photo, or their initials when there isn't one or it doesn't load. The name is always written beside it. */
export function Avatar({ name, tint, picture, className }: { name: string; tint: number; picture?: string | null; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span className={`av p${tint}${className ? ` ${className}` : ""}`} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- small, already the right size, and served by Google */}
      {picture && picture !== broken ? <img src={picture} alt="" width={32} height={32} referrerPolicy="no-referrer" onError={() => setBroken(picture)}
        // It may have failed before this page's scripts were ready to hear about it.
        ref={(img) => { if (img?.complete && !img.naturalWidth) setBroken(picture); }} /> : initials(name)}
    </span>
  );
}
