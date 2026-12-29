import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext, startSession } from "@/server/auth";
import { getDb } from "@/server/db";
import { OAUTH_COOKIE, appOrigin, googleIdentity, type OAuthState } from "@/server/google";
import { personForSignIn } from "@/server/people";
import { change } from "@/server/work";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function GET(req: NextRequest) {
  const origin = appOrigin(req.url), q = req.nextUrl.searchParams;
  let s: OAuthState | null = null;
  try { s = JSON.parse(req.cookies.get(OAUTH_COOKIE)?.value ?? "null"); } catch { s = null; }
  const next = safeNext(s?.next);
  const to = (path: string) => {
    const res = NextResponse.redirect(origin + path);
    res.cookies.set(OAUTH_COOKIE, "", { path: "/api/auth", maxAge: 0 });
    return res;
  };
  const back = (error: string) => to(`/login?error=${error}${next === "/" ? "" : `&next=${encodeURIComponent(next)}`}`);

  if (q.get("error")) return back("cancelled");
  const code = q.get("code"), state = q.get("state");
  if (!code || !state || !s || !same(state, String(s.state))) return back("expired");
  try {
    const who = await googleIdentity(origin, code, s);
    const id = who && (await change(getDb(), null, (w) => personForSignIn(w, who.email, who.name, who.picture)));
    if (!id) return to("/no-access");
    await startSession(id);
    return to(next);
  } catch (e) {
    console.error("Google sign-in failed", (e as Error).message);
    return back("failed");
  }
}
