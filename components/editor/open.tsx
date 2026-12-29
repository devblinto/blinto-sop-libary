"use client";
import dynamic from "next/dynamic";

/** The editor works on the page itself, so it only runs in the browser. */
export const Editor = dynamic(() => import("./editor").then((m) => m.Editor), { ssr: false, loading: () => <p className="help" role="status">Opening the editor…</p> });
