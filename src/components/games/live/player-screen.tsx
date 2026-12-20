"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, Clock3, Flame, Globe2, Hourglass, Lock, LogOut, Pause, Pencil, Send, ShieldCheck, Trophy, Users, WifiOff, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ParticipantView } from "@/lib/games/projections";
import { cn } from "@/lib/utils";
import { leaveGameSession, submitGameAnswer, takeOverGameHost, updateMyGameAvatar } from "@/server/actions/game-session";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AvatarEditor } from "@/components/games/avatar/avatar-editor";
import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import { QUIZ_LANGUAGES } from "@/lib/games/constants";
import { useQuestionImage } from "@/components/games/live/question-image";
import { playCue, unlockAudio } from "@/components/games/live/sounds";
import { useCountdown, useGameSession } from "@/components/games/live/use-game-session";
import { AnswerTile, Leaderboard, LiveAnnouncer, PlayerAvatar, PlayerChip, RingTimer, StagePanel, stageAnnouncement } from "@/components/games/live/ui";
import { useT } from "@/lib/i18n/client";

export function PlayerScreen({ initial }: { initial: ParticipantView }) {
  const t = useT();
  const router = useRouter();
  const { view, refresh, clock, connection, lastError } = useGameSession<ParticipantView>(initial);

  useEffect(() => {
    if (view.state === "COMPLETED" || view.state === "CANCELLED") router.replace(`/games/results/${view.sessionId}`);
  }, [view.state, view.sessionId, router]);

  usePlayerSounds(view);

  return (
    <div className={cn("mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4", view.state === "LOBBY" && "lg:max-w-5xl")}>
      <LiveAnnouncer message={stageAnnouncement(view, t)} />
      {connection === "reconnecting" ? (
        <div role="status" className="flex items-center gap-2 rounded-2xl border border-[var(--play-amber)]/40 bg-[var(--play-amber-soft)] px-4 py-2.5 text-[13.5px]">
          <WifiOff className="size-4 text-[var(--play-amber)]" aria-hidden />
          {t("Reconnecting… your answers and score are safe.")}</div>
      ) : null}
      {lastError && connection !== "reconnecting" ? (
        <p role="status" className="rounded-2xl bg-muted px-4 py-2.5 text-[13.5px]">{t(lastError)}</p>
      ) : null}
      {view.canTakeOverHost ? <TakeOver view={view} onDone={() => router.replace(`/games/host/${view.sessionId}`)} /> : null}

      <MeBar view={view} />

      {view.state === "LOBBY" ? (
        <WaitingRoom view={view} onChanged={refresh} />
      ) : view.state === "QUESTION_ACTIVE" && view.question ? (
        <Question key={view.question.sessionQuestionId} view={view} clock={clock} onSubmitted={refresh} />
      ) : view.state === "ANSWER_REVEAL" ? (
        <Reveal view={view} />
      ) : view.state === "LEADERBOARD" ? (
        <Standings view={view} />
      ) : (
        <Waiting title={t("Wrapping up…")} body={t("Your results are on the way.")} />
      )}
    </div>
  );
}

function MeBar({ view }: { view: ParticipantView }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2.5">
      <PlayerAvatar token={view.me.avatarToken} avatar={view.me.avatar} name={view.me.name} size={36} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold">{view.me.name}</p>
        <p className="truncate text-[12px] text-muted-foreground">{view.quizTitle}</p>
      </div>
      {view.state !== "LOBBY" ? (
        <div className="text-right">
          <p className="text-[15px] font-semibold tabular-nums">{view.me.score.toLocaleString()}</p>
          <p className="flex items-center justify-end gap-1 text-[12px] text-muted-foreground">
            {view.me.streak > 1 ? (
              <>
                <Flame className="size-3 text-[var(--play-coral)]" aria-hidden /> {t("{count} in a row", { count: view.me.streak })}</>
            ) : (
              t("points")
            )}
          </p>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

function WaitingRoom({ view, onChanged }: { view: ParticipantView; onChanged: () => Promise<void> }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [saving, startSaving] = useTransition();
  const language = QUIZ_LANGUAGES.find((l) => l.code === view.settings.language)?.nativeLabel ?? view.settings.language;
  const random = view.settings.nameMode === "RANDOM";
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start">
      <StagePanel className="relative px-6 py-8 text-center sm:py-10">
        <div className="relative mx-auto mb-4 w-fit">
          {view.me.avatar ? (
            <div className="quizora-avatar-idle w-[132px] sm:w-[156px]">
              <QuizAvatar avatar={view.me.avatar} variant="full" title={t("Your character")} className="h-auto w-full" />
            </div>
          ) : (
            <PlayerAvatar token={view.me.avatarToken} name={view.me.name} size={76} />
          )}
          {view.me.avatarEditable ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label={t("Change my character")}
              title={t("Change my character")}
              className="absolute -right-2 bottom-1 flex size-10 items-center justify-center rounded-full bg-[var(--play-coral)] text-white shadow-md transition-transform hover:scale-105 dark:text-[var(--play-stage)]"
            >
              <Pencil className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
        <h1 className="text-[28px] font-semibold">{t("You’re in!")}</h1>
        {view.me.avatar ? (
          <p className="mt-0.5 text-[14px] text-[var(--play-stage-muted)]">{t("Your character is ready.")}</p>
        ) : null}
        <p className="mt-2 text-[15px] text-[var(--play-stage-muted)]">
          {random ? (
            <>
              {t("Your game name is")}{" "}<span className="font-semibold text-[var(--play-stage-foreground)]">{view.me.name}</span>.{" "}
            </>
          ) : null}
          {t("Waiting for {host} to start.", { host: view.hostName })}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2 text-[13px]">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5" aria-live="polite">
            <Users className="size-3.5" aria-hidden />
            {t("{count} / {max} players", { count: view.playerCount, max: view.lobby.maxPlayers })}
          </span>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5">
            <Globe2 className="size-3.5" aria-hidden /> {language}
          </span>
          {view.lobby.locked ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5">
              <Lock className="size-3.5" aria-hidden /> {t("Lobby locked")}
            </span>
          ) : null}
        </div>
        <p className="mt-5 inline-flex items-center gap-2 text-[13px] text-[var(--play-stage-muted)]">
          <Hourglass className="size-3.5" aria-hidden /> {t("Waiting for the host to start…")}
        </p>
      </StagePanel>
      <div className="flex flex-col gap-3">
        <h2 className="text-[13px] font-semibold text-muted-foreground">{t("Players in the room")}</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2" aria-label={t("Players in the room")}>
          {view.players.map((p) => (
            <PlayerChip key={p.participantId} player={p} />
          ))}
        </ul>
        <Button
          variant="ghost"
          className="mx-auto"
          loading={pending}
          onClick={() =>
            start(async () => {
              const result = await leaveGameSession({ sessionId: view.sessionId });
              if (!result.ok) return void toast.error(t(result.error));
              router.replace("/games");
            })
          }
        >
          <LogOut aria-hidden /> {" "}{t("Leave lobby")}</Button>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-w-4xl sm:max-h-[92dvh] sm:overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Change my character")}</DialogTitle>
            <DialogDescription>{t("You can change it until the game starts.")}</DialogDescription>
          </DialogHeader>
          <AvatarEditor
            initial={view.me.avatar}
            allowSave={!random}
            defaultSave={false}
            submitLabel={t("Save character")}
            pending={saving}
            onSubmit={(avatar, save) =>
              startSaving(async () => {
                const result = await updateMyGameAvatar({ sessionId: view.sessionId, avatar, saveAvatar: save });
                if (!result.ok) return void toast.error(t(result.error));
                setEditing(false);
                await onChanged();
              })
            }
            secondary={
              <Button type="button" variant="ghost" size="lg" onClick={() => setEditing(false)}>
                {t("Cancel")}
              </Button>
            }
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Question
// ---------------------------------------------------------------------------

function Question({
  view,
  clock,
  onSubmitted,
}: {
  view: ParticipantView;
  clock: ReturnType<typeof useGameSession>["clock"];
  onSubmitted: () => Promise<void>;
}) {
  const t = useT();
  const q = view.question!;
  const countdown = useCountdown(view.timing.questionEndsAt, clock);
  const imageUrl = useQuestionImage(view);
  const [picked, setPicked] = useState<string[]>([]);
  const [sent, setSent] = useState<string[] | null>(null);
  const [pending, start] = useTransition();
  const locked = view.me.submittedOptionIds ?? sent;
  const multi = q.type === "MULTIPLE_SELECT";
  const timeUp = countdown !== null && countdown.msLeft === 0;
  const totalMs =
    view.timing.questionStartedAt && view.timing.questionEndsAt
      ? Date.parse(view.timing.questionEndsAt) - Date.parse(view.timing.questionStartedAt)
      : q.timeLimitSeconds * 1000;

  useTicks(countdown?.seconds ?? null, view.settings.sound && view.settings.countdownSound && !locked);

  const submit = (optionIds: string[]) => {
    if (locked || pending || !optionIds.length) return;
    unlockAudio();
    setSent(optionIds); // lock immediately; the server has the final word
    start(async () => {
      const result = await submitGameAnswer({ sessionId: view.sessionId, sessionQuestionId: q.sessionQuestionId, optionIds });
      if (!result.ok) {
        setSent(null);
        toast.error(t(result.error));
      } else playCue("submit", view.settings.sound);
      await onSubmitted();
    });
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-muted-foreground">
            {t("Question {number} of {total}", { number: q.index + 1, total: q.total })}
          </p>
          <h2 className="mt-1 text-[21px] font-semibold leading-snug sm:text-[24px]">{q.prompt}</h2>
          {multi ? (
            <p className="mt-2 inline-flex rounded-full bg-[var(--play-blue-soft)] px-3 py-1 text-[12.5px] font-medium text-[var(--play-blue)]">
              {t("Select all that apply")}</p>
          ) : null}
        </div>
        {countdown ? <RingTimer msLeft={countdown.msLeft} totalMs={totalMs} size={64} /> : null}
      </div>

      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
        <img src={imageUrl} alt="" className="mx-auto max-h-[28vh] rounded-2xl object-contain" />
      ) : null}

      {locked ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-3xl border border-border bg-card px-6 py-10 text-center" role="status">
          <span className="flex size-14 items-center justify-center rounded-full bg-[var(--play-teal-soft)] text-[var(--play-teal)]">
            <Check className="size-7" aria-hidden />
          </span>
          <p className="text-[19px] font-semibold">{t("Answer submitted")}</p>
          <p className="text-[14px] text-muted-foreground">
            {t("You chose {answers}. Waiting for everyone else…", { answers: q.options.filter((o) => locked.includes(o.id)).map((o) => o.label).join(", ") })}</p>
          <p className="text-[13px] text-muted-foreground" aria-live="polite">
            {t("{answered} of {total} answered", { answered: view.answeredCount, total: view.playerCount })}</p>
        </div>
      ) : timeUp ? (
        <Waiting title={t("Time's up")} body={t("Waiting for the answer…")} icon={Clock3} />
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
                    if (!multi) return submit([o.id]);
                    setPicked((p) => (p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id]));
                  }}
                />
              );
            })}
          </div>
          {multi ? (
            <Button size="lg" className="w-full" disabled={!picked.length} loading={pending} onClick={() => submit(picked)}>
              {pending ? null : <Send aria-hidden />} {" "}{t("Submit")}{" "}
              {picked.length
                ? picked.length === 1
                  ? t("1 answer")
                  : t("{count} answers", { count: picked.length })
                : t("answers")}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reveal and standings
// ---------------------------------------------------------------------------

function Reveal({ view }: { view: ParticipantView }) {
  const t = useT();
  const q = view.question;
  const result = view.me.lastResult;
  const mine = view.me.submittedOptionIds ?? [];
  if (!q || !view.reveal || !result)
    return <Waiting title={t("Checking answers…")} body={t("Hang tight.")} />;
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
          {correct
            ? t("+{points} points", { points: result.points.toLocaleString() })
            : t("No points this round")}{" "}
          · {t("{score} total", { score: view.me.score.toLocaleString() })}</p>
        {view.timing.pausedAt ? (
          <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[13px]">
            <Pause className="size-3.5" aria-hidden /> {" "}{t("The host paused the game")}</p>
        ) : null}
      </StagePanel>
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
      {view.reveal.explanation ? (
        <p className="rounded-2xl border border-border bg-card p-4 text-[14.5px] leading-relaxed">
          <span className="font-semibold">{t("Why:")}</span>
          {view.reveal.explanation}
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
  const isLast = (view.question?.index ?? 0) >= view.questionCount - 1;
  return (
    <div className="flex flex-col gap-4">
      <StagePanel className="px-6 py-7 text-center">
        <Trophy className="mx-auto size-8 text-[var(--play-amber)]" aria-hidden />
        <h2 className="mt-2 text-[24px] font-semibold">{isLast ? t("Final standings") : t("Leaderboard")}</h2>
        {mine ? (
          <p className="mt-1 text-[15px] text-[var(--play-stage-muted)]" aria-live="polite">
            {t("You’re #{rank} of {count}", { rank: mine.rank, count: rows.length })}
            {mine.change && mine.change > 0
              ? ` · ${t("up {count}", { count: mine.change })}`
              : ""}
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
      {view.timing.pausedAt ? (
        <p className="text-center text-[13px] text-muted-foreground">{t("The host paused the game.")}</p>
      ) : null}
    </div>
  );
}

function Waiting({ title, body, icon: Icon = Hourglass }: { title: string; body: string; icon?: typeof Hourglass }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-3xl border border-dashed border-border px-6 py-12 text-center" role="status">
      <Icon className="size-8 text-muted-foreground" aria-hidden />
      <p className="text-[18px] font-semibold">{title}</p>
      <p className="text-[14px] text-muted-foreground">{body}</p>
    </div>
  );
}

function TakeOver({ view, onDone }: { view: ParticipantView; onDone: () => void }) {
  const t = useT();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/60 px-4 py-2.5 text-[13.5px]">
      <span className="flex items-center gap-2">
        <ShieldCheck className="size-4" aria-hidden /> {t("{name} seems to be away.", { name: view.hostName })}</span>
      <Button
        size="sm"
        variant="outline"
        loading={pending}
        onClick={() =>
          start(async () => {
            const result = await takeOverGameHost({ sessionId: view.sessionId });
            if (!result.ok) return void toast.error(t(result.error));
            onDone();
          })
        }
      >
        {t("Take over hosting")}</Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sounds
// ---------------------------------------------------------------------------

function useTicks(seconds: number | null, enabled: boolean) {
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (seconds !== null && seconds !== last.current && seconds > 0 && seconds <= 5) playCue("tick", enabled);
    last.current = seconds;
  }, [seconds, enabled]);
}

function usePlayerSounds(view: ParticipantView) {
  const last = useRef({ state: view.state, index: view.question?.index ?? -1 });
  const { sound, transitionSounds } = view.settings;
  const status = view.me.lastResult?.status;
  useEffect(() => {
    const prev = last.current;
    const index = view.question?.index ?? -1;
    if (view.state === "QUESTION_ACTIVE" && (prev.state !== "QUESTION_ACTIVE" || index !== prev.index))
      playCue("start", sound && transitionSounds);
    else if (view.state === "ANSWER_REVEAL" && prev.state !== "ANSWER_REVEAL")
      playCue(status === "CORRECT" ? "correct" : "incorrect", sound);
    last.current = { state: view.state, index };
  }, [view.state, view.question?.index, status, sound, transitionSounds]);
}
