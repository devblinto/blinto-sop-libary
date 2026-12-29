import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/server/auth";
import { OAUTH_COOKIE, appOrigin, googleStart } from "@/server/google";

export async function GET(req: NextRequest) {
  const origin = appOrigin(req.url), next = safeNext(req.nextUrl.searchParams.get("next"));
  // Google returns to the main address, so the sign-in has to start there too.
  if (process.env.NODE_ENV === "production" && req.headers.get("host") !== new URL(origin).host && process.env.VERCEL) {
    return NextResponse.redirect(`${origin}/api/auth/google?next=${encodeURIComponent(next)}`);
  }
  try {
    const { url, cookie } = googleStart(origin, next), res = NextResponse.redirect(url);
    res.cookies.set(OAUTH_COOKIE, JSON.stringify(cookie), { httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", path: "/api/auth", maxAge: 600 });
    return res;
  } catch (e) {
    console.error("Google sign-in isn't set up", (e as Error).message);
    return NextResponse.redirect(`${origin}/login?error=setup`);
  }
}
