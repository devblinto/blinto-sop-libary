import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { AppProvider } from "@/components/app-context";
import { Shell } from "@/components/shell";
import { stylesCss } from "@/lib/styles";
import { viewer } from "@/server/auth";
import { dailyTimers } from "@/server/page-data";
import { loadStyles, navCounts } from "@/server/queries";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { db, directory, org, me } = await viewer();
  await dailyTimers();
  const [styles, counts, jar] = await Promise.all([loadStyles(db), navCounts(db, me.id), cookies()]);
  return (
    <AppProvider directory={directory} meId={me.id} today={org.today}>
      <style dangerouslySetInnerHTML={{ __html: stylesCss(styles) }} />
      <Shell counts={counts} rail={jar.get("sop-sidebar")?.value === "rail"}>{children}</Shell>
    </AppProvider>
  );
}
