"use client";

// The final leaderboard: three ledges of a mountain rather than blocks in a
// row, so first place is a summit. Places not revealed yet never reach the
// browser; their ledge just stays empty.

import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import { Leaderboard, PlayerAvatar } from "@/components/games/live/ui";
import { SlideSurface } from "@/components/games/live/slides/presentation";
import { QuizoraMark } from "@/components/games/visuals";
import { PODIUM_DONE, readContent } from "@/lib/games/builder/slides";
import type { ParticipantView, SessionView, StandingRow } from "@/lib/games/projections";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const LEDGES = [
  { rank: 2, height: "h-24 sm:h-[min(8rem,12vh)]", accent: "teal" },
  { rank: 1, height: "h-36 sm:h-[min(12rem,19vh)]", accent: "amber" },
  { rank: 3, height: "h-16 sm:h-[min(5rem,7vh)]", accent: "coral" },
] as const;

function Ledge({ rank, rows, height, accent }: { rank: number; rows: StandingRow[]; height: string; accent: string }) {
  const t = useT();
  return (
    <li className="flex min-w-0 flex-1 flex-col items-center justify-end" style={{ order: LEDGES.findIndex((l) => l.rank === rank) }}>
      <div className="flex max-w-full flex-wrap items-end justify-center gap-1">
        {rows.slice(0, 3).map((row) => (
          <div key={row.participantId} className="quizora-avatar-pop flex min-w-0 max-w-full flex-col items-center">
            {row.avatar ? (
              <QuizAvatar avatar={row.avatar} variant="full" className={cn("w-auto", rows.length > 1 ? "h-[min(6rem,13vh)]" : rank === 1 ? "h-[min(11rem,21vh)]" : "h-[min(8.5rem,16vh)]")} />
            ) : (
              <PlayerAvatar token={row.avatarToken} imageUrl={row.avatarPath} name={row.name} size={64} className="mb-2" />
            )}
            <p className="max-w-full truncate text-[14px] font-semibold sm:text-[18px]">
              {row.name}
            </p>
            <p className="text-[13px] tabular-nums opacity-80 sm:text-[15px]">{t("{points} points", { points: row.score.toLocaleString() })}</p>
          </div>
        ))}
        {rows.length > 3 ? <p className="text-[13px] opacity-80">{t("and {count} more", { count: rows.length - 3 })}</p> : null}
      </div>
      <div
        data-accent={accent}
        className={cn("mt-2 flex w-full items-start justify-center bg-[var(--pa)] pt-2 text-white dark:text-[#141c29]", height)}
        style={{ clipPath: "polygon(9% 0, 91% 0, 100% 100%, 0 100%)" }}
      >
        <span className="text-[26px] font-bold tabular-nums sm:text-[40px]">
          <span className="sr-only">{t("Place")} </span>
          {rank}
        </span>
      </div>
    </li>
  );
}

const CONFETTI = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 53) % 24) / 10,
  accent: ["coral", "teal", "amber", "blue", "violet", "green"][i % 6],
  turn: (i * 47) % 360,
}));

function Confetti() {
  return (
    <div className="play-confetti pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {CONFETTI.map((p, i) => (
        <span key={i} data-accent={p.accent} style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, rotate: `${p.turn}deg` }} className="absolute -top-4 h-3 w-1.5 rounded-sm bg-[var(--pa)]" />
      ))}
    </div>
  );
}

export function Podium({ view, big }: { view: SessionView; big?: boolean }) {
  const t = useT();
  const q = view.question!;
  const c = readContent("LEADERBOARD", q.content);
  const rows = view.standings ?? [];
  const step = view.slideState.podiumStep ?? PODIUM_DONE;
  const done = step >= PODIUM_DONE;
  const winnersShown = rows.some((r) => r.rank === 1);
  const me = view.role === "PARTICIPANT" ? (view as ParticipantView).me : null;
  const mine = rows.find((r) => r.isYou);
  const rest = rows.filter((r) => r.rank > 3);
  const list = c.size === 0 ? rest : rest.slice(0, Math.max(0, c.size - 3));
  return (
    <div className="flex flex-1 flex-col gap-4">
      <SlideSurface background="stage" className={cn("px-3 sm:px-10", big ? "pt-[min(1.5rem,2.5vh)]" : "pt-6")}>
        {winnersShown && c.confetti && view.settings.animations ? <Confetti /> : null}
        <div className="relative text-center">
          {me ? null : <QuizoraMark className="mx-auto mb-2 justify-center" />}
          <p className="text-[14px] opacity-75">{view.quizTitle}</p>
          <h2 className={cn("font-bold", big ? "text-[clamp(26px,5vh,44px)]" : "text-[25px]")}>{q.prompt || t("Final standings")}</h2>
          {q.description ? <p className="mx-auto mt-1 max-w-2xl text-[15px] opacity-80">{q.description}</p> : null}
          <p className="mt-2 min-h-6 text-[15px] font-medium" aria-live="polite">
            {mine
              ? t("You’re #{rank} of {count}", { rank: mine.rank, count: view.playerCount })
              : me && !done
                ? t("Will you be on the podium?")
                : ""}
          </p>
        </div>
        <ol className="relative mx-auto mt-4 flex w-full max-w-3xl flex-1 items-end justify-center gap-1 sm:gap-3" aria-label={t("Podium")}>
          {[1, 2, 3].map((rank) => {
            const ledge = LEDGES.find((l) => l.rank === rank)!;
            return <Ledge key={rank} rank={rank} rows={rows.filter((r) => r.rank === rank)} height={ledge.height} accent={ledge.accent} />;
          })}
        </ol>
      </SlideSurface>
      {done && list.length ? <Leaderboard rows={list} compact={!big} /> : null}
      {done && mine && mine.rank > 3 && !list.some((r) => r.isYou) ? <Leaderboard rows={[mine]} compact /> : null}
    </div>
  );
}
