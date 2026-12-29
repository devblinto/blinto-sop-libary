import { NextResponse, type NextRequest } from "next/server";

/** Passes the address on, so a page that needs a sign-in can return to it. The sign-in check itself is in server/auth.ts. */
export function proxy(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-sop-path", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}
export const config = { matcher: ["/((?!_next/|api/|.*\\.(?:svg|ico|png|txt|xml|webmanifest)$).*)"] };
