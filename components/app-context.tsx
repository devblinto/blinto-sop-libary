"use client";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { makeOrg, type Org } from "@/lib/org";
import type { Directory, Person } from "@/lib/types";

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; code: string };
type Undo = { label: string; run: () => void };
type App = { org: Org; me: Person; toast: (text: string, undo?: Undo) => void };

const Ctx = createContext<App | null>(null);
export const useApp = () => useContext(Ctx)!;

export function AppProvider({ directory, meId, today, children }: { directory: Directory; meId: string; today: string; children: ReactNode }) {
  const [msg, setMsg] = useState<{ text: string; undo?: Undo } | null>(null), timer = useRef(0);
  const toast = useCallback((text: string, undo?: Undo) => {
    clearTimeout(timer.current);
    setMsg({ text, undo });
    timer.current = window.setTimeout(() => setMsg(null), undo ? 8000 : 4500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const app = useMemo(() => {
    const org = makeOrg(directory, today);
    return { org, me: org.person(meId)!, toast };
  }, [directory, meId, today, toast]);
  return (
    <Ctx value={app}>
      <div id="app">{children}</div>
      <div id="overlay" />
      <div id="toast" role="status" aria-live="polite">
        {msg && <div>{msg.text}{msg.undo && <> <button type="button" className="link toast-act" onClick={() => { setMsg(null); msg.undo!.run(); }}>{msg.undo.label}</button></>}</div>}
      </div>
    </Ctx>
  );
}

/** Runs a server action. What went wrong is shown in a toast, unless the caller handles it. */
export function useAction() {
  const { toast } = useApp(), router = useRouter(), [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(call: Promise<Result<T>>, onError?: (error: string, code: string) => void): Promise<{ data: T } | null> => {
    setBusy(true);
    try {
      const r = await call;
      if (r.ok) return { data: r.data };
      if (r.code === "signed-out") router.push(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      else if (onError) onError(r.error, r.code);
      else toast(r.error);
      return null;
    } catch {
      const text = "We couldn't reach the server. Check your connection and try again.";
      if (onError) onError(text, "offline"); else toast(text);
      return null;
    } finally { setBusy(false); }
  }, [toast, router]);
  return { run, busy };
}
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
