import "server-only";
import { cache } from "react";
import { getDb } from "./db";
import { versionsOf } from "./queries";

/** A published SOP's versions, newest first, and the live one. */
export const sopVersions = cache(async (slug: string) => {
  const versions = await versionsOf(getDb(), decodeURIComponent(slug)), current = versions.find((v) => v.state === "published") ?? null;
  return { versions, current };
});
