import type { DocType } from "./types";

/** Text cut into pieces: every second one is a match. */
export type Marked = string[];
export type Hit = {
  slug: string;
  type: DocType;
  deptId: string;
  where: "title" | "tags" | "headings" | "body";
  title: Marked;
  /** The sentence around the first match in the text, or the summary. */
  snippet: Marked;
  tags: string[];
  sections: { id: string; title: string }[];
  more: number;
};
export type SearchResult = {
  hits: Hit[];
  /** The words searched for, when a likely typo was fixed. */
  corrected: string | null;
  /** With exact: what the typo fix would have searched for. */
  suggestion: string | null;
  words: boolean;
};
