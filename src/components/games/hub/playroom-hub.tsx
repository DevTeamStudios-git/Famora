import Link from "next/link";
import { ArrowRight, Users } from "lucide-react";

import { SectionHeader } from "@/components/core/page-header";
import { ActiveGamesList, RecentGamesList } from "@/components/games/game-history";
import { ChessArt, QuizoraArt, UnoArt } from "@/components/games/hub/hub-art";
import { JOIN_CODE_LENGTH } from "@/lib/games/codes";
import { MAX_PLAYERS_LIMIT } from "@/lib/games/constants";
import { GAME_NAMES, PLAYABLE_GAMES, type GameKey } from "@/lib/games/game-catalog";
import { getT } from "@/lib/i18n/server";
import type { ActiveGame, RecentGame } from "@/server/queries/games";

const ACCENT: Record<GameKey, string> = { QUIZORA: "coral", CHESS: "teal", UNO: "blue" };
const ART: Record<GameKey, () => React.ReactNode> = { QUIZORA: QuizoraArt, CHESS: ChessArt, UNO: UnoArt };

/** The Playroom's front page: carry on, join with a code, or pick a game. */
export async function PlayroomHub({
  games,
  active,
  recent,
  canPlay,
  canHost,
}: {
  /** Games the family has switched on. */
  games: readonly GameKey[];
  active: ActiveGame[];
  recent: RecentGame[];
  canPlay: boolean;
  canHost: boolean;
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
  const quizora = games.includes("QUIZORA");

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
          {canPlay && quizora ? (
            // A plain form: the join page reads the code, checks it and joins.
            <form action="/games/join" target="_blank" rel="noopener" className="w-full space-y-2 lg:w-auto">
              <label htmlFor="hub-code" className="block text-[13px] font-medium">
                {t("Join with a code")}
              </label>
              <div className="flex gap-2">
                <input
                  id="hub-code"
                  name="code"
                  required
                  // Room for a pasted "ABC 234".
                  maxLength={JOIN_CODE_LENGTH + 1}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="h-12 w-full min-w-0 rounded-xl border border-white/20 bg-white/10 px-4 text-lg font-semibold uppercase tracking-[0.12em] outline-none focus-visible:border-white/70 focus-visible:ring-2 focus-visible:ring-white/40 lg:w-44"
                />
                <button className="inline-flex h-12 shrink-0 items-center rounded-xl bg-[var(--play-coral)] px-5 text-sm font-medium text-white hover:brightness-110 dark:text-[#141c29]">
                  {t("Join game")}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </section>

      {active.length ? (
        <section className="space-y-3" aria-labelledby="continue-playing">
          <SectionHeader id="continue-playing" title={t("Continue playing")} />
          <ActiveGamesList games={active} />
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="games">
        <SectionHeader id="games" title={t("Games")} />
        {games.length ? (
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {games.map((game) => {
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
                      {PLAYABLE_GAMES.includes(game) ? (
                        <>
                          <Link
                            href="/games/quizora"
                            className="inline-flex h-12 items-center gap-2 rounded-xl bg-[var(--pa)] px-5 text-sm font-medium text-white hover:brightness-110 dark:text-[#141c29]"
                          >
                            {t("Open {game}", { game: t(GAME_NAMES[game]) })}
                            <ArrowRight className="size-4" aria-hidden />
                          </Link>
                          {canHost ? (
                            <Link
                              href="/games/library?ready=1"
                              className="inline-flex h-12 items-center rounded-xl border border-border px-5 text-sm font-medium hover:bg-muted"
                            >
                              {t("Host a game")}
                            </Link>
                          ) : null}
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

      {quizora ? (
        <section className="space-y-3" aria-labelledby="recent-games">
          <SectionHeader id="recent-games" title={t("Recent games")} />
          <RecentGamesList games={recent} />
        </section>
      ) : null}
    </div>
  );
}
