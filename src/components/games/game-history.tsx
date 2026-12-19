import Link from "next/link";
import { ArrowRight, Crown, Radio, Users } from "lucide-react";

import { formatPoints, formatRelativeDay } from "@/components/games/format";
import type { ActiveGame, RecentGame } from "@/server/queries/games";

export function RecentGamesList({ games }: { games: RecentGame[] }) {
  if (!games.length)
    return (
      <p className="rounded-2xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">
        Finished games appear here, with the winner and final scores.
      </p>
    );
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {games.map((game) => (
        <li key={game.sessionId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="truncate text-[14.5px] font-medium">{game.quizTitle}</p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
              <span>{formatRelativeDay(game.completedAt)}</span>
              <span className="inline-flex items-center gap-1">
                <Users className="size-3.5" aria-hidden />
                {game.playerCount} player{game.playerCount === 1 ? "" : "s"}
              </span>
              {game.winnerNames.length ? (
                <span className="inline-flex items-center gap-1 text-foreground">
                  <Crown className="size-3.5 text-[var(--play-amber)]" aria-hidden />
                  <span className="sr-only">Winner:</span>
                  {game.winnerNames.join(" & ")}
                </span>
              ) : null}
            </p>
          </div>
          {game.topScores.length ? (
            <ol className="flex gap-1.5" aria-label="Final scores">
              {game.topScores.slice(0, 3).map((row) => (
                <li
                  key={`${row.rank}-${row.name}`}
                  className="rounded-lg bg-muted px-2 py-1 text-[12px] tabular-nums"
                  title={row.name}
                >
                  <span className="font-medium">#{row.rank}</span>{" "}
                  <span className="text-muted-foreground">{formatPoints(row.score)}</span>
                </li>
              ))}
            </ol>
          ) : null}
          <Link
            href={`/games/results/${game.sessionId}`}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
          >
            View results <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

const stateLabel: Record<string, string> = {
  LOBBY: "Waiting room",
  QUESTION_ACTIVE: "Question running",
  ANSWER_REVEAL: "Answer revealed",
  LEADERBOARD: "Leaderboard",
};

export function ActiveGamesList({ games }: { games: ActiveGame[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {games.map((game) => (
        <li key={game.sessionId}>
          <Link
            href={game.role === "HOST" ? `/games/host/${game.sessionId}` : `/games/play/${game.sessionId}`}
            target="_blank"
            rel="noopener"
            className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-[var(--play-teal)]"
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--play-teal-soft)] text-[var(--play-teal)]">
              <Radio className="size-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium">{game.quizTitle}</span>
              <span className="block text-[12.5px] text-muted-foreground">
                {stateLabel[game.state] ?? "In progress"} · {game.role === "HOST" ? "You're hosting" : "You're playing"} · {game.code}
              </span>
            </span>
            <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
