import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { SectionHeader } from "@/components/core/page-header";
import { HistoryList, Leaderboard } from "@/components/games/hub/history";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { GAME_NAMES } from "@/lib/games/game-catalog";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";
import { GameError } from "@/server/games/access";
import { getGameHistory } from "@/server/queries/game-history";

export async function generateMetadata() {
  const t = await getT();
  return { title: `${t("History and leaderboard")} · ${t("Playroom")}` };
}

const LINK = "inline-flex h-12 items-center rounded-xl border border-border px-5 text-sm font-medium hover:bg-muted";

export default async function HistoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getT();
  const { game, before } = await searchParams;
  const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);
  let history;
  try {
    history = await getGameHistory({ game: one(game), before: one(before) });
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const href = (key: string | null, older?: number) => {
    const query = new URLSearchParams({ ...(key ? { game: key } : {}), ...(older ? { before: String(older) } : {}) }).toString();
    return query ? `/games/history?${query}` : "/games/history";
  };
  return (
    <div className="space-y-6">
      <Link href="/games" className="inline-flex h-12 items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {t("Back to Playroom")}
      </Link>
      <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{t("History and leaderboard")}</h1>
      <nav aria-label={t("Filter by game")} className="flex flex-wrap gap-2">
        {[null, ...history.games].map((key) => (
          <Link
            key={key ?? "ALL"}
            href={href(key)}
            aria-current={history.game === key ? "page" : undefined}
            className={cn(
              "inline-flex h-12 items-center rounded-xl border px-4 text-sm font-medium",
              history.game === key ? "border-[var(--play-teal)] bg-[var(--play-teal-soft)]" : "border-border hover:bg-muted",
            )}
          >
            {key ? t(GAME_NAMES[key]) : t("All games")}
          </Link>
        ))}
      </nav>
      <div className={cn("grid gap-8", history.leaderboard && "lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start")}>
        {history.leaderboard ? (
          <section className="space-y-3 lg:order-2" aria-labelledby="leaderboard">
            <SectionHeader id="leaderboard" title={t("Leaderboard")} />
            <Leaderboard rows={history.leaderboard} />
          </section>
        ) : null}
        <section className="min-w-0 space-y-3" aria-labelledby="history">
          <SectionHeader id="history" title={t("Finished games")} />
          <HistoryList games={history.items} />
          <div className="flex flex-wrap gap-2">
            {history.leaderboard ? null : <Link href={href(history.game)} className={LINK}>{t("Newest games")}</Link>}
            {history.nextBefore ? <Link href={href(history.game, history.nextBefore)} className={LINK}>{t("Older games")}</Link> : null}
          </div>
        </section>
      </div>
    </div>
  );
}
