"use client";

// What a player's phone shows for the current slide. Used by the live game
// and by the editor's preview.

import { useState } from "react";
import { Check, Clock3, Hourglass, Pause, Pencil, Send, Trophy, Vote, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { AnswerTile, Leaderboard, RingTimer, StagePanel } from "@/components/games/live/ui";
import { PinMap, type MapMarker } from "@/components/games/live/slides/pin-map";
import { PollResults } from "@/components/games/live/slides/poll";
import { Podium } from "@/components/games/live/slides/podium";
import { ImageSlide, TitleSlide, VideoSlide, type StageMedia } from "@/components/games/live/slides/presentation";
import { PuzzleInput, PuzzleOrder, itemName } from "@/components/games/live/slides/puzzle";
import { useCountdown, type GameClock } from "@/components/games/live/use-countdown";
import { readContent, type MapPoint } from "@/lib/games/builder/slides";
import type { ParticipantView } from "@/lib/games/projections";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type StageProps = {
  view: ParticipantView;
  media: StageMedia;
  clock: GameClock;
  /** Sends an answer; resolves to false when the server refused it. */
  onSubmit: (optionIds: string[], pin?: MapPoint) => Promise<boolean>;
  onSecond?: (seconds: number | null, answered: boolean) => void;
};

export function PlayerStage(props: StageProps) {
  const t = useT();
  const { view, media, clock } = props;
  const q = view.question;
  if (q?.type === "LEADERBOARD") return <Podium view={view} />;
  if (view.state === "LEADERBOARD") return <Standings view={view} />;
  if (view.state === "PRESENTING" && q) {
    const Slide = q.type === "TITLE" ? TitleSlide : q.type === "IMAGE" ? ImageSlide : VideoSlide;
    return (
      <>
        <Slide view={view} media={media} clock={clock} />
        {view.timing.pausedAt ? <Paused /> : null}
      </>
    );
  }
  if (view.state === "QUESTION_ACTIVE" && q) return <Answering key={q.sessionQuestionId} {...props} />;
  if (view.state === "ANSWER_REVEAL") return q?.type === "POLL" ? <PollReveal view={view} /> : <Reveal view={view} media={media} />;
  return <Waiting title={t("Wrapping up…")} body={t("Your results are on the way.")} />;
}

function Paused() {
  const t = useT();
  return (
    <p className="inline-flex items-center justify-center gap-1.5 text-[13.5px] text-muted-foreground" role="status">
      <Pause className="size-3.5" aria-hidden /> {t("The host paused the game")}
    </p>
  );
}

function Answering({ view, media, clock, onSubmit }: StageProps) {
  const t = useT();
  const q = view.question!;
  const countdown = useCountdown(view.timing.questionEndsAt, clock);
  const [picked, setPicked] = useState<string[]>([]);
  const [order, setOrder] = useState(() => q.options.map((o) => o.id));
  const [sent, setSent] = useState<string[] | null>(null);
  const [changing, setChanging] = useState(false);
  const [pending, setPending] = useState(false);
  // A map pin can be moved until it is confirmed.
  const [pin, setPin] = useState<MapPoint | null>(null);

  const poll = q.type === "POLL" ? readContent("POLL", q.content) : null;
  const puzzle = q.type === "PUZZLE";
  const map = q.type === "MAP_PIN";
  const myPin = view.me.submittedPin ?? pin;
  const multi = q.type === "MULTIPLE_SELECT" || !!poll?.multiple;
  const submitted = sent ?? view.me.submittedOptionIds;
  const timeUp = countdown !== null && countdown.msLeft === 0;
  const locked = submitted && !(changing && !timeUp);
  const totalMs =
    view.timing.questionStartedAt && view.timing.questionEndsAt
      ? Date.parse(view.timing.questionEndsAt) - Date.parse(view.timing.questionStartedAt)
      : q.timeLimitSeconds * 1000;

  const submit = async (optionIds: string[], at?: MapPoint) => {
    if (locked || pending || (!optionIds.length && !at)) return;
    const before = sent;
    setSent(optionIds); // lock immediately; the server has the final word
    setChanging(false);
    setPending(true);
    if (!(await (at ? onSubmit(optionIds, at) : onSubmit(optionIds)))) setSent(before);
    setPending(false);
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-muted-foreground">
            {q.number ? t("Question {number} of {total}", { number: q.number, total: view.questionCount }) : t("Poll")}
          </p>
          <h2 className="mt-1 text-[21px] font-semibold leading-snug sm:text-[24px]">{q.prompt}</h2>
          {q.description ? <p className="mt-1.5 whitespace-pre-line text-[14.5px] text-muted-foreground">{q.description}</p> : null}
          {multi || puzzle ? (
            <p className="mt-2 inline-flex rounded-full bg-[var(--play-blue-soft)] px-3 py-1 text-[12.5px] font-medium text-[var(--play-blue)]">
              {puzzle ? t("Put these in the right order") : t("Select all that apply")}
            </p>
          ) : null}
        </div>
        {countdown ? <RingTimer msLeft={countdown.msLeft} totalMs={totalMs} size={64} /> : null}
      </div>

      {media.url && !map ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
        <img src={media.url} alt="" className="mx-auto max-h-[28vh] rounded-2xl object-contain" />
      ) : null}

      {locked ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-3xl border border-border bg-card px-6 py-10 text-center" role="status">
          <span className="flex size-14 items-center justify-center rounded-full bg-[var(--play-teal-soft)] text-[var(--play-teal)]">
            <Check className="size-7" aria-hidden />
          </span>
          <p className="text-[19px] font-semibold">{poll ? t("Vote sent") : t("Answer submitted")}</p>
          <p className="text-[14px] text-muted-foreground">
            {map
              ? t("Your pin is in. Waiting for everyone else…")
              : puzzle
              ? t("Your order is in. Waiting for everyone else…")
              : t("You chose {answers}. Waiting for everyone else…", {
                  answers: q.options
                    .filter((o) => submitted.includes(o.id))
                    .map((o) => o.label)
                    .join(", "),
                })}
          </p>
          <p className="text-[13px] text-muted-foreground" aria-live="polite">
            {t("{answered} of {total} answered", { answered: view.answeredCount, total: view.playerCount })}
          </p>
          {map && media.url && myPin ? (
            <PinMap src={media.url} label={q.prompt} className="max-h-[30vh]" markers={[{ ...myPin, kind: "mine", label: t("Your pin") }]} />
          ) : null}
          {poll?.allowChange && !timeUp ? (
            <Button
              variant="outline"
              onClick={() => {
                setPicked(submitted);
                setChanging(true);
              }}
            >
              <Pencil aria-hidden /> {t("Change my vote")}
            </Button>
          ) : null}
        </div>
      ) : timeUp ? (
        <Waiting title={poll ? t("Voting closed") : t("Time's up")} body={poll ? t("Waiting for the results…") : t("Waiting for the answer…")} icon={Clock3} />
      ) : map ? (
        <>
          {media.url ? (
            <PinMap
              src={media.url}
              label={q.prompt}
              className="max-h-[52vh]"
              onPick={pending ? undefined : setPin}
              markers={pin ? [{ ...pin, kind: "mine", label: t("Your pin") }] : []}
            />
          ) : (
            <Waiting title={t("Loading the picture…")} body={t("Hang tight.")} />
          )}
          <p className="text-center text-[13px] text-muted-foreground">
            {pin ? t("Tap again to move your pin.") : t("Tap the picture to place your pin.")}
          </p>
          <Button size="lg" className="w-full" disabled={!pin} loading={pending} onClick={() => pin && void submit([], pin)}>
            {pending ? null : <Send aria-hidden />} {t("Confirm my pin")}
          </Button>
        </>
      ) : puzzle ? (
        <>
          <PuzzleInput items={q.options} order={order} urls={media.optionUrls} onChange={setOrder} disabled={pending} />
          <Button size="lg" className="w-full" loading={pending} onClick={() => void submit(order)}>
            {pending ? null : <Send aria-hidden />} {t("Submit my order")}
          </Button>
        </>
      ) : (
        <>
          <div className={cn("grid flex-1 gap-3", q.options.length > 2 && "sm:grid-cols-2")}>
            {q.options.map((o, i) => {
              const selected = picked.includes(o.id);
              return (
                <AnswerTile
                  key={o.id}
                  as="button"
                  index={i}
                  label={o.label}
                  text={o.text}
                  large
                  state={selected ? "selected" : "idle"}
                  disabled={pending}
                  role={multi ? "checkbox" : undefined}
                  aria-checked={multi ? selected : undefined}
                  onClick={() => {
                    if (!multi) return void submit([o.id]);
                    setPicked((p) => (p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id]));
                  }}
                />
              );
            })}
          </div>
          {multi ? (
            <Button size="lg" className="w-full" disabled={!picked.length} loading={pending} onClick={() => void submit(picked)}>
              {pending ? null : <Send aria-hidden />} {" "}
              {t("Submit")}{" "}
              {picked.length ? (picked.length === 1 ? t("1 answer") : t("{count} answers", { count: picked.length })) : t("answers")}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

function PollReveal({ view }: { view: ParticipantView }) {
  const t = useT();
  const q = view.question!;
  if (!view.reveal) return <Waiting title={t("Counting votes…")} body={t("Hang tight.")} />;
  return (
    <div className="flex flex-col gap-4">
      <StagePanel className="px-6 py-6 text-center">
        <Vote className="mx-auto size-7 text-[var(--play-amber)]" aria-hidden />
        <h2 className="mt-2 text-[21px] font-semibold">{q.prompt}</h2>
        <p className="mt-1 text-[14.5px] text-[var(--play-stage-muted)]" aria-live="polite">
          {view.reveal.answeredCount === 1 ? t("1 person voted") : t("{count} people voted", { count: view.reveal.answeredCount })}
        </p>
      </StagePanel>
      <PollResults options={q.options} votes={view.reveal.distribution} voterCount={view.reveal.answeredCount} mine={view.me.submittedOptionIds ?? []} />
      {view.timing.pausedAt ? <Paused /> : null}
    </div>
  );
}

/** The map with the right spot, its circle and everyone's pins. */
export function RevealedMap({ view, media, className }: { view: Pick<ParticipantView, "question" | "reveal">; media: StageMedia; className?: string }) {
  const t = useT();
  const pin = view.reveal?.pin;
  if (!pin || !media.url) return null;
  // Your own pin is drawn last, over the others.
  const pins: MapMarker[] = [...pin.pins]
    .sort((a, b) => Number(a.isYou) - Number(b.isYou))
    .map((p) => ({ x: p.x, y: p.y, inside: p.inside, kind: p.isYou ? "mine" : "other", label: p.isYou ? t("Your pin") : undefined }));
  return (
    <PinMap
      src={media.url}
      label={view.question?.prompt ?? ""}
      className={className}
      circle={{ target: pin.target, radius: pin.radius }}
      markers={[...pins.filter((m) => m.kind === "other"), { ...pin.target, kind: "target", label: t("Right spot") }, ...pins.filter((m) => m.kind === "mine")]}
    />
  );
}

function Reveal({ view, media }: { view: ParticipantView; media: StageMedia }) {
  const t = useT();
  const q = view.question;
  const result = view.me.lastResult;
  const mine = view.me.submittedOptionIds ?? [];
  if (!q || !view.reveal || !result) return <Waiting title={t("Checking answers…")} body={t("Hang tight.")} />;
  const correct = result.status === "CORRECT";
  return (
    <div className="flex flex-col gap-4">
      <StagePanel className="px-6 py-8 text-center">
        <span
          className={cn(
            "mx-auto flex size-16 items-center justify-center rounded-full",
            correct ? "bg-[var(--play-green)] text-white" : "bg-white/15 text-[var(--play-stage-foreground)]",
          )}
        >
          {correct ? <Check className="size-8" aria-hidden /> : result.status === "UNANSWERED" ? <Clock3 className="size-8" aria-hidden /> : <X className="size-8" aria-hidden />}
        </span>
        <h2 className="mt-4 text-[26px] font-semibold" aria-live="assertive">
          {correct ? t("Correct!") : result.status === "UNANSWERED" ? t("No answer this time") : t("Not quite")}
        </h2>
        <p className="mt-1 text-[15px] text-[var(--play-stage-muted)]">
          {correct ? t("+{points} points", { points: result.points.toLocaleString() }) : t("No points this round")} ·{" "}
          {t("{score} total", { score: view.me.score.toLocaleString() })}
        </p>
        {view.timing.pausedAt ? (
          <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[13px]">
            <Pause className="size-3.5" aria-hidden /> {t("The host paused the game")}
          </p>
        ) : null}
      </StagePanel>
      {q.type === "MAP_PIN" ? (
        <RevealedMap view={view} media={media} className="max-h-[52vh]" />
      ) : q.type === "PUZZLE" ? (
        <>
          <h3 className="text-[15px] font-semibold">{t("The right order")}</h3>
          <PuzzleOrder items={q.options} order={view.reveal.correctOptionIds} urls={media.optionUrls} />
          {mine.length && !correct ? (
            <p className="text-[14px] text-muted-foreground">
              {t("Your order: {items}", {
                items: mine
                  .flatMap((id) => q.options.find((o) => o.id === id) ?? [])
                  .map((o) => itemName(o, t))
                  .join(" → "),
              })}
            </p>
          ) : null}
        </>
      ) : (
        <div className="grid gap-2">
          {q.options.map((o, i) => {
            const isCorrect = view.reveal!.correctOptionIds.includes(o.id);
            const picked = mine.includes(o.id);
            return (
              <AnswerTile
                key={o.id}
                index={i}
                label={o.label}
                text={picked ? t("{text} — your answer", { text: o.text }) : o.text}
                state={isCorrect ? "correct" : picked ? "incorrect" : "dimmed"}
              />
            );
          })}
        </div>
      )}
      {view.reveal.explanation ? (
        <p className="rounded-2xl border border-border bg-card p-4 text-[14.5px] leading-relaxed">
          <span className="font-semibold">{t("Why:")}</span> {view.reveal.explanation}
        </p>
      ) : null}
    </div>
  );
}

function Standings({ view }: { view: ParticipantView }) {
  const t = useT();
  const rows = view.standings ?? [];
  const mine = rows.find((r) => r.isYou);
  const top = rows.slice(0, 5);
  const isLast = (view.question?.index ?? 0) >= view.slideCount - 1;
  return (
    <div className="flex flex-col gap-4">
      <StagePanel className="px-6 py-7 text-center">
        <Trophy className="mx-auto size-8 text-[var(--play-amber)]" aria-hidden />
        <h2 className="mt-2 text-[24px] font-semibold">{isLast ? t("Final standings") : t("Leaderboard")}</h2>
        {mine ? (
          <p className="mt-1 text-[15px] text-[var(--play-stage-muted)]" aria-live="polite">
            {t("You’re #{rank} of {count}", { rank: mine.rank, count: rows.length })}
            {mine.change && mine.change > 0 ? ` · ${t("up {count}", { count: mine.change })}` : ""}
          </p>
        ) : null}
      </StagePanel>
      <Leaderboard rows={top} compact />
      {mine && !top.some((r) => r.isYou) ? (
        <>
          <p className="text-center text-[12px] text-muted-foreground">…</p>
          <Leaderboard rows={[mine]} compact />
        </>
      ) : null}
      {view.timing.pausedAt ? <p className="text-center text-[13px] text-muted-foreground">{t("The host paused the game.")}</p> : null}
    </div>
  );
}

export function Waiting({ title, body, icon: Icon = Hourglass }: { title: string; body: string; icon?: typeof Hourglass }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-border px-6 py-12 text-center" role="status">
      <Icon className="size-8 text-muted-foreground" aria-hidden />
      <p className="text-[18px] font-semibold">{title}</p>
      <p className="text-[14px] text-muted-foreground">{body}</p>
    </div>
  );
}
