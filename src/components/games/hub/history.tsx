import Link from "next/link";
import { ChevronRight, Crown } from "lucide-react";

import { PlayerAvatar } from "@/components/games/live/ui";
import { seatToken } from "@/components/games/table/seat-token";
import type { AvatarConfig } from "@/lib/games/avatar";
import { GAME_NAMES } from "@/lib/games/game-catalog";
import type { HistoryGame, LeaderboardRow } from "@/lib/games/table";
import { getLocale, getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";

const EMPTY = "rounded-2xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground";

/** Finished games of every kind; each opens its result or replay. */
export async function HistoryList({ games }: { games: HistoryGame[] }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const thisYear = new Date().getFullYear();
  if (!games.length) return <p className={EMPTY}>{t("Finished games appear here, with the winner and final scores.")}</p>;
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {games.map((game) => {
        const quiz = game.game === "QUIZORA";
        const finished = new Date(game.finishedAt);
        const year = finished.getFullYear() === thisYear ? undefined : "numeric";
        return (
          <li key={game.id}>
            <Link
              href={quiz ? `/games/results/${game.id}` : `/games/table/${game.id}`}
              prefetch={false}
              className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-muted"
            >
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block truncate text-[14.5px] font-medium">{game.title ?? game.players.join(", ")}</span>
                <span className="flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground">
                  <span>{t(GAME_NAMES[game.game])}</span>
                  {quiz ? (
                    <span>
                      {game.playerCount === 1
                        ? t("{count} player", { count: game.playerCount })
                        : t("{count} players", { count: game.playerCount })}
                    </span>
                  ) : null}
                  {game.winners.length ? (
                    <span className="inline-flex min-w-0 items-center gap-1 text-foreground">
                      <Crown className="size-3.5 shrink-0 text-[var(--play-amber)]" aria-hidden />
                      <span className="truncate">{t("{name} won", { name: game.winners.join(", ") })}</span>
                    </span>
                  ) : quiz ? null : (
                    <span>{t("It's a draw")}</span>
                  )}
                </span>
              </span>
              <time dateTime={game.finishedAt} className="shrink-0 text-[13px] text-muted-foreground">
                {finished.toLocaleDateString(locale, { day: "numeric", month: "short", year })}
              </time>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The family's standings. */
export async function Leaderboard({ rows }: { rows: LeaderboardRow[] }) {
  const t = await getT();
  if (!rows.length) return <p className={EMPTY}>{t("Finish a game to appear on the leaderboard.")}</p>;
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-[13px] text-muted-foreground">
            <th scope="col" className="w-10 py-2.5 pl-4 text-left font-normal"><span className="sr-only">{t("Rank")}</span></th>
            <th scope="col" className="py-2.5 text-left font-normal">{t("Player")}</th>
            <th scope="col" className="px-2 py-2.5 text-right font-normal">{t("Wins")}</th>
            <th scope="col" className="py-2.5 pr-4 pl-2 text-right font-normal">{t("Games")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row, index) => (
            <tr key={row.memberId} className={cn(row.isYou && "bg-[var(--play-teal-soft)]")}>
              <td className="py-2 pr-3 pl-4 font-semibold tabular-nums">{row.rank}</td>
              <th scope="row" className="w-full max-w-0 py-2 text-left font-medium">
                <span className="flex items-center gap-2.5">
                  <PlayerAvatar token={seatToken(index)} avatar={row.avatar as AvatarConfig | null} imageUrl={row.imageUrl} name={row.name} size={36} />
                  <span className="truncate">
                    {row.name}
                    {row.isYou ? <span className="font-normal text-muted-foreground"> {t("(you)")}</span> : null}
                  </span>
                </span>
              </th>
              <td className="px-2 py-2 text-right text-base font-semibold tabular-nums">{row.wins}</td>
              <td className="py-2 pr-4 pl-2 text-right tabular-nums text-muted-foreground">{row.played}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
