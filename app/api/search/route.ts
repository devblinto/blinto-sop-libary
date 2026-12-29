import { NextResponse, type NextRequest } from "next/server";
import { dhakaToday } from "@/lib/dates";
import { makeOrg } from "@/lib/org";
import { signedInId } from "@/server/auth";
import { getDb } from "@/server/db";
import { listDocs, loadDirectory } from "@/server/queries";
import { search } from "@/server/search";

export async function GET(req: NextRequest) {
  const me = await signedInId();
  if (!me) return NextResponse.json({ error: "signed-out" }, { status: 401 });
  const db = getDb(), q = req.nextUrl.searchParams, [docs, dir] = await Promise.all([listDocs(db), loadDirectory(db)]);
  const out = await search(db, docs, q.get("q") ?? "", { exact: q.get("exact") === "1", deptId: makeOrg(dir, dhakaToday()).person(me)?.deptId });
  return NextResponse.json(out, { headers: { "Cache-Control": "private, no-store" } });
}
