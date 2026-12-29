import type { Metadata } from "next";
import Link from "next/link";
import { AuthPage, Google } from "@/components/auth-page";

export const metadata: Metadata = { title: "No access" };
export default function NoAccess() {
  return <AuthPage title="You're not part of the SOP Library yet" text="Your Google account hasn't been added to the SOP Library." button={<Link className="btn authbtn" href="/login"><Google /><span>Sign in with a different account</span></Link>} note="Ask the Owner to add your email address, then sign in again." />;
}
