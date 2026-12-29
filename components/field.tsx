"use client";
import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Select, type Option } from "./select";
import { cx } from "./ui";

type Base = { label: string; opt?: boolean; help?: ReactNode; error?: string; full?: boolean };
function useField({ help, error }: Base) {
  const id = useId();
  return { id, describedBy: cx(help ? id + "h" : null, id + "e"), invalid: error ? true : undefined };
}
const Shell = ({ id, label, opt, help, error, full, children }: Base & { id: string; children: ReactNode }) => (
  <div className={cx("field", full && "full")}>
    <label htmlFor={id}>{label}{opt && <em> (optional)</em>}</label>
    {children}
    {help && <span className="help" id={id + "h"}>{help}</span>}
    <span className="err" id={id + "e"} role="alert">{error}</span>
  </div>
);
type Text = Base & { value: string; onValue: (v: string) => void };

export function TextField({ label, opt, help, error, full, value, onValue, ...p }: Text & InputHTMLAttributes<HTMLInputElement>) {
  const base = { label, opt, help, error, full }, f = useField(base);
  return <Shell {...base} id={f.id}><input id={f.id} className="inp" value={value} onChange={(e) => onValue(e.target.value)} aria-describedby={f.describedBy} aria-invalid={f.invalid} {...p} /></Shell>;
}
export function AreaField({ label, opt, help, error, full, value, onValue, ...p }: Text & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const base = { label, opt, help, error, full }, f = useField(base);
  return <Shell {...base} id={f.id}><textarea id={f.id} className="inp" value={value} onChange={(e) => onValue(e.target.value)} aria-describedby={f.describedBy} aria-invalid={f.invalid} {...p} /></Shell>;
}
export function SelectField({ label, opt, help, error, full, value, onValue, options, placeholder, filter }: Text & { options: Option[]; placeholder?: string; filter?: boolean }) {
  const base = { label, opt, help, error, full }, f = useField(base);
  return <Shell {...base} id={f.id}><Select id={f.id} label={label} value={value} onChange={onValue} options={options} placeholder={placeholder} filter={filter} describedBy={f.describedBy} invalid={f.invalid} /></Shell>;
}
