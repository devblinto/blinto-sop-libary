import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
// Tasky, as the designer's prototype loads it, then the SOP Library's own styles. The order matters.
import "@/styles/tasky-base.css";
import "@/styles/tasky-leave-base.css";
import "@/styles/tasky.css";
import "@/styles/sop.css";
import "@/styles/reader.css";
import "@/styles/editor.css";
import "@/styles/workflow.css";
import "@/styles/app.css";

export const metadata: Metadata = {
  title: { default: "Blinto SOP Library", template: "%s · Blinto SOP Library" },
  description: "Blinto's policies and SOPs.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
