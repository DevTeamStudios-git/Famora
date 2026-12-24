import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { SectionHeader } from "@/components/core/page-header";
import { CodeForm } from "@/components/games/hub/code-form";
import { FinishedList, InvitationList, TableList } from "@/components/games/hub/hub-tables";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { GAME_NAMES } from "@/lib/games/game-catalog";
import type { TableGame } from "@/lib/games/table";
import { getT } from "@/lib/i18n/server";
import { GameError } from "@/server/games/access";
import { getGameHome } from "@/server/queries/game-tables";

/** One table game's own page; `children` is its form for a new game. */
export async function GamePage({ game, intro, finishedHint, children }: { game: TableGame; intro: string; finishedHint: string; children: ReactNode }) {
  const t = await getT();
  let home;
  try {
    home = await getGameHome(game);
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  return (
    <div className="space-y-8">
      <Link href="/games" className="inline-flex h-12 items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {t("Back to Playroom")}
      </Link>
      <section className="play-stage flex flex-col gap-6 rounded-3xl p-6 sm:p-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl space-y-2">
          <h1 className="text-[30px] font-semibold leading-[1.1] tracking-[-0.02em]">{t(GAME_NAMES[game])}</h1>
          <p className="text-[15px] text-[var(--play-stage-muted)]">{intro}</p>
        </div>
        {home.canPlay ? <CodeForm className="lg:w-auto" /> : null}
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        {home.canHost ? (
          <section className="space-y-3 lg:order-2" aria-labelledby="new-game">
            <SectionHeader id="new-game" title={t("New game")} />
            {children}
          </section>
        ) : null}
        <div className="space-y-8">
          {home.invitations.length ? (
            <section className="space-y-3" aria-labelledby="invitations">
              <SectionHeader id="invitations" title={t("Invitations")} />
              <InvitationList invitations={home.invitations} />
            </section>
          ) : null}
          {home.tables.length ? (
            <section className="space-y-3" aria-labelledby="continue-playing">
              <SectionHeader id="continue-playing" title={t("Continue playing")} />
              <TableList tables={home.tables} />
            </section>
          ) : null}
          {home.watch.length ? (
            <section className="space-y-3" aria-labelledby="watch">
              <SectionHeader id="watch" title={t("Family games to watch")} />
              <TableList tables={home.watch} watching />
            </section>
          ) : null}
          <section className="space-y-3" aria-labelledby="finished">
            <SectionHeader id="finished" title={t("Finished games")} />
            {home.finished.length ? (
              <FinishedList games={home.finished} />
            ) : (
              <p className="rounded-2xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">
                {finishedHint}
              </p>
            )}
            <Link href={`/games/history?game=${game}`} className="inline-flex h-12 items-center rounded-xl border border-border px-5 text-sm font-medium hover:bg-muted">
              {t("History and leaderboard")}
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
