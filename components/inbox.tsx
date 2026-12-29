"use client";
import Link from "next/link";
import { useOptimistic, useRef, useState, startTransition } from "react";
import { clearNotes, setNotesRead } from "@/app/actions";
import { dayOf, daysBetween, rel } from "@/lib/dates";
import { query } from "@/lib/docs";
import type { IconName } from "@/lib/icons";
import type { Note } from "@/lib/types";
import { useAction, useApp } from "./app-context";
import { Btn, Empty, Icon, Sr, cx } from "./ui";

type Tab = "" | "action" | "info";
const TABS: [Tab, string][] = [["", "All"], ["action", "Action"], ["info", "Information"]];
const DAYS: [number, string][] = [[0, "Today"], [1, "Yesterday"], [7, "Previous 7 days"], [Infinity, "Older"]];
const EMPTY: Record<Tab, [string, string]> = {
  "": ["You’re all caught up", "When someone approves your SOP or sends you one to review, it shows here."],
  action: ["Nothing needs you", "SOPs to review and changes asked of you show here."],
  info: ["No updates", "News about your SOPs, such as approvals and publishing, shows here."],
};
type Change = { ids: string[]; read?: boolean; cleared?: boolean };

export function Inbox({ notes: saved, tab: startTab }: { notes: Note[]; tab: Tab }) {
  const { org, toast } = useApp(), { run } = useAction(), [tab, setTab] = useState<Tab>(startTab), [say, setSay] = useState("");
  const [notes, apply] = useOptimistic(saved, (list, c: Change) => list.filter((n) => !(c.cleared && c.ids.includes(n.id))).map((n) => (c.read !== undefined && c.ids.includes(n.id) ? { ...n, read: c.read } : n)));
  const panel = useRef<HTMLElement>(null), clearBtn = useRef<HTMLButtonElement>(null);
  const inTab = notes.filter((n) => !tab || n.kind === tab), unread = notes.filter((n) => !n.read), dayAt = (n: Note) => DAYS.findIndex(([max]) => Math.max(0, daysBetween(dayOf(n.at), org.today)) <= max);

  const mark = (ids: string[], read: boolean, text: string) => startTransition(async () => { apply({ ids, read }); await run(setNotesRead(ids, read)); setSay(text); });
  const drop = (list: Note[], focus: () => void) => startTransition(async () => {
    const ids = list.map((n) => n.id);
    apply({ ids, cleared: true });
    if (!(await run(clearNotes(ids, true)))) return;
    toast(ids.length === 1 ? "Notification cleared." : `${ids.length} notifications cleared.`, { label: "Undo", run: () => { void run(clearNotes(ids, false)).then(() => setSay("Notifications restored.")); } });
    setTimeout(focus, 0);
  });
  function dropOne(n: Note) {
    const rows = [...(panel.current?.querySelectorAll<HTMLElement>(".ibx-row") ?? [])].map((r) => r.dataset.id), i = rows.indexOf(n.id), next = rows[i + 1] ?? rows[i - 1];
    drop([n], () => (panel.current?.querySelector<HTMLElement>(`[data-id="${next}"] .ibx-tog`) ?? clearBtn.current)?.focus());
  }

  const row = (n: Note) => (
    <li key={n.id} className={cx("nrow ibx-row", n.read && "read")} data-id={n.id}><span className="nring" aria-hidden="true" /><span className={`tile ${n.kind}`} aria-hidden="true"><Icon name={n.icon as IconName} /></span>
      <div className="nmain"><div className="nline">
        <Link href={n.link} onClick={() => { if (!n.read) mark([n.id], true, ""); }} id={`t-${n.id}`}>{!n.read && <Sr>Unread: </Sr>}<b>{n.title}</b></Link>
        {dayAt(n) > 1 && <small><time dateTime={n.at}>{rel(n.at, org.today)}</time></small>}
        <span className="ibx-btns">
          <button type="button" className="iconbtn sm ibx-tog" onClick={() => mark([n.id], !n.read, n.read ? "Marked as unread." : "Marked as read.")} aria-label={n.read ? "Mark as unread" : "Mark as read"} aria-describedby={`t-${n.id}`} title={n.read ? "Mark as unread" : "Mark as read"}><Icon name={n.read ? "mail" : "mailopen"} /></button>
          {n.read && <button type="button" className="iconbtn sm ibx-clr" onClick={() => dropOne(n)} aria-label="Clear" aria-describedby={`t-${n.id}`} title="Clear"><Icon name="trash" /></button>}
        </span></div>
        <p>{n.text}</p>
        {n.action && <div className="ibx-go"><Link className="btn sm pri" href={n.link} onClick={() => { if (!n.read) mark([n.id], true, ""); }} aria-describedby={`t-${n.id}`}>{n.action}</Link></div>}
      </div></li>
  );
  const actions = unread.filter((n) => n.kind === "action" && !n.done).length;

  return (
    <>
      <div className="head"><h1>Inbox</h1><div className="right">
        <Btn variant="sm" icon="checkdouble" aria-disabled={!unread.length} onClick={() => { if (unread.length) mark(unread.map((n) => n.id), true, "All notifications marked as read."); }}><span>Mark all as read</span></Btn>
        <button ref={clearBtn} type="button" className="btn sm" aria-disabled={!inTab.length} onClick={() => { if (inTab.length) drop(inTab, () => clearBtn.current?.focus()); }}><Icon name="trash" /><span>Clear all</span></button>
      </div></div>
      <div className="ibx-bar"><div className="utabs wf-tabs ibx-tabs" role="group" aria-label="Show">{TABS.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); window.history.replaceState(null, "", "/inbox" + query({ tab: k })); }}>{label}{k === "action" && !!actions && <> <span className="count red"><Sr>, </Sr>{actions}<Sr> unread</Sr></span></>}</button>
      ))}</div></div>
      <section className="card ibx-card" ref={panel} aria-label="Notifications">
        {!inTab.length ? <Empty title={EMPTY[tab][0]}>{EMPTY[tab][1]}</Empty> : DAYS.map(([, label], i) => {
          const day = inTab.filter((n) => dayAt(n) === i);
          return !!day.length && <section key={label} className="ibx-grp" aria-label={label}><h2 className="ibx-day">{label}</h2><ul className="ibx-list">{day.map(row)}</ul></section>;
        })}
      </section>
      <p className="sr" role="status" aria-live="polite">{say}</p>
    </>
  );
}
