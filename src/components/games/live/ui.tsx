"use client";

// Shared pieces of the live game: avatar badges, answer tiles, the ring timer,
// player lists and the leaderboard. Answers always carry a letter and states
// always carry an icon or a word — colour is never the only signal.

import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import type { AvatarConfig } from "@/lib/games/avatar";
import { ArrowDown, ArrowUp, Check, Flame, Minus, WifiOff, X } from "lucide-react";

import { SLIDE_FACTS, type SlideType } from "@/lib/games/builder/slides";
import type { AccentColor } from "@/lib/games/constants";
import type { PlayerCard, StandingRow } from "@/lib/games/projections";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";
import { interpolate } from "@/lib/i18n/translate";
import type { Translator } from "@/lib/i18n/types";

export const ANSWER_ACCENTS: readonly AccentColor[] = ["coral", "teal", "amber", "blue", "violet", "green"];
export const answerAccent = (index: number): AccentColor => ANSWER_ACCENTS[index % ANSWER_ACCENTS.length];

// ---------------------------------------------------------------------------
// Avatar badges (original abstract shapes, no emoji or third-party art)
// ---------------------------------------------------------------------------

const SHAPES: Record<string, React.ReactNode> = {
  spark: <path d="M12 3l1.8 5.6L19.5 10l-5.7 1.5L12 17l-1.8-5.5L4.5 10l5.7-1.4z" />,
  wave: <path d="M3 13c2.2-3 4.3-3 6.5 0s4.3 3 6.5 0 3.5-2.4 5-1.2V17H3z" />,
  leaf: <path d="M5 18C5 9 11 5 19 5c0 8-4 14-13 14zm1-1c3-4 6-7 10-9" />,
  star: <path d="M12 3.5l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.5l-5.2 2.9L8 13.6l-4.4-4 5.9-.7z" />,
  moon: <path d="M15.5 4.5A8 8 0 1 0 19.5 16a6.5 6.5 0 0 1-4-11.5z" />,
  drop: <path d="M12 3.5c3.5 4.4 6 7.7 6 10.6A6 6 0 0 1 6 14.1c0-2.9 2.5-6.2 6-10.6z" />,
  bolt: <path d="M13.5 3L5.5 13.5h5L9.5 21l9-11.5h-5.2z" />,
  petal: <path d="M12 4c3 2.5 3 6 0 8-3-2-3-5.5 0-8zm0 16c-3-2.5-3-6 0-8 3 2 3 5.5 0 8zM4 12c2.5-3 6-3 8 0-2 3-5.5 3-8 0zm16 0c-2.5 3-6 3-8 0 2-3 5.5-3 8 0z" />,
};

export function PlayerAvatar({
  token,
  avatar,
  imageUrl,
  name,
  size = 40,
  className,
}: {
  token: string;
  /** The player's Quizora character; wins over the photo and the badge. */
  avatar?: AvatarConfig | null;
  imageUrl?: string | null;
  name: string;
  size?: number;
  className?: string;
}) {
  const [shape, color] = token.split("-");
  if (avatar)
    return (
      <span
        data-accent={color ?? "teal"}
        title={name}
        className={cn("flex shrink-0 items-end justify-center overflow-hidden rounded-full bg-[var(--pa-soft)]", className)}
        style={{ width: size, height: size }}
      >
        <QuizAvatar avatar={avatar} variant="bust" size={size} />
      </span>
    );
  if (imageUrl)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- member avatars come from the auth provider
      <img
        src={imageUrl}
        alt=""
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        className={cn("shrink-0 rounded-full object-cover", className)}
        style={{ width: size, height: size }}
      />
    );
  return (
    <span
      data-accent={color ?? "teal"}
      aria-hidden
      title={name}
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-[var(--pa-soft)] text-[var(--pa)]", className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill="currentColor" stroke="currentColor" strokeWidth={shape === "leaf" ? 1.4 : 0} strokeLinecap="round">
        {SHAPES[shape] ?? SHAPES.spark}
      </svg>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Ring timer
// ---------------------------------------------------------------------------

export function RingTimer({
  msLeft,
  totalMs,
  size = 72,
  className,
}: {
  msLeft: number;
  totalMs: number;
  size?: number;
  className?: string;
}) {
  const t = useT();
  const seconds = Math.ceil(msLeft / 1000);
  const fraction = totalMs > 0 ? Math.min(1, Math.max(0, msLeft / totalMs)) : 0;
  const r = 44;
  const circumference = 2 * Math.PI * r;
  const urgent = seconds <= 5;
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" className="stroke-current opacity-15" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - fraction)}
          className={cn("transition-[stroke-dashoffset] duration-300 ease-linear", urgent ? "stroke-[var(--play-coral)]" : "stroke-[var(--play-amber)]")}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-semibold tabular-nums" style={{ fontSize: size * 0.34 }}>
        {seconds}
      </span>
      <span className="sr-only" aria-live={urgent ? "assertive" : "off"}>
        {t("{seconds} seconds left", { seconds })}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Answer tiles
// ---------------------------------------------------------------------------

export type TileState = "idle" | "selected" | "correct" | "incorrect" | "dimmed";

export function AnswerTile({
  label,
  text,
  index,
  state = "idle",
  count,
  share,
  large = false,
  as = "div",
  className,
  ...props
}: {
  label: string;
  text: string;
  index: number;
  state?: TileState;
  /** Distribution count shown on reveal. */
  count?: number;
  /** Percentage of answers, shown with the count. */
  share?: number;
  large?: boolean;
  as?: "div" | "button";
  className?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const t = useT();
  const classes = cn(
        "group relative flex w-full items-center gap-3 rounded-2xl border-2 text-left transition-[transform,background-color,border-color,opacity] duration-150",
        large ? "min-h-[88px] p-4 sm:min-h-[104px] sm:p-5" : "min-h-14 p-3",
        "border-transparent bg-[var(--pa-soft)]",
        as === "button" && "cursor-pointer hover:border-[var(--pa)] active:scale-[0.99] disabled:cursor-default disabled:active:scale-100",
        state === "selected" && "border-[var(--pa)] ring-2 ring-[var(--pa)]/30",
        state === "correct" && "border-[var(--play-green)] bg-[var(--play-green-soft)]",
        state === "incorrect" && "border-[var(--play-coral)]/60",
        state === "dimmed" && "opacity-45",
        className,
      );
  const content = (
    <>
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-xl bg-[var(--pa)] font-semibold text-white dark:text-[#141c29]",
          large ? "size-11 text-lg" : "size-8 text-sm",
        )}
        aria-hidden
      >
        {label}
      </span>
      <span className={cn("min-w-0 flex-1 font-medium", large ? "text-[17px] sm:text-[20px]" : "text-[15px]")}>
        <span className="sr-only">{t("Answer {label}", { label })}: </span>
        {text}
      </span>
      {typeof count === "number" ? (
        <span className="shrink-0 rounded-full bg-background/70 px-2.5 py-0.5 text-[13px] font-semibold tabular-nums">
          {share === undefined ? null : `${share}% · `}
          {count}
          <span className="sr-only"> {count === 1 ? t("player") : t("players")}</span>
        </span>
      ) : null}
      {state === "correct" ? (
        <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold text-[var(--play-green)]">
          <Check className="size-4" aria-hidden /> {" "}{t("Correct")}</span>
      ) : state === "incorrect" ? (
        <X className="size-5 shrink-0 text-[var(--play-coral)]" aria-label={t("Incorrect")} />
      ) : state === "selected" ? (
        <Check className="size-5 shrink-0 text-[var(--pa)]" aria-label={t("Selected")} />
      ) : null}
    </>
  );
  return as === "button" ? (
    <button type="button" data-accent={answerAccent(index)} className={classes} {...props}>
      {content}
    </button>
  ) : (
    <div data-accent={answerAccent(index)} className={classes}>
      {content}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Players and standings
// ---------------------------------------------------------------------------

export function PlayerChip({ player, subtitle }: { player: PlayerCard; subtitle?: string }) {
  const t = useT();
  const away = player.status === "DISCONNECTED";
  return (
    <li className={cn("flex items-center gap-3 rounded-2xl border border-border bg-card p-2.5 pr-3", away && "opacity-70")}>
      <span className="relative">
        <PlayerAvatar token={player.avatarToken} avatar={player.avatar} imageUrl={player.avatarPath} name={player.name} size={38} />
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-card",
            away ? "bg-muted-foreground" : "bg-[var(--play-green)]",
          )}
          aria-hidden
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">
          {player.name}
          {player.isYou ? <span className="text-muted-foreground"> {t("(you)")}</span> : null}
        </span>
        <span className="flex items-center gap-1 text-[12px] text-muted-foreground">
          {away ? (
            <>
              <WifiOff className="size-3" aria-hidden /> {" "}{t("Reconnecting…")}</>
          ) : (
            (subtitle ?? t("Ready"))
          )}
        </span>
      </span>
    </li>
  );
}

export function RankChange({ change }: { change: number | null }) {
  const t = useT();
  if (change === null || change === 0)
    return (
      <span className="inline-flex w-8 items-center justify-center text-muted-foreground" title={t("No change")}>
        <Minus className="size-3.5" aria-hidden />
        <span className="sr-only">{t("No change")}</span>
      </span>
    );
  const up = change > 0;
  return (
    <span
      className={cn("inline-flex w-8 items-center justify-center gap-0.5 text-[12px] font-semibold", up ? "text-[var(--play-green)]" : "text-[var(--play-coral)]")}
    >
      {up ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden />}
      {Math.abs(change)}
      <span className="sr-only">{up ? t("places up") : t("places down")}</span>
    </span>
  );
}

export function Leaderboard({ rows, limit, compact = false }: { rows: StandingRow[]; limit?: number; compact?: boolean }) {
  const t = useT();
  const shown = limit ? rows.slice(0, limit) : rows;
  if (!shown.length) return <p className="py-6 text-center text-sm text-muted-foreground">{t("No scores yet.")}</p>;
  return (
    <ol className="space-y-2" aria-label={t("Leaderboard")}>
      {shown.map((row) => (
        <li
          key={row.participantId}
          className={cn(
            "flex items-center gap-3 rounded-2xl border bg-card px-3",
            compact ? "py-2" : "py-2.5 sm:px-4 sm:py-3",
            row.isYou ? "border-[var(--play-amber)] ring-1 ring-[var(--play-amber)]/40" : "border-border",
            row.rank === 1 && !row.isYou && "border-[var(--play-amber)]/50",
          )}
        >
          <span className={cn("w-8 text-center font-semibold tabular-nums", row.rank === 1 ? "text-[var(--play-amber)]" : "text-muted-foreground")}>
            {row.rank}
            {row.tied ? <span className="sr-only"> {t("(tied)")}</span> : null}
          </span>
          <RankChange change={row.change} />
          <PlayerAvatar token={row.avatarToken} avatar={row.avatar} imageUrl={row.avatarPath} name={row.name} size={compact ? 30 : 36} />
          <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">
            {row.name}
            {row.isYou ? <span className="text-muted-foreground"> {t("(you)")}</span> : null}
          </span>
          {!compact ? (
            <span className="hidden items-center gap-3 text-[12.5px] text-muted-foreground sm:flex">
              <span title={t("Correct answers")}>
                <Check className="mr-0.5 inline size-3.5" aria-hidden />
                {row.correctCount}
                <span className="sr-only"> {t("correct")}</span>
              </span>
              <span title={t("Current streak")}>
                <Flame className="mr-0.5 inline size-3.5" aria-hidden />
                {row.streak}
                <span className="sr-only"> {t("streak")}</span>
              </span>
            </span>
          ) : null}
          <span className="min-w-[4.5rem] text-right font-semibold tabular-nums">{row.score.toLocaleString()}</span>
        </li>
      ))}
    </ol>
  );
}

/** Original stage card used for the presentation-style panels. */
export function StagePanel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("play-stage relative overflow-hidden rounded-3xl text-[var(--play-stage-foreground)]", className)}>
      <div className="play-stage-texture pointer-events-none absolute inset-0 opacity-50" aria-hidden />
      <div className="relative">{children}</div>
    </section>
  );
}

/**
 * One persistent, visually hidden live region per game screen. Screens
 * replace whole panels between stages, which screen readers don't announce;
 * this region keeps existing and only its text changes.
 */
const passthrough: Translator = (key, vars) => interpolate(key, vars);

export function stageAnnouncement(
  view: {
    state: string;
    questionCount: number;
    question: { index: number; number?: number | null; type?: SlideType; prompt: string } | null;
    timing: { pausedAt: string | null };
  },
  t: Translator = passthrough,
): string {
  if (view.timing.pausedAt) return t("The game is paused.");
  switch (view.state) {
    case "LOBBY":
      return t("Waiting room. The game hasn't started yet.");
    case "QUESTION_ACTIVE":
      if (view.question?.type === "POLL") return t("Poll: {prompt}", { prompt: view.question.prompt });
      return view.question
        ? t("Question {number} of {total}: {prompt}", {
            number: view.question.number ?? view.question.index + 1,
            total: view.questionCount,
            prompt: view.question.prompt,
          })
        : "";
    case "PRESENTING":
      return view.question?.prompt || (view.question?.type ? t(SLIDE_FACTS[view.question.type].label) : "");
    case "ANSWER_REVEAL":
      return view.question?.type === "POLL" ? t("The poll results are in.") : t("Answer revealed.");
    case "LEADERBOARD":
      return t("Leaderboard.");
    case "COMPLETED":
      return t("The game is over. Opening the results.");
    case "CANCELLED":
      return t("The game was closed.");
    default:
      return "";
  }
}

export function LiveAnnouncer({ message }: { message: string }) {
  return (
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {message}
    </p>
  );
}
