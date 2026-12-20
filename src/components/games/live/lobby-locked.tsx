"use client";

import Link from "next/link";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

/** A friendly padlock on a game card: original Quizora art, pure SVG. */
function LockArt() {
  return (
    <svg viewBox="0 0 160 120" className="h-auto w-40 sm:w-48" aria-hidden>
      <ellipse cx="80" cy="110" rx="52" ry="6" fill="currentColor" opacity="0.08" />
      <rect x="22" y="22" width="78" height="62" rx="12" transform="rotate(-8 61 53)" fill="var(--play-amber-soft)" stroke="var(--play-amber)" strokeWidth="2.5" />
      <rect x="60" y="18" width="78" height="62" rx="12" transform="rotate(7 99 49)" fill="var(--play-teal-soft)" stroke="var(--play-teal)" strokeWidth="2.5" />
      <path d="M64 56v-12a16 16 0 0 1 32 0v12" fill="none" stroke="var(--play-stage)" strokeWidth="7" strokeLinecap="round" className="dark:stroke-[var(--play-stage-foreground)]" />
      <rect x="54" y="54" width="52" height="44" rx="10" fill="var(--play-coral)" />
      <circle cx="80" cy="72" r="6" fill="#fff" />
      <path d="M80 75v10" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <path d="M128 30l5-5M134 40h7M30 92l-6 4" stroke="var(--play-amber)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Shown to someone who tries to join a locked game. Says nothing about the
 * game itself (no host, quiz or players): the lock means "not for you now".
 */
export function LobbyLockedCard({ onTryAgain, pending }: { onTryAgain?: () => void; pending?: boolean }) {
  const t = useT();
  return (
    <div
      role="alert"
      className="flex w-full max-w-md flex-col items-center gap-5 rounded-3xl border border-border bg-card px-6 py-9 text-center shadow-sm sm:px-9 sm:py-11"
    >
      <LockArt />
      <div className="space-y-2">
        <h1 className="text-[24px] font-semibold tracking-[-0.01em]">{t("This lobby is locked")}</h1>
        <p className="text-[14.5px] text-muted-foreground">{t("Sorry, this game is no longer accepting players.")}</p>
        <p className="text-[13px] text-muted-foreground">
          {t("The host may open it again in a moment. If you were already playing, you can still rejoin.")}
        </p>
      </div>
      <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
        {onTryAgain ? (
          <Button type="button" size="lg" className="flex-1" loading={pending} onClick={onTryAgain}>
            <RefreshCw aria-hidden /> {t("Try again")}
          </Button>
        ) : null}
        <Button asChild variant="outline" size="lg" className="flex-1">
          <Link href="/games">{t("Back to Playroom")}</Link>
        </Button>
      </div>
    </div>
  );
}
