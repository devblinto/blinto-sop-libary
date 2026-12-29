import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { dhakaToday } from "@/lib/dates";
import { makeOrg } from "@/lib/org";
import { getDb } from "./db";
import { people, sessions } from "./db/schema";
import { loadDirectory } from "./queries";

const DAYS = 30;
const secure = process.env.NODE_ENV === "production";
export const SESSION_COOKIE = secure ? "__Host-sop_session" : "sop_session";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Only pages of this site, so a link to Log in can't send someone elsewhere. */
export function safeNext(next: string | null | undefined) {
  if (!next || !/^\/(?![/\\])/.test(next) || /[\r\n\t\\]/.test(next)) return "/";
  return /^\/(login|no-access|api)(\/|$|\?)/.test(next) ? "/" : next;
}

export async function startSession(personId: string) {
  const token = randomBytes(32).toString("base64url"), db = getDb(), expiresAt = new Date(Date.now() + DAYS * 864e5);
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ id: sha(token), personId, expiresAt });
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", expires: expiresAt });
}
export async function endSession() {
  const jar = await cookies(), token = jar.get(SESSION_COOKIE)?.value;
  if (token) await getDb().delete(sessions).where(eq(sessions.id, sha(token)));
  jar.set(SESSION_COOKIE, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
}

/** Who is signed in, checked against the database on every request, so removing someone takes effect at once. */
export const signedInId = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [s] = await getDb().select({ id: people.id, active: people.active, expiresAt: sessions.expiresAt }).from(sessions).innerJoin(people, eq(people.id, sessions.personId)).where(eq(sessions.id, sha(token)));
  return s?.active && s.expiresAt > new Date() ? s.id : null;
});

/** For pages: the signed-in person and the directory, or off to Log in, which comes back here afterwards. */
export const viewer = cache(async () => {
  const id = await signedInId();
  if (!id) {
    const path = safeNext((await headers()).get("x-sop-path"));
    redirect(path === "/" ? "/login" : `/login?next=${encodeURIComponent(path)}`);
  }
  const db = getDb(), directory = await loadDirectory(db), org = makeOrg(directory, dhakaToday());
  return { db, directory, org, me: org.person(id)! };
});
