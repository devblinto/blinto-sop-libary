export type DocType = "sop" | "policy";
export type RevState = "draft" | "pending-lm" | "pending-final" | "changes" | "rejected" | "published" | "superseded" | "discarded";
export type Source = "paste" | "upload" | "blank" | "update";

/** Someone who has joined. `email` is only sent to the browser on Settings > People. */
export type Person = {
  id: string;
  name: string;
  email?: string;
  /** Their main department. Its line manager approves their SOPs. */
  deptId: string | null;
  /** The other departments they work in. */
  alsoIn: string[];
  tint: number;
  /** Google photo. Initials stand in for it when there isn't one. */
  picture: string | null;
  active: boolean;
  admin: boolean;
  ceo: boolean;
  owner: boolean;
};
export type Dept = { id: string; name: string; slug: string; leadId: string | null };
export type Directory = { people: Person[]; depts: Dept[] };

export type ThreadKind = "submit" | "resubmit" | "approve" | "changes" | "reject" | "withdraw" | "publish";
export type ThreadItem = { at: string; by: string; kind: ThreadKind; text: string };

/** Why an SOP goes to the person it goes to. */
export type RouteReason = "line-manager" | "ceo-is-lead" | "author-is-lead" | "author-is-owner" | "author-is-admin" | "no-lead" | "ceo-author";
export type RouteKind = "direct" | "lm" | "final";
export type Route = { kind: RouteKind; approverId: string | null; reason: RouteReason; homeDeptId: string | null };

export type Decision = { by: string; at: string; action: "approve" | "changes" | "reject"; comment: string; behalf: string | null };

/** One version, draft or update of an SOP, without its text. */
export type Rev = {
  id: string;
  slug: string | null;
  baseId: string | null;
  version: string | null;
  title: string;
  type: DocType;
  deptId: string | null;
  /** Department ids this also applies to, or "all". */
  support: string[];
  tags: string[];
  summary: string;
  excerpt: string;
  /** Who wrote this version. */
  authorId: string;
  /** The name shown on the SOP: the same on every version. */
  ownerId: string;
  addedBy: string | null;
  state: RevState;
  source: Source;
  fileName: string;
  approverId: string | null;
  reason: RouteReason | null;
  homeDeptId: string | null;
  decision: Decision | null;
  thread: ThreadItem[];
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  publishedAt: string | null;
  rv: number;
  untouched: boolean;
};

/** A published SOP as lists show it. */
export type DocMeta = {
  slug: string;
  revId: string;
  title: string;
  type: DocType;
  deptId: string;
  support: string[];
  tags: string[];
  ownerId: string;
  version: string;
  excerpt: string;
  summary: string;
  publishedAt: string;
  updated: boolean;
  /** An update to this SOP that is still open. */
  open: { id: string; state: RevState; authorId: string } | null;
};

export type StyleLevel = "body" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
export type StyleSize = { size: number; line: number };
export type StyleSet = Record<StyleLevel, StyleSize>;
export type StyleColors = { heading: string; text: string; link: string; muted: string };
export type Device = "desktop" | "tablet" | "mobile";
export type ReadingStyles = Record<Device, StyleSet> & { colors: StyleColors };

export type NoteKind = "action" | "info";
export type Note = {
  id: string;
  kind: NoteKind;
  icon: string;
  title: string;
  text: string;
  link: string;
  action: string;
  at: string;
  read: boolean;
  done: boolean;
};

export type Access = "employee" | "lead" | "admin" | "lead-admin" | "owner" | "ceo";
export type Invite = { id: string; email: string; deptId: string; alsoIn: string[]; at: string };
