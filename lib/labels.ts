import type { Access, DocType, RevState } from "./types";

/** Status names and colours, the same everywhere. */
export const STATE: Record<RevState, [label: string, tone: string]> = {
  draft: ["Draft", "todo"],
  "pending-lm": ["Submitted", "review"],
  "pending-final": ["Submitted", "review"],
  changes: ["Revision", "progress"],
  rejected: ["Rejected", "blocked"],
  published: ["Approved", "complete"],
  superseded: ["Older version", "todo"],
  discarded: ["Discarded", "todo"],
};
export const TYPES: Record<DocType, string> = { sop: "SOP", policy: "Policy" };
export const normType = (t: unknown): DocType => (t === "policy" ? "policy" : "sop");
export const ACCESS: Record<Access, string> = {
  employee: "Employee",
  lead: "Line manager",
  admin: "Admin",
  "lead-admin": "Line manager and Admin",
  owner: "Owner",
  ceo: "CEO",
};
export const isPending = (s: RevState) => s === "pending-lm" || s === "pending-final";
export const isEditable = (s: RevState) => s === "draft" || s === "changes";
export const wasPublished = (s: RevState) => s === "published" || s === "superseded";
export const ALL = "all";
export const REMIND_DAYS = 2;
export const ESCALATE_DAYS = 3;
export const RECENT_DAYS = 30;
/** Policies are reviewed every year, SOPs every 6 months. */
export const reviewMonths = (t: DocType) => (t === "policy" ? 12 : 6);
