"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { saveStyles } from "@/app/actions";
import { COLORS, DEVICES, HEX, LEVEL_NAMES, checkStyles, contrast, lineRange, normStyles, passes, sizeRange } from "@/lib/styles";
import { plural } from "@/lib/text";
import type { Device, ReadingStyles, StyleLevel } from "@/lib/types";
import { useAction, useApp } from "../app-context";
import { Confirm } from "../dialog";
import { Btn, Chip, Icon } from "../ui";
import { SettingsCard } from "./card";

const name = (d: Device) => DEVICES.find((x) => x[0] === d)![1];
/** One set of text sizes and colours for every SOP, per device, with a preview. */
export function StylesTab({ saved, count }: { saved: ReadingStyles; count: number }) {
  const { toast } = useApp(), { run, busy } = useAction(), router = useRouter(), [s, setS] = useState(saved), [dev, setDev] = useState<Device>("desktop"), [errors, setErrors] = useState<Record<string, string>>({}), [ask, setAsk] = useState(false), form = useRef<HTMLFormElement>(null);
  useEffect(() => { setDev(matchMedia("(max-width:767px)").matches ? "mobile" : matchMedia("(max-width:1023px)").matches ? "tablet" : "desktop"); }, []);
  const dirty = JSON.stringify(normStyles(s)) !== JSON.stringify(saved), clear = (...keys: string[]) => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))));

  function size(h: StyleLevel, f: "size" | "line", v: string) {
    const x = { ...s[dev][h], [f]: v === "" ? NaN : Number(v) }, [lo, hi] = sizeRange(h);
    // A new size keeps the line height in range: about 1.3 times the size, or 1.6 for body text.
    if (f === "size" && Number.isInteger(x.size) && x.size >= lo && x.size <= hi) { const [a, b] = lineRange(h, x.size); if (!(x.line >= a && x.line <= b)) x.line = Math.min(b, Math.max(a, Math.round((x.size * (h === "body" ? 1.6 : 1.3)) / 2) * 2)); }
    setS({ ...s, [dev]: { ...s[dev], [h]: x } });
    clear(`${dev}-${h}-size`, `${dev}-${h}-line`);
  }
  const color = (k: keyof ReadingStyles["colors"], v: string) => { setS({ ...s, colors: { ...s.colors, [k]: v.trim().replace(/^([0-9a-f]{6})$/i, "#$1").toLowerCase() } }); clear(`c-${k}`); };
  const goTo = (key: string) => { const d = DEVICES.find(([x]) => key.startsWith(x + "-"))?.[0]; if (d) setDev(d); setTimeout(() => form.current?.querySelector<HTMLElement>(`[name="${key}"]`)?.focus(), 0); };
  function check() {
    const e = checkStyles(s), keys = Object.keys(e);
    setErrors(e);
    if (keys.length) goTo(keys.find((k) => k.startsWith(dev + "-")) ?? keys[0]); else if (dirty) setAsk(true);
  }
  async function save() {
    const r = await run(saveStyles(s));
    setAsk(false);
    if (r) { toast("Reading styles saved. Every SOP uses them now."); router.refresh(); }
  }
  const seg = (cls: string, label: string, long: boolean) => <div className={`seg ${cls}`} role="group" aria-label={label}>{DEVICES.map(([d, n, range]) => { const bad = Object.keys(errors).filter((k) => k.startsWith(d + "-")).length; return <button key={d} type="button" aria-pressed={dev === d} onClick={() => setDev(d)} title={`${n}: screens ${range.toLowerCase()}`}>{n}{long && <><span className="sr">, {range.toLowerCase()}</span>{!!bad && <span className="as-errn" aria-label={`${bad} to fix`}>{bad}</span>}</>}</button>; })}</div>;
  const input = (h: StyleLevel, label: string, f: "size" | "line") => {
    const key = `${dev}-${h}-${f}`, v = s[dev][h][f], [lo, hi] = f === "size" ? sizeRange(h) : lineRange(h, s[dev][h].size);
    return <td><input name={key} className="inp" type="number" inputMode="numeric" min={lo || undefined} max={hi || undefined} step={1} value={Number.isNaN(v) ? "" : v} onChange={(e) => size(h, f, e.target.value)} aria-label={`${name(dev)}, ${label}: ${f === "size" ? "size" : "line height"} in px`} aria-invalid={errors[key] ? true : undefined} aria-describedby={`${key}-e`} /><span className="err" id={`${key}-e`} role="alert">{errors[key]}</span></td>;
  };
  const vars = { ...Object.fromEntries(LEVEL_NAMES.flatMap(([h]) => [[`--doc-${h}`, `${s[dev][h].size || 16}px`], [`--doc-${h}-lh`, `${s[dev][h].line || 24}px`]])), ...Object.fromEntries(COLORS.filter(([k]) => HEX.test(s.colors[k])).map(([k]) => [`--doc-${k}`, s.colors[k]])) } as CSSProperties;
  return (
    <form ref={form} className="as-form" noValidate onSubmit={(e) => { e.preventDefault(); check(); }}>
      <div className="as-status" role="status" aria-live="polite">{!!Object.keys(errors).length && <div className="msg bad" role="alert"><b>Can't save yet. Fix {Object.keys(errors).length === 1 ? "this" : `these ${Object.keys(errors).length}`}:</b><ul className="as-errs">{Object.entries(errors).map(([k, t]) => <li key={k}><a href={`#${k}`} onClick={(e) => { e.preventDefault(); goTo(k); }}>{t}</a></li>)}</ul></div>}</div>
      <div className="grid as-grid"><div className="stack">
        <SettingsCard title="Text sizes" tip="Headings 16 to 40 px and body text 14 to 20 px. Text never gets bigger on a smaller screen."><div className="as-devbar">{seg("as-seg", "Device to edit", true)}</div>
          <div className="tw"><table className="wf-table as-sizes"><caption className="sr">{name(dev)} sizes</caption><thead><tr><th scope="col">Level</th><th scope="col">Size (px)</th><th scope="col">Line height (px)</th></tr></thead><tbody>{LEVEL_NAMES.map(([h, label]) => (
            <tr key={h} className={h === "body" ? "as-bodyrow" : undefined}><th scope="row"><span className="as-lvl">{label}</span><small className="as-other">{DEVICES.filter((o) => o[0] !== dev).map(([o, on]) => <span key={o}>{on} {s[o][h].size || "–"}/{s[o][h].line || "–"}</span>)}</small></th>{input(h, label, "size")}{input(h, label, "line")}</tr>
          ))}</tbody></table></div></SettingsCard>
        <SettingsCard title="Text colours" tip="Every colour needs at least 4.5:1 on white, so it stays readable."><div className="body as-colors">{COLORS.map(([k, label, help]) => {
          const v = s.colors[k], ok = HEX.test(v), key = `c-${k}`;
          return <div key={k} className="field as-color"><label htmlFor={key}>{label}</label><div className="as-cin"><input type="color" className="as-swatch" value={ok ? v : "#000000"} onChange={(e) => color(k, e.target.value)} aria-label={`${label}, colour picker`} /><input id={key} name={key} className="inp as-hex" value={v} maxLength={7} spellCheck={false} autoComplete="off" onChange={(e) => color(k, e.target.value)} aria-invalid={errors[key] ? true : undefined} aria-describedby={`${key}-h ${key}-e`} />
            <Chip tone={!ok ? undefined : passes(v) ? "ok" : "bad"}>{ok ? `${contrast(v)}:1 on white, ${passes(v) ? "passes" : "too light"}` : "Not a hex colour yet"}</Chip></div><span className="help" id={`${key}-h`}>{help}</span><span className="err" id={`${key}-e`} role="alert">{errors[key]}</span></div>;
        })}</div></SettingsCard></div>
        <SettingsCard title="Preview" right={seg("as-pseg", "Preview size", false)} className="as-prevcard"><div className="body"><div className="as-prevstage"><div className="prose as-prose" id="as-prev" data-dev={dev} style={vars} aria-label="Preview of the reading styles" onClick={(e) => { if ((e.target as Element).closest("a")) e.preventDefault(); }}>
          <h1>Leave Request &amp; Handover</h1><p>Use this SOP when you plan time off. It says who to tell, when to tell them, and how to hand over your work. Read the <a href="/library">Leave and Time-Off Policy</a> first.</p>
          <h2>Purpose</h2><p>Make sure work keeps moving while someone is away, and that nobody finds out about a leave on the day it starts.</p>
          <h3>Before you apply</h3><ul><li>Check your balance in the HRMS.</li><li>Agree cover with one person on your team.</li></ul><h4>Paperwork</h4><ol><li>Send the request in the HRMS at least 5 working days ahead.</li><li>Attach the handover note.</li></ol>
          <h5>Who checks what</h5><table><thead><tr><th>Step</th><th>Who</th></tr></thead><tbody><tr><td>Balance</td><td>Line manager</td></tr><tr><td>Handover note</td><td>Cover person</td></tr></tbody></table><h6>Optional forms</h6><p>Most leave needs no extra form.</p>
        </div></div></div></SettingsCard></div>
      {dirty && <div className="savebar" role="region" aria-label="Unsaved changes"><span className="sb-msg"><Icon name="warning" />You have unsaved changes</span><span className="sb-acts"><Btn onClick={() => { setS(saved); setErrors({}); toast("Changes discarded."); }}>Discard</Btn><Btn type="submit" variant="pri">Save changes</Btn></span></div>}
      {ask && <Confirm title="Save reading styles?" ok="Save for all documents" busy={busy} onOk={() => void save()} onClose={() => setAsk(false)}><p className="dlg-intro">This changes how all {plural(count, "document")} look, in the reader and the editor. No document content changes.</p></Confirm>}
    </form>
  );
}
