import Link from "next/link";
import { ArrowRight, Users } from "lucide-react";

import { SectionHeader } from "@/components/core/page-header";
import { ActiveGamesList } from "@/components/games/game-history";
import { CodeForm } from "@/components/games/hub/code-form";
import { ChessArt, QuizoraArt, UnoArt } from "@/components/games/hub/hub-art";
import { HistoryList } from "@/components/games/hub/history";
import { InvitationList, NewTableButton, TableList } from "@/components/games/hub/hub-tables";
import { MAX_PLAYERS_LIMIT } from "@/lib/games/constants";
import { GAME_NAMES, GAME_PATHS, type GameKey } from "@/lib/games/game-catalog";
import type { HistoryGame, HubView } from "@/lib/games/table";
import { BlockedPlayersButton } from "@/components/games/players/manage-players";
import { getT } from "@/lib/i18n/server";

const ACCENT: Record<GameKey, string> = { QUIZORA: "coral", CHESS: "teal", UNO: "blue" };
const ART: Record<GameKey, () => React.ReactNode> = { QUIZORA: QuizoraArt, CHESS: ChessArt, UNO: UnoArt };

/** The Playroom's front page: carry on, join with a code, or pick a game. */
export async function PlayroomHub({
  hub,
  recent,
}: {
  hub: HubView;
  recent: HistoryGame[];
}) {
  const t = await getT();
  const about: Record<GameKey, { body: string; players: string }> = {
    QUIZORA: {
      body: t("Live quizzes your family writes, hosts and plays together."),
      players: t("Up to {count} players", { count: MAX_PLAYERS_LIMIT }),
    },
    CHESS: { body: t("The classic duel, quick or over several days."), players: t("{count} players", { count: 2 }) },
    UNO: {
      body: t("Match colors and symbols, and be the first to empty your hand."),
      players: t("{min} to {max} players", { min: 2, max: 10 }),
    },
  };
  const yourTurn = hub.tables.filter((table) => table.yourTurn);
  const waiting = hub.tables.filter((table) => !table.yourTurn);

  return (
    <div className="space-y-10">
      <section className="play-stage relative overflow-hidden rounded-3xl">
        <div className="play-stage-texture absolute inset-0 opacity-60" aria-hidden />
        <div className="relative flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl space-y-2">
            <h1 className="text-[30px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[38px]">{t("Playroom")}</h1>
            <p className="text-[15px] text-[var(--play-stage-muted)]">
              {t("Pick a game and play with your family, wherever they are.")}
            </p>
          </div>
          {hub.canPlay ? <CodeForm className="lg:w-auto" /> : null}
        </div>
      </section>

      {hub.invitations.length ? (
        <section className="space-y-3" aria-labelledby="invitations">
          <SectionHeader id="invitations" title={t("Invitations")} />
          <InvitationList invitations={hub.invitations} />
        </section>
      ) : null}

      {hub.tables.length || hub.quizzes.length ? (
        <section className="space-y-3" aria-labelledby="continue-playing">
          <SectionHeader id="continue-playing" title={t("Continue playing")} />
          {yourTurn.length ? <TableList tables={yourTurn} /> : null}
          {hub.quizzes.length ? <ActiveGamesList games={hub.quizzes} /> : null}
          {waiting.length ? <TableList tables={waiting} /> : null}
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="games">
        <SectionHeader id="games" title={t("Games")} />
        {hub.games.length ? (
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {hub.games.map(({ game, playable }) => {
              const Art = ART[game];
              return (
                <li
                  key={game}
                  data-accent={ACCENT[game]}
                  className="flex flex-col overflow-hidden rounded-3xl border border-border bg-card"
                >
                  <div className="flex h-36 items-center justify-center overflow-hidden bg-[var(--pa-soft)]" aria-hidden>
                    <Art />
                  </div>
                  <div className="flex flex-1 flex-col gap-4 p-5">
                    <div className="flex-1 space-y-1.5">
                      <h3 className="text-lg font-semibold tracking-[-0.01em]">{t(GAME_NAMES[game])}</h3>
                      <p className="text-sm text-muted-foreground">{about[game].body}</p>
                      <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                        <Users className="size-3.5" aria-hidden /> {about[game].players}
                      </p>
                    </div>
                    <div className="flex min-h-12 flex-wrap items-center gap-2">
                      {game === "QUIZORA" ? (
                        <>
                          <Link
                            href="/games/quizora"
                            className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--pa)] px-5 text-sm font-medium text-white hover:brightness-110 dark:text-[#141c29]"
                          >
                            {t("Open {game}", { game: t(GAME_NAMES[game]) })}
                            <ArrowRight className="size-4" aria-hidden />
                          </Link>
                          {hub.canHost ? (
                            <Link
                              href="/games/library?ready=1"
                              className="inline-flex h-12 items-center rounded-xl border border-border px-5 text-sm font-medium hover:bg-muted"
                            >
                              {t("Host a game")}
                            </Link>
                          ) : null}
                        </>
                      ) : playable ? (
                        <>
                          {hub.canHost ? <NewTableButton game={game} /> : null}
                          <Link
                            href={GAME_PATHS[game]}
                            className="inline-flex h-12 items-center rounded-xl border border-border px-5 text-sm font-medium hover:bg-muted"
                          >
                            {t("Open {game}", { game: t(GAME_NAMES[game]) })}
                          </Link>
                        </>
                      ) : (
                        <span className="text-sm font-medium text-muted-foreground">{t("Coming soon")}</span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-2xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">
            {t("Every game is turned off for your family.")}
          </p>
        )}
      </section>

      {hub.watch.length ? (
        <section className="space-y-3" aria-labelledby="watch">
          <SectionHeader id="watch" title={t("Family games to watch")} />
          <TableList tables={hub.watch} watching />
        </section>
      ) : null}

      {hub.games.length ? (
        <section className="space-y-3" aria-labelledby="recent-games">
          <SectionHeader id="recent-games" title={t("Recent games")} />
          <HistoryList games={recent} />
          <div className="flex flex-wrap gap-2">
            <Link href="/games/history" className="inline-flex h-12 items-center gap-2 rounded-xl border border-border px-5 text-sm font-medium hover:bg-muted">
              {t("History and leaderboard")} <ArrowRight className="size-4" aria-hidden />
            </Link>
            {hub.canHost ? <BlockedPlayersButton /> : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
