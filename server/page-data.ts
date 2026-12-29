import "server-only";
import { cache } from "react";
import { dhakaToday } from "@/lib/dates";
import { signedInId } from "./auth";
import { getDb } from "./db";
import { settings } from "./db/schema";
import { listDocs } from "./queries";
import { runTimers } from "./workflow";

/** The published SOPs, once per page, with this person's own open updates. */
export const docsNow = cache(async () => listDocs(getDb(), (await signedInId()) ?? undefined));

/** The day's first visit sends reminders and escalations. */
export async function dailyTimers() {
  try {
    const [s] = await getDb().select({ day: settings.timersDay }).from(settings);
    if (s && s.day !== dhakaToday()) await runTimers(getDb());
  } catch (e) { console.error("Reminders didn't run", e); }
}
