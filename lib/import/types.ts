import type { CleanReport } from "../html/clean";

export type Extra = Partial<Record<"styles" | "footnotes" | "comments" | "tracked" | "merged" | "flattened" | "textboxes" | "objects" | "toc" | "nestedTables" | "code" | "quotes" | "hr", number>>;
export type Meta = Record<string, string | string[]>;
export type Raw = { html: string; extra: Extra; meta?: Meta };
export type ImportReport = CleanReport & Required<Extra> & {
  source: "paste" | "docx" | "md" | "txt"; fileName: string; title: string; titleFrom: "" | "heading" | "file" | "first-heading" | "front-matter"; shifted: boolean; words: number; long: boolean;
  kept: { headings: number; lists: number; checklists: number; items: number; tables: number; links: number; bold: boolean; italic: boolean };
};
export type Imported = { html: string; report: ImportReport; title: string; meta: Meta };

export class ImportError extends Error {
  constructor(message: string, readonly code: "refused" | "damaged" | "locked" | "timeout" | "cancel" | "empty" | "long" = "refused") { super(message); }
}
export const OPEN_FAIL = "We can’t open this file. Remove the password or save it again in Word, then try again.";
