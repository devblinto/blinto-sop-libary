"use client";
import { useEffect } from "react";
import { Btn, Icon } from "@/components/ui";

export default function PageError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <section className="syserr" aria-labelledby="syserr-h"><span className="syserr-tile"><Icon name="error" size={28} /></span><h1 id="syserr-h">This page couldn’t be displayed</h1>
      <p>Reload the app to continue. Your work is saved.</p><Btn variant="pri" icon="refresh" onClick={() => location.reload()}>Reload app</Btn></section>
  );
}
