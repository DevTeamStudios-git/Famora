"use client";

import Link from "next/link";

import { StagePanel } from "@/components/games/live/ui";
import { useT } from "@/lib/i18n/client";
import type { GameErrorReason } from "@/server/games/access";

/** Whether an answer means the host doesn't want this player here. */
export const isKeptOut = (reason?: GameErrorReason): boolean => reason === "REMOVED" || reason === "BLOCKED";

/** Takes the place of a game its host took the player out of. */
export function KeptOut({ message }: { message: string }) {
  const t = useT();
  return (
    <StagePanel className="mx-auto w-full max-w-2xl px-6 py-12 text-center">
      <h1 role="alert" className="text-xl font-semibold">{t(message)}</h1>
      <Link href="/games" className="mt-5 inline-flex h-12 items-center rounded-xl bg-white/10 px-5 text-sm font-medium hover:bg-white/20">
        {t("Back to Playroom")}
      </Link>
    </StagePanel>
  );
}
