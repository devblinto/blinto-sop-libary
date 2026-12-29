import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { googleIdentity, googleStart } from "@/server/google";

/* Google's two addresses, played by the test: one swaps the code for a signed token, the other publishes the signing key. */
const ORIGIN = "https://sop.test", s = { state: "s", nonce: "n-1", verifier: "v", next: "/" };
let keys: Awaited<ReturnType<typeof generateKeyPair>>, other: typeof keys, sent: URLSearchParams | null = null;
beforeAll(async () => {
  process.env.GOOGLE_CLIENT_ID = "client-1";
  process.env.GOOGLE_CLIENT_SECRET = "secret-1";
  [keys, other] = await Promise.all([generateKeyPair("RS256"), generateKeyPair("RS256")]);
});
afterEach(() => vi.unstubAllGlobals());

async function google(claims: JWTPayload, o: { key?: typeof keys; expired?: boolean } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ iss: "https://accounts.google.com", aud: "client-1", nonce: "n-1", email: "ann@x.test", email_verified: true, name: "Ann", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuedAt(now - 7200).setExpirationTime(o.expired ? now - 3600 : now + 3600).sign((o.key ?? keys).privateKey);
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url).includes("/token")) { sent = init!.body as URLSearchParams; return Response.json({ id_token: token }); }
    return Response.json({ keys: [jwk] });
  });
  return googleIdentity(ORIGIN, "code-1", s);
}

it("sends people to Google with a fresh state, nonce and code challenge", () => {
  const a = googleStart(ORIGIN, "/library"), b = googleStart(ORIGIN, "/library"), q = new URL(a.url).searchParams;
  expect(q.get("redirect_uri")).toBe("https://sop.test/api/auth/callback/google");
  expect(q.get("scope")).toBe("openid email profile");
  expect(q.get("state")).toBe(a.cookie.state);
  expect(q.get("code_challenge")).not.toContain(a.cookie.verifier);
  expect(a.cookie.state).not.toBe(b.cookie.state);
});
it("takes Google's word for a verified email", async () => {
  expect(await google({ picture: "https://lh3.googleusercontent.com/a/ann=s96-c" })).toEqual({ email: "ann@x.test", name: "Ann", picture: "https://lh3.googleusercontent.com/a/ann=s96-c" });
  expect(Object.fromEntries(sent!)).toMatchObject({ code: "code-1", code_verifier: "v", client_secret: "secret-1", redirect_uri: ORIGIN + "/api/auth/callback/google" });
});
it.each([[undefined], ["http://lh3.googleusercontent.com/a"], ["https://googleusercontent.com.evil.test/a"], ["javascript:alert(1)"]])("ignores a photo from anywhere else: %s", async (picture) => { expect((await google({ picture }))?.picture).toBeNull(); });
it("refuses an email Google hasn't verified", async () => { expect(await google({ email_verified: false })).toBeNull(); });
it.each([["for another app", { aud: "client-2" }, {}], ["from someone else", { iss: "https://evil.test" }, {}], ["from another sign-in", { nonce: "n-2" }, {}], ["that has run out", {}, { expired: true }]])("refuses a token %s", async (_, claims, o) => { await expect(google(claims, o)).rejects.toThrow(); });
it("refuses a token signed with the wrong key", async () => { await expect(google({}, { key: other })).rejects.toThrow(); });
