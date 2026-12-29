import { bigint, boolean, date, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { Decision, DocType, NoteKind, ReadingStyles, RevState, RouteReason, Source, ThreadItem } from "@/lib/types";

const ts = (n: string) => timestamp(n, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();

export const departments = pgTable("departments", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  leadId: text("lead_id"),
  createdAt: createdAt(),
});
export const people = pgTable("people", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  deptId: text("department_id"),
  alsoIn: text("also_in").array().notNull().default([]),
  tint: integer("tint").notNull().default(0),
  picture: text("picture"),
  admin: boolean("is_admin").notNull().default(false),
  ceo: boolean("is_ceo").notNull().default(false),
  owner: boolean("is_owner").notNull().default(false),
  active: boolean("active").notNull().default(true),
  joinedAt: ts("joined_at"),
  createdAt: createdAt(),
});
export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  personId: text("person_id").notNull(),
  createdAt: createdAt(),
  expiresAt: ts("expires_at").notNull(),
});
export const invites = pgTable("invites", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  deptId: text("department_id").notNull(),
  alsoIn: text("also_in").array().notNull().default([]),
  invitedBy: text("invited_by").notNull(),
  createdAt: createdAt(),
});
export const documents = pgTable("documents", {
  slug: text("slug").primaryKey(),
  authorId: text("author_id").notNull(),
  createdAt: createdAt(),
});
export const revisions = pgTable("revisions", {
  id: text("id").primaryKey(),
  slug: text("document_slug"),
  baseId: text("base_id"),
  version: text("version"),
  title: text("title").notNull().default(""),
  type: text("type").$type<DocType>().notNull().default("sop"),
  deptId: text("department_id"),
  support: text("support").array().notNull().default([]),
  tags: text("tags").array().notNull().default([]),
  summary: text("summary").notNull().default(""),
  excerpt: text("excerpt").notNull().default(""),
  html: text("html").notNull().default(""),
  authorId: text("author_id").notNull(),
  addedBy: text("added_by"),
  state: text("state").$type<RevState>().notNull().default("draft"),
  source: text("source").$type<Source>().notNull().default("blank"),
  fileName: text("file_name").notNull().default(""),
  importReport: jsonb("import_report").$type<Record<string, unknown> | null>(),
  approverId: text("approver_id"),
  reason: text("route_reason").$type<RouteReason>(),
  homeDeptId: text("home_department_id"),
  decision: jsonb("decision").$type<Decision | null>(),
  askedPrint: text("asked_print"),
  thread: jsonb("thread").$type<ThreadItem[]>().notNull().default([]),
  notices: jsonb("notices").$type<Record<string, string>>().notNull().default({}),
  untouched: boolean("untouched").notNull().default(false),
  rv: integer("rv").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  submittedAt: ts("submitted_at"),
  publishedAt: ts("published_at"),
});
export const notifications = pgTable("notifications", {
  id: text("id").primaryKey(),
  personId: text("person_id").notNull(),
  kind: text("kind").$type<NoteKind>().notNull(),
  icon: text("icon").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  link: text("link").notNull().default("/"),
  action: text("action").notNull().default(""),
  revisionId: text("revision_id"),
  needs: text("needs").$type<"review" | "edit">(),
  read: boolean("read").notNull().default(false),
  done: boolean("done").notNull().default(false),
  cleared: boolean("cleared").notNull().default(false),
  createdAt: createdAt(),
});
export const problemReports = pgTable("problem_reports", {
  id: text("id").primaryKey(),
  slug: text("document_slug").notNull(),
  reportedBy: text("reported_by").notNull(),
  sentTo: text("sent_to").notNull(),
  body: text("body").notNull(),
  createdAt: createdAt(),
});
export const auditLog = pgTable("audit_log", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  at: ts("at").notNull().defaultNow(),
  personId: text("person_id"),
  action: text("action").notNull(),
  target: text("target").notNull().default(""),
  detail: text("detail").notNull().default(""),
});
export const settings = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  readingStyles: jsonb("reading_styles").$type<ReadingStyles | null>(),
  timersDay: date("timers_day", { mode: "string" }),
});
