"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveDraft } from "@/app/actions";
import type { Patch } from "@/server/workflow";

export type DraftText = { title: string; html: string; type: "sop" | "policy"; deptId: string | null; support: string[]; tags: string[]; summary: string };
export type SaveState = "idle" | "pending" | "saved" | "offline" | "stopped" | "error";
const localKey = (id: string) => `sop-unsaved:${id}`;
export type LocalCopy = { rv: number; at: string; title: string; html: string };
export const clock = () => new Date().toTimeString().slice(0, 5);

/** The draft being written: saved a second after you stop, with a copy on this device until the save arrives. */
export function useDraft(id: string, start: DraftText, startRv: number) {
  const [draft, setDraft] = useState(start), [status, setStatus] = useState<SaveState>("idle"), [savedAt, setSavedAt] = useState("");
  /** Why nothing more can be saved, once that's so. */
  const [problem, setProblem] = useState("");
  const q = useRef({ patch: {} as Patch, rv: startRv, busy: null as Promise<boolean> | null, timer: 0, stopped: false, alive: true, now: start, collect: () => {} });

  const flush = useCallback(async (): Promise<boolean> => {
    const s = q.current;
    clearTimeout(s.timer);
    s.collect();
    if (s.busy) await s.busy;
    if (s.stopped) return false;
    if (!Object.keys(s.patch).length) return true;
    const patch = s.patch;
    s.patch = {};
    s.busy = (async () => {
      const r = await saveDraft(id, patch, s.rv).catch(() => null);
      if (r?.ok && !r.data.conflict) {
        s.rv = r.data.rv;
        setSavedAt(clock());
        if (Object.keys(s.patch).length) s.timer = window.setTimeout(() => void flush(), 600);
        else { setStatus("saved"); try { localStorage.removeItem(localKey(id)); } catch { /* storage off */ } }
        return true;
      }
      s.patch = { ...patch, ...s.patch };
      if (r?.ok) { s.stopped = true; setStatus("stopped"); setProblem("It was changed in another tab, window or device. Reload to continue."); }
      else if (r && r.code !== "error") { s.stopped = true; setStatus("stopped"); setProblem(r.error); }
      else { setStatus(navigator.onLine ? "error" : "offline"); s.timer = window.setTimeout(() => void flush(), 5000); }
      return false;
    })();
    const ok = await s.busy;
    s.busy = null;
    return ok;
  }, [id]);

  const change = useCallback((patch: Partial<DraftText>, wait = 1000) => {
    const s = q.current;
    s.now = { ...s.now, ...patch };
    setDraft(s.now);
    if (s.stopped) return;
    s.patch = { ...s.patch, ...(patch as Patch) };
    setStatus(navigator.onLine ? "pending" : "offline");
    clearTimeout(s.timer);
    s.timer = window.setTimeout(() => void flush(), wait);
    if (patch.html !== undefined || patch.title !== undefined) try { localStorage.setItem(localKey(id), JSON.stringify({ rv: s.rv, at: clock(), title: s.now.title, html: s.now.html } satisfies LocalCopy)); } catch { /* full: the save still runs */ }
  }, [id, flush]);

  /** No more saving: the draft has been sent or discarded. */
  const stop = useCallback(() => { const s = q.current; clearTimeout(s.timer); s.stopped = true; s.patch = {}; try { localStorage.removeItem(localKey(id)); } catch { /* storage off */ } }, [id]);

  // On leaving: save what's left. Before a reload asks for the page again, if the browser says so in time.
  useEffect(() => {
    const s = q.current;
    s.alive = true;
    const last = () => {
      s.collect();
      if (s.stopped || !Object.keys(s.patch).length) return;
      clearTimeout(s.timer);
      const body = JSON.stringify({ patch: s.patch, rv: s.rv });
      s.patch = {};
      s.rv++; // the page may stay open after all
      void fetch(`/api/drafts/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60_000 }).catch(() => {});
    };
    const online = () => { if (Object.keys(s.patch).length) void flush(); }, offline = () => setStatus("offline");
    addEventListener("beforeunload", last);
    addEventListener("pagehide", last);
    addEventListener("online", online);
    addEventListener("offline", offline);
    return () => {
      s.alive = false;
      removeEventListener("beforeunload", last);
      removeEventListener("pagehide", last);
      removeEventListener("online", online);
      removeEventListener("offline", offline);
      clearTimeout(s.timer);
      // React may close and reopen a page straight away while developing.
      setTimeout(() => { if (!s.alive) last(); }, 50);
    };
  }, [id, flush]);

  /** What the canvas has written since it was last read. */
  const onCollect = useCallback((f: () => void) => { q.current.collect = f; }, []);
  return { draft, change, flush, stop, status, savedAt, problem, onCollect };
}
export function localCopy(id: string, rv: number, saved: { title: string; html: string }): LocalCopy | null {
  try {
    const c = JSON.parse(localStorage.getItem(localKey(id)) ?? "null") as LocalCopy | null;
    if (c && c.rv === rv && (c.html !== saved.html || c.title !== saved.title)) return c;
    localStorage.removeItem(localKey(id));
  } catch { /* no copy */ }
  return null;
}
export const dropLocal = (id: string) => { try { localStorage.removeItem(localKey(id)); } catch { /* storage off */ } };
