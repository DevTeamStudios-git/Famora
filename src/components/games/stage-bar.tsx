"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { X } from "lucide-react";

import { QuizoraMark } from "@/components/games/visuals";
import { useT } from "@/lib/i18n/client";

/**
 * Slim top bar of the full-screen Quizora workspace. Quizora screens usually
 * open in their own tab, so "Close" closes that tab when the browser allows
 * it, and otherwise goes back to the Playroom.
 */
export function StageBar() {
  const t = useT();
  const router = useRouter();
  // Tables and the code box belong to the Playroom, not to one game.
  const shared = /^\/games\/(table|enter)(\/|$)/.test(usePathname());
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-3 backdrop-blur sm:px-6">
      <Link href="/games" className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2" aria-label={shared ? t("Back to Playroom") : t("Quizora, back to the Playroom")}>
        {shared ? <span className="text-lg font-semibold">{t("Playroom")}</span> : <QuizoraMark />}
      </Link>
      <Link
        href="/games"
        onClick={(event) => {
          // Browsers only let a tab close itself when it was opened for this
          // purpose; if it is still here a moment later, go home instead.
          event.preventDefault();
          window.close();
          window.setTimeout(() => router.push("/games"), 150);
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="size-4" aria-hidden /> {" "}{t("Close")}</Link>
    </header>
  );
}
