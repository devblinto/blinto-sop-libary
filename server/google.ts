import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";

const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
export const CALLBACK = "/api/auth/callback/google";
export const OAUTH_COOKIE = "sop_oauth";

/** The address people use. Google only returns to addresses on its list, so this can't depend on the request in production. */
export function appOrigin(requestUrl: string) {
  if (process.env.APP_URL) return new URL(process.env.APP_URL).origin;
  return process.env.VERCEL_ENV === "production" ? "https://sop.blinto.co" : new URL(requestUrl).origin;
}
function client() {
  const id = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set");
  return { id, secret };
}
const random = () => randomBytes(24).toString("base64url");

export type OAuthState = { state: string; nonce: string; verifier: string; next: string };
export function googleStart(origin: string, next: string) {
  const s: OAuthState = { state: random(), nonce: random(), verifier: random() + random(), next };
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: client().id, redirect_uri: origin + CALLBACK, response_type: "code", scope: "openid email profile", state: s.state, nonce: s.nonce,
    code_challenge: createHash("sha256").update(s.verifier).digest("base64url"), code_challenge_method: "S256", prompt: "select_account",
  }).toString();
  return { url: url.toString(), cookie: s };
}

/** Swaps the code for Google's signed statement of who this is, and checks it. */
export async function googleIdentity(origin: string, code: string, s: OAuthState) {
  const c = client();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, code, code_verifier: s.verifier, grant_type: "authorization_code", redirect_uri: origin + CALLBACK }),
    cache: "no-store", signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Google refused the code: ${res.status} ${((await res.json().catch(() => ({}))) as { error?: string }).error ?? ""}`);
  const { id_token } = (await res.json()) as { id_token: string };
  const { payload } = await jwtVerify(id_token, JWKS, { audience: c.id, issuer: ["https://accounts.google.com", "accounts.google.com"], clockTolerance: 30 });
  if (payload.nonce !== s.nonce) throw new Error("Nonce doesn't match");
  if (payload.email_verified !== true || typeof payload.email !== "string") return null;
  return { email: payload.email, name: typeof payload.name === "string" ? payload.name : "", picture: googlePhoto(payload.picture) };
}
/** Only photos on Google's own image server. next.config.ts lets browsers load pictures from there and nowhere else. */
function googlePhoto(url: unknown) {
  try {
    const u = new URL(String(url));
    return u.protocol === "https:" && u.hostname.endsWith(".googleusercontent.com") ? u.href.slice(0, 500) : null;
  } catch { return null; }
}
