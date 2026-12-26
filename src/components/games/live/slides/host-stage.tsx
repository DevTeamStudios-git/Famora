"use client";

// What the host's screen shows for the current slide. Used by the live game
// and by the editor's preview, which feeds it a made-up view.

import { Lock, Trophy } from "lucide-react";

import { AnswerTile, Leaderboard, RingTimer, StagePanel } from "@/components/games/live/ui";
import { PollResults } from "@/components/games/live/slides/poll";
import { Podium } from "@/components/games/live/slides/podium";
import { ImageSlide, TitleSlide, VideoSlide, type StageMedia } from "@/components/games/live/slides/presentation";
import { RevealedMap } from "@/components/games/live/slides/player-stage";
import { PuzzleOrder } from "@/components/games/live/slides/puzzle";
import { useCountdown, type GameClock } from "@/components/games/live/use-countdown";
import { readContent } from "@/lib/games/builder/slides";
import type { HostView } from "@/lib/games/projections";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/** The last slide of the game (or a final ranking after it). */
export const isLastSlide = (view: Pick<HostView, "question" | "slideCount">) => (view.question?.index ?? 0) >= view.slideCount - 1;

export function HostStage({
  view,
  media,
  clock,
  presentation,
  onVideoEnded,
}: {
  view: HostView;
  media: StageMedia;
  clock: GameClock;
  /** The larger layout for a TV or projector. */
  presentation: boolean;
  onVideoEnded?: () => void;
}) {
  const t = useT();
  const q = view.question;
  const countdown = useCountdown(view.state === "QUESTION_ACTIVE" ? view.timing.questionEndsAt : null, clock);
  const totalMs =
    view.timing.questionStartedAt && view.timing.questionEndsAt
      ? Date.parse(view.timing.questionEndsAt) - Date.parse(view.timing.questionStartedAt)
      : 0;

  if (!q) return null;
  if (q.type === "LEADERBOARD") return <Podium view={view} big />;
  if (view.state === "LEADERBOARD")
    return (
      <StagePanel className="flex-1 p-5 sm:p-8">
        <div className="mb-5 flex items-center gap-3">
          <Trophy className="size-7 text-[var(--play-amber)]" aria-hidden />
          <h2 className={cn("font-semibold", presentation ? "text-[34px]" : "text-[24px]")}>{isLastSlide(view) ? t("Final standings") : t("Leaderboard")}</h2>
        </div>
        <div className="text-foreground">
          <Leaderboard rows={view.standings ?? []} limit={presentation ? 8 : 10} />
        </div>
      </StagePanel>
    );
  if (q.type === "TITLE") return <TitleSlide view={view} media={media} clock={clock} big />;
  if (q.type === "IMAGE") return <ImageSlide view={view} media={media} clock={clock} big />;
  if (q.type === "VIDEO") return <VideoSlide view={view} media={media} clock={clock} big onEnded={onVideoEnded} />;

  const poll = q.type === "POLL" ? readContent("POLL", q.content) : null;
  const reveal = view.reveal;
  const closed = view.state === "QUESTION_ACTIVE" && countdown !== null && countdown.msLeft === 0;
  const map = q.type === "MAP_PIN";
  const hint = map
    ? reveal ? null : t("Place your pin on your own screen")
    : q.type === "PUZZLE"
      ? t("Put these in the right order")
      : q.type === "MULTIPLE_SELECT" || poll?.multiple
        ? t("Select all that apply")
        : poll
          ? t("Your opinion counts. No points here.")
          : null;
  return (
    <>
      <StagePanel className="p-5 sm:p-8">
        <div className="flex items-start gap-5">
          <h2 className={cn("min-w-0 flex-1 font-semibold leading-tight", presentation ? "text-[30px] sm:text-[44px]" : "text-[22px] sm:text-[30px]")}>{q.prompt}</h2>
          {closed ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[14px]">
              <Lock className="size-4" aria-hidden /> {poll ? t("Voting closed") : t("Time's up")}
            </span>
          ) : countdown ? (
            <RingTimer msLeft={countdown.msLeft} totalMs={totalMs} size={presentation ? 108 : 80} />
          ) : null}
        </div>
        {q.description ? <p className="mt-2 max-w-4xl whitespace-pre-line text-[16px] text-[var(--play-stage-muted)] sm:text-[18px]">{q.description}</p> : null}
        {hint ? <p className="mt-2 inline-flex rounded-full bg-white/10 px-3 py-1 text-[13px]">{hint}</p> : null}
        {map && reveal?.pin ? (
          <div className="mt-5">
            <RevealedMap view={view} media={media} className="max-h-[52vh]" />
          </div>
        ) : media.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
          <img src={media.url} alt="" className="mx-auto mt-5 max-h-[34vh] rounded-2xl object-contain" />
        ) : null}
        {reveal?.explanation ? (
          <p className="mt-5 rounded-2xl bg-white/10 p-4 text-[15px] leading-relaxed">
            <span className="font-semibold">{t("Why:")}</span> {reveal.explanation}
          </p>
        ) : null}
      </StagePanel>

      {map ? null : poll && (reveal || view.liveVotes) ? (
        <PollResults
          options={q.options}
          votes={reveal?.distribution ?? view.liveVotes ?? {}}
          voterCount={view.answeredCount}
          voters={reveal?.voters}
          big
        />
      ) : q.type === "PUZZLE" ? (
        <PuzzleOrder
          items={q.options}
          order={reveal ? reveal.correctOptionIds : q.options.map((o) => o.id)}
          answer={reveal ? reveal.correctOptionIds : undefined}
          urls={media.optionUrls}
          columns
        />
      ) : (
        <div className={cn("grid gap-3", q.options.length > 2 ? "sm:grid-cols-2" : "")}>
          {q.options.map((o, i) => (
            <AnswerTile
              key={o.id}
              index={i}
              label={o.label}
              text={o.text}
              large
              state={reveal ? (reveal.correctOptionIds.includes(o.id) ? "correct" : "dimmed") : "idle"}
              count={reveal ? (reveal.distribution[o.id] ?? 0) : undefined}
              share={reveal && q.type === "TRUE_FALSE" && reveal.answeredCount ? Math.round(((reveal.distribution[o.id] ?? 0) / reveal.answeredCount) * 100) : undefined}
            />
          ))}
        </div>
      )}

      {reveal ? (
        <p className="text-center text-[14px] text-muted-foreground" aria-live="polite">
          {reveal.answeredCount === 0
            ? t("Nobody answered this one.")
            : poll
              ? reveal.answeredCount === 1
                ? t("1 person voted")
                : t("{count} people voted", { count: reveal.answeredCount })
              : reveal.answeredCount === 1
                ? t("{correct} of 1 answer correct", { correct: reveal.correctCount })
                : t("{correct} of {total} answers correct", { correct: reveal.correctCount, total: reveal.answeredCount })}{" "}
          {reveal.answeredCount > 0 && view.playerCount > reveal.answeredCount
            ? t("· {count} didn't answer", { count: view.playerCount - reveal.answeredCount })
            : ""}
        </p>
      ) : null}
    </>
  );
}
