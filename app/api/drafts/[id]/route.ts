import { signedInId } from "@/server/auth";
import { getDb } from "@/server/db";
import { saveDraft } from "@/server/workflow";

/** The editor's last word when a page closes: saves what's left. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (req.headers.get("origin") !== new URL(req.url).origin && req.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 403 });
  const me = await signedInId(), { id } = await params;
  if (!me) return new Response(null, { status: 401 });
  try {
    const b = (await req.json()) as { patch?: Record<string, never>; rv?: number };
    await saveDraft(getDb(), me, id, b.patch ?? {}, Number(b.rv));
    return new Response(null, { status: 204 });
  } catch { return new Response(null, { status: 409 }); }
}
