import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthPage, Google } from "@/components/auth-page";
import { GoogleButton } from "@/components/google-button";
import { safeNext, signedInId } from "@/server/auth";

export const metadata: Metadata = { title: "Log in" };
const ERRORS: Record<string, string> = {
  cancelled: "Google sign-in was cancelled. Try again when you're ready.",
  expired: "That took too long, so sign-in was stopped. Try again.",
  failed: "We couldn't sign you in. Try again in a moment.",
  setup: "Google sign-in isn't set up on this site yet. Tell the Owner.",
};
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams, to = safeNext(typeof next === "string" ? next : "/");
  if (await signedInId()) redirect(to);
  return <AuthPage title="Welcome" text="Log in to read and write Blinto's policies and SOPs." button={<GoogleButton next={to}><Google /></GoogleButton>} error={ERRORS[String(error)]} note="This is a private library. Use the Google email address invited by the Owner." />;
}
