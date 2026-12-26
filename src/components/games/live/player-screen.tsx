"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, Clock3, Flame, Globe2, Hourglass, Lock, LogOut, Pause, Pencil, Send, ShieldCheck, Trophy, Users, WifiOff, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { MapPoint } from "@/lib/games/builder/slides";
import type { ParticipantView } from "@/lib/games/projections";
import { cn } from "@/lib/utils";
import { leaveGameSession, renameInGame, submitGameAnswer, takeOverGameHost, updateMyGameAvatar } from "@/server/actions/game-session";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AvatarEditor } from "@/components/games/avatar/avatar-editor";
import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import { QUIZ_LANGUAGES } from "@/lib/games/constants";
import { KeptOut } from "@/components/games/players/kept-out";
import { ChangeName } from "@/components/games/players/name";
import { useSlideMedia } from "@/components/games/live/slide-media";
import { PlayerStage } from "@/components/games/live/slides/player-stage";
import { playCue, unlockAudio } from "@/components/games/live/sounds";
import { useCountdown, useGameSession } from "@/components/games/live/use-game-session";
import { AnswerTile, Leaderboard, LiveAnnouncer, PlayerAvatar, PlayerChip, RingTimer, StagePanel, stageAnnouncement } from "@/components/games/live/ui";
import { useT } from "@/lib/i18n/client";

export function PlayerScreen({ initial }: { initial: ParticipantView }) {
  const t = useT();
  const router = useRouter();
  const { view, refresh, clock, connection, lastError, keptOut } = useGameSession<ParticipantView>(initial);

  useEffect(() => {
    if (view.state === "COMPLETED" || view.state === "CANCELLED") router.replace(`/games/results/${view.sessionId}`);
  }, [view.state, view.sessionId, router]);

  usePlayerSounds(view);
  const media = useSlideMedia(view);
  const countdown = useCountdown(view.state === "QUESTION_ACTIVE" ? view.timing.questionEndsAt : null, clock);
  useTicks(countdown?.seconds ?? null, view.settings.sound && view.settings.countdownSound && !view.me.submittedOptionIds);

  const submit = async (optionIds: string[], pin?: MapPoint) => {
    unlockAudio();
    const result = await submitGameAnswer({ sessionId: view.sessionId, sessionQuestionId: view.question!.sessionQuestionId, optionIds, pin });
    if (result.ok) playCue("submit", view.settings.sound);
    else toast.error(t(result.error));
    await refresh();
    return result.ok;
  };

  if (keptOut) return <KeptOut message={keptOut} />;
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
      ) : (
        <div key={`${view.question?.sessionQuestionId}-${view.state}`} className={cn("flex flex-1 flex-col gap-4", view.settings.animations && "play-slide-in")}>
          <PlayerStage view={view} media={media} clock={clock} onSubmit={submit} />
        </div>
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
          {random || view.me.chosenName ? (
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
        {random ? null : (
          <ChangeName
            current={view.me.name}
            busy={saving}
            onSave={(name) =>
              new Promise((done) =>
                startSaving(async () => {
                  const result = await renameInGame({ sessionId: view.sessionId, name });
                  if (!result.ok) toast.error(t(result.error));
                  else await onChanged();
                  done(result.ok);
                }),
              )
            }
          />
        )}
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
      playCue(status === "CORRECT" ? "correct" : status === "VOTED" ? "submit" : "incorrect", sound);
    last.current = { state: view.state, index };
  }, [view.state, view.question?.index, status, sound, transitionSounds]);
}
