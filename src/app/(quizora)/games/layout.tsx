import { redirect } from "next/navigation";

import "@/components/games/play.css";
import { PreferencesEffects } from "@/components/core/preferences-effects";
import { StageBar } from "@/components/games/stage-bar";
import { getAccessState } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/env";
import { prisma } from "@/lib/prisma/client";

/**
 * Full-screen Quizora workspace: building, joining, hosting and playing open
 * here (usually in their own tab) without the family sidebar, so the game gets
 * the whole screen. Same sign-in and membership checks as the family layout;
 * every page still calls requireGameAccess for the feature flag + permission.
 */
export default async function QuizoraLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) redirect("/setup");
  const access = await getAccessState();
  if (access.status === "unauthenticated") redirect("/login");
  if (access.status === "denied") redirect("/access-denied");

  const settings = await prisma.userSettings.findUnique({
    where: { userId: access.user.id },
    select: { theme: true, density: true, accessibilityJson: true },
  });

  return (
    <div className="famora-play quizora-workspace flex min-h-dvh flex-col bg-background [--topbar-height:56px]">
      <PreferencesEffects
        theme={settings?.theme ?? "system"}
        density={settings?.density ?? "comfortable"}
        accessibility={(settings?.accessibilityJson ?? {}) as Record<string, unknown>}
      />
      <StageBar />
      <main className="flex min-h-0 flex-1 flex-col px-3 py-4 sm:px-6 sm:py-6">{children}</main>
    </div>
  );
}
