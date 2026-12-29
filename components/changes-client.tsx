"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { query } from "@/lib/docs";
import { plural } from "@/lib/text";
import { Prose, goTo, markWideTables } from "./prose";
import { Select, type Option } from "./select";
import { Btn, Msg } from "./ui";

export function ComparePicker({ slug, from, to, options }: { slug: string; from: string; to: string; options: Option[] }) {
  const router = useRouter(), [a, setA] = useState(from), [b, setB] = useState(to);
  return (
    <form className="cmpform" aria-label="Choose versions to compare" onSubmit={(e) => { e.preventDefault(); router.push(`/sop/${slug}/changes` + query({ from: a, to: b })); }}>
      <div className="field"><label htmlFor="cmpfrom">Older version</label><Select id="cmpfrom" label="Older version" value={a} onChange={setA} options={options} /></div>
      <div className="field"><label htmlFor="cmpto">Newer version</label><Select id="cmpto" label="Newer version" value={b} onChange={setB} options={options} /></div>
      <Btn type="submit">Compare</Btn>
    </form>
  );
}

export function ChangesNav({ html, total }: { html: string; total: number }) {
  const [at, setAt] = useState(-1), [only, setOnly] = useState(false), box = useRef<HTMLDivElement>(null);
  const show = (i: number) => { const n = (i + total) % total; setAt(n); goTo(`chg-${n + 1}`); };
  useEffect(() => { box.current?.closest(".view")?.classList.toggle("onlychg", only); }, [only]);
  useEffect(() => {
    // The summary's section links stop at the first change in that section.
    const on = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-change]"), n = Number(a?.dataset.change?.slice(4));
      if (!a || !goTo(a.dataset.change!)) return;
      e.preventDefault(); setAt(n - 1); history.replaceState(history.state, "", `#${a.dataset.change}`);
    };
    document.addEventListener("click", on);
    return () => document.removeEventListener("click", on);
  }, []);
  useEffect(() => { const m = location.hash.match(/^#chg-(\d+)$/); if (m) { setAt(Number(m[1]) - 1); document.getElementById(m[0].slice(1))?.scrollIntoView(); } return box.current ? markWideTables(box.current) : undefined; }, [html]);
  return (
    <div className="chgmain" ref={box}>
      {total ? <div className="chgnav" role="group" aria-label="Move between changes"><Btn variant="sm" icon="chevleft" onClick={() => show(at < 0 ? total - 1 : at - 1)}>Previous</Btn><span className="chgpos" aria-live="polite">{at < 0 ? plural(total, "change") : `Change ${at + 1} of ${total}`}</span><Btn variant="sm" icon="chevright" onClick={() => show(at + 1)}>Next</Btn><label className="check chgonly"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only show changes</label></div>
        : <Msg className="chgsame">The text of these two versions is the same.</Msg>}
      <Prose className="chgprose" html={html} />
    </div>
  );
}
