"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Dices,
  EyeOff,
  Expand,
  Globe2,
  Pause,
  Play,
  Power,
  Settings2,
  ShieldCheck,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Timer,
  Trophy,
  Users,
  Eye,
  Shrink,
  WifiOff,
  Lock,
  LockOpen,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatJoinCode } from "@/lib/games/codes";
import { QUIZ_LANGUAGES } from "@/lib/games/constants";
import type { HostView } from "@/lib/games/projections";
import { cn } from "@/lib/utils";
import {
  hostGameAction,
  hostSlideAction,
  removeGamePlayer,
  rerollGameNamesAction,
  restoreGamePlayer,
  setLobbyLock,
  takeOverGameHost,
} from "@/server/actions/game-session";
import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import type { PlayerCard } from "@/lib/games/projections";
import { ManagePlayers } from "@/components/games/players/manage-players";
import { JoinQr } from "@/components/games/live/join-qr";
import { SettingsPanel } from "@/components/games/live/settings-panel";
import { playCue, unlockAudio } from "@/components/games/live/sounds";
import { useSlideMedia } from "@/components/games/live/slide-media";
import { HostStage, isLastSlide } from "@/components/games/live/slides/host-stage";
import { PODIUM_DONE, SLIDE_FACTS, isPresentation, readContent, type SlideAction } from "@/lib/games/builder/slides";
import { useCountdown, useGameSession } from "@/components/games/live/use-game-session";
import { LiveAnnouncer, PlayerAvatar, PlayerChip, StagePanel, stageAnnouncement } from "@/components/games/live/ui";
import { useT } from "@/lib/i18n/client";

type HostAction = "START" | "CLOSE" | "REVEAL" | "NEXT" | "PREVIOUS" | "PAUSE" | "RESUME" | "END" | "CANCEL";

export function HostScreen({ initial, origin }: { initial: HostView; origin: string }) {
  const t = useT();
  const router = useRouter();
  const { view, accept, clock, connection, lastError } = useGameSession<HostView>(initial);
  const [pending, start] = useTransition();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | "CANCEL" | "END">(null);
  const presentation = view.settings.displayMode === "PRESENTATION";
  const canControl = view.isHost;

  const act = (action: HostAction) =>
    start(async () => {
      unlockAudio();
      const result = await hostGameAction({ sessionId: view.sessionId, action, expectedVersion: view.stateVersion });
      setConfirm(null);
      if (!result.ok) return void toast.error(t(result.error));
      accept(result.data);
    });

  const slideAct = (action: SlideAction) =>
    start(async () => {
      unlockAudio();
      if (!view.question) return;
      const result = await hostSlideAction({ sessionId: view.sessionId, slideId: view.question.sessionQuestionId, action });
      if (!result.ok) return void toast.error(t(result.error));
      accept(result.data);
    });

  // Finished or closed games move to the results screen.
  useEffect(() => {
    if (view.state === "COMPLETED" || view.state === "CANCELLED") router.replace(`/games/results/${view.sessionId}`);
  }, [view.state, view.sessionId, router]);

  useStateSounds(view);

  return (
    <div className={cn("mx-auto flex w-full flex-1 flex-col gap-5", presentation ? "max-w-[1500px]" : "max-w-6xl")}>
      <LiveAnnouncer message={stageAnnouncement(view, t)} />
      {connection === "reconnecting" ? <ReconnectBanner /> : null}
      {lastError && connection !== "reconnecting" ? (
        <p role="status" className="rounded-2xl bg-muted px-4 py-2.5 text-[13.5px]">{t(lastError)}</p>
      ) : null}
      {!view.isHost ? <ModeratorBanner view={view} onTakeOver={accept} /> : null}

      {view.state === "LOBBY" ? (
        <Lobby
          view={view}
          onLockChanged={accept}
          origin={origin}
          pending={pending}
          canControl={canControl}
          onSettings={() => setSettingsOpen(true)}
          onStart={() => act("START")}
          onClose={() => setConfirm("CANCEL")}
          onReroll={() =>
            start(async () => {
              const result = await rerollGameNamesAction({ sessionId: view.sessionId });
              if (!result.ok) return void toast.error(t(result.error));
              if (result.data.role === "HOST") accept(result.data);
            })
          }
        />
      ) : view.state === "COMPLETED" || view.state === "CANCELLED" ? (
        <div className="flex flex-1 items-center justify-center text-[15px] text-muted-foreground" role="status">
          {view.state === "COMPLETED" ? t("Adding up the final scores…") : t("Closing the game…")}
        </div>
      ) : (
        <Gameplay
          view={view}
          clock={clock}
          pending={pending}
          canControl={canControl}
          presentation={presentation}
          onAction={act}
          onSlide={slideAct}
          onEnd={() => setConfirm("END")}
          onSettings={() => setSettingsOpen(true)}
          onLockChanged={accept}
        />
      )}

      {settingsOpen ? (
        <SettingsPanel open view={view} onOpenChange={setSettingsOpen} onSaved={accept} />
      ) : null}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "CANCEL" ? t("Close this game?") : t("End the game now?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "CANCEL"
                ? t("Everyone in the waiting room will be sent back. The code stops working.")
                : t("Scores so far become the final results. The question on screen won't count unless it was revealed.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Keep playing")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                if (confirm) act(confirm);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {confirm === "CANCEL" ? t("Close game") : t("End game")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

function Lobby({
  view,
  onLockChanged,
  origin,
  pending,
  canControl,
  onSettings,
  onStart,
  onClose,
  onReroll,
}: {
  view: HostView;
  onLockChanged: (view: HostView) => void;
  origin: string;
  pending: boolean;
  canControl: boolean;
  onSettings: () => void;
  onStart: () => void;
  onClose: () => void;
  onReroll: () => void;
}) {
  const t = useT();
  const joinUrl = `${origin}/games/join?code=${view.code}`;
  const [copied, setCopied] = useState(false);
  const enough = view.playerCount >= view.settings.minPlayers;
  const language = QUIZ_LANGUAGES.find((l) => l.code === view.settings.language)?.nativeLabel ?? view.settings.language;
  const identities = new Map(view.identities.map((i) => [i.participantId, i.memberName]));
  const random = view.settings.nameMode === "RANDOM";
  const [revealed, setRevealed] = useState(false);
  const disguised = view.players.some((p) => identities.get(p.participantId) !== p.name);
  /** Shown only on request: this screen is often the one everybody looks at. */
  const realName = (p: PlayerCard) => {
    const name = identities.get(p.participantId);
    return revealed && name !== p.name ? name : undefined;
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(t("Couldn't copy. Select the link and copy it instead."));
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <StagePanel className="p-6 sm:p-8">
        <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-[var(--play-stage-muted)]">{t("Waiting room")}</p>
        <h1 className="mt-1 text-[24px] font-semibold leading-tight sm:text-[30px]">{view.quizTitle}</h1>
        <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-[14px] text-[var(--play-stage-muted)]">
              {t("Join at {url} with code", {
                url: `${origin.replace(/^https?:\/\//, "")}/games/join`,
              })}</p>
            <p
              className="font-mono text-[44px] font-semibold leading-none tracking-[0.1em] whitespace-nowrap min-[400px]:text-[52px] sm:text-[60px] lg:text-[52px] xl:text-[64px]"
              aria-label={t("Game code {code}", { code: view.code.split("").join(" ") })}
            >
              {formatJoinCode(view.code)}
            </p>
            <p className="flex items-center gap-1.5 text-[13px] text-[var(--play-stage-muted)]" aria-live="polite">
              {view.lobby.locked ? <Lock className="size-3.5" aria-hidden /> : <LockOpen className="size-3.5" aria-hidden />}
              {view.lobby.locked ? t("Locked: new players can't join.") : t("Open: anyone in your family can join with the code.")}
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={copy}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-white/10 px-3 text-[13px] font-medium hover:bg-white/15"
              >
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                {copied ? t("Link copied") : t("Copy join link")}
              </button>
            </div>
          </div>
          <JoinQr url={joinUrl} />
        </div>
        <dl className="mt-7 grid grid-cols-3 gap-2 border-t border-white/10 pt-5 text-[13px]">
          <Info icon={Globe2} label={t("Language")} value={language} />
          <Info
            icon={Timer}
            label={t("Timer")}
            value={
              view.settings.timerMode === "GLOBAL"
                ? t("{seconds}s each", { seconds: view.settings.timerSeconds })
                : t("Per question")
            }
          />
          <Info icon={Users} label={t("Players")} value={`${view.playerCount} / ${view.settings.maxPlayers}`} />
        </dl>
      </StagePanel>

      <section className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-5 sm:p-6" aria-labelledby="players-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="players-heading" className="text-[17px] font-semibold">
            {t("Players")}{" "}<span className="text-muted-foreground">({view.playerCount})</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            <LobbyLockToggle view={view} onChanged={onLockChanged} />
            {random && canControl ? (
              <Button variant="outline" size="sm" onClick={onReroll} disabled={pending || view.playerCount === 0}>
                <Dices aria-hidden /> {" "}{t("Re-roll names")}</Button>
            ) : null}
            {disguised ? (
              <Button variant="outline" size="sm" aria-pressed={revealed} onClick={() => setRevealed(!revealed)}>
                {revealed ? <EyeOff aria-hidden /> : <Eye aria-hidden />} {revealed ? t("Hide real names") : t("Show real names")}
              </Button>
            ) : null}
            {canControl ? <Players view={view} onChanged={onLockChanged} /> : null}
            {canControl ? (
              <Button variant="outline" size="sm" onClick={onSettings}>
                <Settings2 aria-hidden /> {" "}{t("Settings")}</Button>
            ) : null}
          </div>
        </div>
        <p className="text-[13px] text-muted-foreground" aria-live="polite">
          {view.playerCount === 0
            ? t("Waiting for players to join…")
            : random
              ? t("Players see only their game names. Only you can see who is who.")
              : t("Players use their Famora name or one they choose.")}
        </p>
        {view.players.length ? (
          view.lobby.avatarsEnabled ? (
            <ul className="grid grid-cols-3 gap-2 min-[480px]:grid-cols-4 sm:grid-cols-5 lg:grid-cols-3 xl:grid-cols-4">
              {view.players.map((p) => (
                <AvatarTile key={p.participantId} player={p} subtitle={realName(p)} />
              ))}
            </ul>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {view.players.map((p) => (
                <PlayerChip key={p.participantId} player={p} subtitle={realName(p) ?? t("Ready")} />
              ))}
            </ul>
          )
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-10 text-center">
            <Users className="size-7 text-muted-foreground" aria-hidden />
            <p className="text-[13.5px] text-muted-foreground">{t("Share the code or the QR code to let your family in.")}</p>
          </div>
        )}
        {canControl ? (
          <div className="mt-auto flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              <Power aria-hidden /> {" "}{t("Close session")}</Button>
            <div className="flex flex-col items-stretch gap-1 sm:items-end">
              <Button size="lg" onClick={onStart} loading={pending} disabled={!enough}>
                {pending ? null : <Play aria-hidden />} {" "}{t("Start game")}</Button>
              {!enough ? (
                <span className="text-[12px] text-muted-foreground">
                  {view.settings.minPlayers === 1
                    ? t("Needs at least {count} player.", { count: view.settings.minPlayers })
                    : t("Needs at least {count} players.", { count: view.settings.minPlayers })}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

/**
 * Opens or closes the game to new players (host or games moderator). Shown
 * as a pill that says the current state, so it reads as status too.
 */
function LobbyLockToggle({ view, onChanged }: { view: HostView; onChanged: (view: HostView) => void }) {
  const t = useT();
  const [pending, start] = useTransition();
  const locked = view.lobby.locked;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-pressed={locked}
      loading={pending}
      className={cn(
        "rounded-full",
        locked && "border-[var(--play-amber)]/50 bg-[var(--play-amber-soft)] text-[var(--play-amber)] hover:bg-[var(--play-amber-soft)]/80",
      )}
      onClick={() =>
        start(async () => {
          const result = await setLobbyLock({ sessionId: view.sessionId, locked: !locked });
          if (!result.ok) return void toast.error(t(result.error));
          if (result.data.role === "HOST") onChanged(result.data);
          toast.success(
            locked ? t("Lobby open. New players can join.") : t("Lobby locked. New players can't join."),
          );
        })
      }
    >
      {pending ? null : locked ? <Lock aria-hidden /> : <LockOpen aria-hidden />}
      {locked ? t("Locked") : t("Open")}
      <span className="sr-only">{locked ? t("Unlock the lobby") : t("Lock the lobby")}</span>
    </Button>
  );
}

/** The host sees who is who, and may take people out or let them back in. */
function Players({ view, onChanged }: { view: HostView; onChanged: (view: HostView) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const real = new Map(view.identities.map((player) => [player.participantId, player.memberName]));
  const run = async (action: () => ReturnType<typeof removeGamePlayer>) => {
    setBusy(true);
    try {
      const result = await action();
      if (!result.ok) toast.error(t(result.error));
      else if (result.data.role === "HOST") onChanged(result.data);
      return result.ok;
    } catch {
      toast.error(t("Couldn't reach Famora. Check your connection and try again."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <ManagePlayers
      small
      players={view.players.map((p) => ({ id: p.participantId, name: p.name, realName: real.get(p.participantId) ?? p.name }))}
      removed={view.removed.map((p) => ({ id: p.participantId, name: p.memberName }))}
      busy={busy}
      onRemove={(participantId, block) => run(() => removeGamePlayer({ sessionId: view.sessionId, participantId, block }))}
      onRestore={(participantId) => run(() => restoreGamePlayer({ sessionId: view.sessionId, participantId }))}
    />
  );
}

/** A player's character in the host's waiting room, popping in on join. */
function AvatarTile({ player, subtitle }: { player: PlayerCard; subtitle?: string }) {
  const t = useT();
  return (
    <li className="quizora-avatar-pop flex min-w-0 flex-col items-center gap-1 rounded-2xl bg-muted/60 px-1.5 pt-2 pb-2 text-center">
      <span className="flex h-[76px] items-end justify-center">
        {player.avatar ? (
          <QuizAvatar avatar={player.avatar} variant="full" className="h-full w-auto" />
        ) : (
          <PlayerAvatar token={player.avatarToken} imageUrl={player.avatarPath} name={player.name} size={56} />
        )}
      </span>
      <span className="w-full truncate text-[13px] font-medium">{player.name}</span>
      {subtitle ? <span className="w-full truncate text-[11px] text-muted-foreground">{subtitle}</span> : null}
      {player.status === "DISCONNECTED" ? (
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <WifiOff className="size-3" aria-hidden /> {t("Reconnecting")}
        </span>
      ) : null}
    </li>
  );
}

function Info({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="flex items-center gap-1 text-[var(--play-stage-muted)]">
        <Icon className="size-3.5" aria-hidden /> {label}
      </dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gameplay (every slide after the lobby)
// ---------------------------------------------------------------------------

function Gameplay({
  view,
  clock,
  pending,
  canControl,
  presentation,
  onAction,
  onSlide,
  onEnd,
  onSettings,
  onLockChanged,
}: {
  view: HostView;
  onLockChanged: (view: HostView) => void;
  clock: ReturnType<typeof useGameSession>["clock"];
  pending: boolean;
  canControl: boolean;
  presentation: boolean;
  onAction: (action: HostAction) => void;
  onSlide: (action: SlideAction) => void;
  onEnd: () => void;
  onSettings: () => void;
}) {
  const t = useT();
  const q = view.question;
  const countdown = useCountdown(view.state === "QUESTION_ACTIVE" ? view.timing.questionEndsAt : null, clock);
  const autoNext = useCountdown(view.timing.phaseEndsAt, clock);
  const media = useSlideMedia(view);
  const fullscreen = useFullscreen();
  const showingLeaderboard = view.state === "LEADERBOARD";
  const type = q?.type ?? "SINGLE_CHOICE";
  const poll = type === "POLL";
  const board = type === "LEADERBOARD";
  const isLast = isLastSlide(view);
  const podium = view.slideState.podiumStep ?? PODIUM_DONE;
  const video = view.slideState.video?.status ?? "idle";
  const introSeconds = type === "TITLE" && q ? readContent("TITLE", q.content).countdownSeconds : 0;
  const nextLabel = isLast
    ? view.state === "LEADERBOARD" || view.questionCount === 0
      ? t("Finish game")
      : t("Final standings")
    : view.leaderboardNext
      ? t("Show leaderboard")
      : view.slideCount === view.questionCount
        ? t("Next question")
        : t("Next slide");
  const timeUp = view.state === "QUESTION_ACTIVE" && countdown !== null && countdown.msLeft === 0;

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* Status strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">{view.quizTitle}</p>
          <p className="text-[15px] font-semibold">
            {showingLeaderboard && !board
              ? isLast
                ? t("Final standings")
                : t("Leaderboard")
              : q?.number
                ? t("Question {number} of {total}", { number: q.number, total: view.questionCount })
                : t(SLIDE_FACTS[type].label)}
            {view.slideCount !== view.questionCount && q ? (
              <span className="ml-2 text-[13px] font-normal text-muted-foreground">{t("Slide {number} of {total}", { number: q.index + 1, total: view.slideCount })}</span>
            ) : null}
            {view.timing.pausedAt ? <span className="ml-2 rounded-full bg-[var(--play-amber-soft)] px-2 py-0.5 text-[12px] text-[var(--play-amber)]">{t("Paused")}</span> : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-[13px]" aria-live="polite">
            <Users className="size-3.5" aria-hidden />
            {view.state === "QUESTION_ACTIVE"
              ? t("{answered} of {total} answered", { answered: view.answeredCount, total: view.playerCount })
              : view.playerCount === 1
                ? t("1 player")
                : t("{count} players", { count: view.playerCount })}
          </span>
          <Button variant="ghost" size="iconSm" onClick={fullscreen.toggle} aria-label={fullscreen.active ? t("Exit full screen") : t("Full screen")}>
            {fullscreen.active ? <Shrink aria-hidden /> : <Expand aria-hidden />}
          </Button>
          {canControl ? (
            <Button variant="ghost" size="iconSm" onClick={onSettings} aria-label={t("Game settings")}>
              <Settings2 aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>

      <div key={`${q?.sessionQuestionId}-${showingLeaderboard}`} className={cn("flex flex-1 flex-col gap-4", view.settings.animations && "play-slide-in")}>
        <HostStage
          view={view}
          media={media}
          clock={clock}
          presentation={presentation}
          onVideoEnded={canControl && video === "playing" ? () => onSlide("VIDEO_ENDED") : undefined}
        />
      </div>

      {/* Players' progress while the question runs */}
      {view.state === "QUESTION_ACTIVE" ? (
        <ul className="flex flex-wrap justify-center gap-2" aria-label={t("Players")}>
          {view.players.map((p) => (
            <li key={p.participantId} className="flex items-center gap-1.5 rounded-full border border-border bg-card py-1 pr-3 pl-1 text-[12.5px]">
              <PlayerAvatar token={p.avatarToken} avatar={p.avatar} imageUrl={p.avatarPath} name={p.name} size={22} />
              {p.name}
              {p.status === "DISCONNECTED" ? <WifiOff className="size-3 text-muted-foreground" aria-label={t("Reconnecting")} /> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canControl ? (
        <div className="sticky bottom-0 z-10 -mx-3 mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/95 px-3 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={onEnd} disabled={pending}>
              <Square aria-hidden /> {" "}{t("End game")}</Button>
            <LobbyLockToggle view={view} onChanged={onLockChanged} />
            <Players view={view} onChanged={onLockChanged} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {autoNext && !view.timing.pausedAt && view.state !== "QUESTION_ACTIVE" ? (
              <span className="text-[13px] text-muted-foreground" aria-live="polite">
                {t("Moving on in {seconds}s", { seconds: autoNext.seconds })}</span>
            ) : null}
            {view.settings.allowPause && view.state !== "QUESTION_ACTIVE" && !(board && podium < PODIUM_DONE) ? (
              view.timing.pausedAt ? (
                <Button variant="outline" onClick={() => onAction("RESUME")} disabled={pending}>
                  <Play aria-hidden /> {" "}{t("Resume")}</Button>
              ) : (
                <Button variant="outline" onClick={() => onAction("PAUSE")} disabled={pending}>
                  <Pause aria-hidden /> {" "}{t("Pause")}</Button>
              )
            ) : null}
            {/* What this slide can do, and nothing else. */}
            {view.state === "PRESENTING" && !view.timing.pausedAt ? (
              <>
                {q && q.index > 0 && view.canGoBack ? (
                  <Button variant="outline" onClick={() => onAction("PREVIOUS")} disabled={pending}>
                    <SkipBack aria-hidden /> {t("Previous slide")}
                  </Button>
                ) : null}
                {type === "VIDEO" ? (
                  <>
                    {video !== "idle" ? (
                      <Button variant="outline" onClick={() => onSlide("VIDEO_RESTART")} disabled={pending}>
                        <RotateCcw aria-hidden /> {t("Restart")}
                      </Button>
                    ) : null}
                    <Button variant={video === "ended" ? "outline" : "default"} onClick={() => onSlide(video === "playing" ? "VIDEO_PAUSE" : "VIDEO_PLAY")} disabled={pending}>
                      {video === "playing" ? <Pause aria-hidden /> : <Play aria-hidden />}
                      {video === "playing" ? t("Pause video") : video === "paused" ? t("Resume video") : t("Play video")}
                    </Button>
                  </>
                ) : null}
                {type === "IMAGE" && q && readContent("IMAGE", q.content).caption ? (
                  <Button variant="outline" onClick={() => onSlide(view.slideState.captionShown === false ? "CAPTION_SHOW" : "CAPTION_HIDE")} disabled={pending}>
                    {view.slideState.captionShown === false ? t("Show caption") : t("Hide caption")}
                  </Button>
                ) : null}
              </>
            ) : null}
            {view.state === "QUESTION_ACTIVE" ? (
              <>
                {(poll || view.settings.revealMode === "MANUAL") && !timeUp ? (
                  <Button variant="outline" size="lg" onClick={() => onAction("CLOSE")} disabled={pending}>
                    <Lock aria-hidden /> {poll ? t("Close the poll") : t("Stop answers")}
                  </Button>
                ) : null}
                <Button size="lg" onClick={() => onAction("REVEAL")} loading={pending}>
                  {pending ? null : <Eye aria-hidden />}{" "}
                  {poll ? t("Show the results") : timeUp || view.settings.revealMode === "MANUAL" ? t("Reveal answer") : t("Reveal now")}
                </Button>
              </>
            ) : board && podium < PODIUM_DONE ? (
              <>
                <Button variant="outline" onClick={() => onSlide("PODIUM_ALL")} disabled={pending}>
                  {t("Show everything")}
                </Button>
                <Button size="lg" onClick={() => onSlide("PODIUM_NEXT")} loading={pending}>
                  {pending ? null : <Trophy aria-hidden />} {podium >= 3 ? t("Show the full ranking") : t("Reveal the next place")}
                </Button>
              </>
            ) : introSeconds && isPresentation(type) && !view.timing.phaseEndsAt ? (
              <Button size="lg" onClick={() => onSlide("COUNTDOWN")} loading={pending} disabled={!!view.timing.pausedAt}>
                {pending ? null : <Timer aria-hidden />} {t("Start the countdown")}
              </Button>
            ) : (
              <Button size="lg" onClick={() => onAction("NEXT")} loading={pending} disabled={!!view.timing.pausedAt}>
                {pending ? null : isLast && view.state === "LEADERBOARD" ? <Trophy aria-hidden /> : <SkipForward aria-hidden />} {nextLabel}
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function ReconnectBanner() {
  const t = useT();
  return (
    <div role="status" className="flex items-center gap-2 rounded-2xl border border-[var(--play-amber)]/40 bg-[var(--play-amber-soft)] px-4 py-2.5 text-[13.5px]">
      <WifiOff className="size-4 text-[var(--play-amber)]" aria-hidden />
      {t("Reconnecting… the game keeps running on the server.")}</div>
  );
}

function ModeratorBanner({ view, onTakeOver }: { view: HostView; onTakeOver: (v: HostView) => void }) {
  const t = useT();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/60 px-4 py-2.5 text-[13.5px]">
      <span className="flex items-center gap-2">
        <ShieldCheck className="size-4" aria-hidden /> {" "}
        {t("You're watching {name}'s game as a moderator.", { name: view.hostName })}</span>
      <Button
        size="sm"
        variant="outline"
        loading={pending}
        onClick={() =>
          start(async () => {
            const result = await takeOverGameHost({ sessionId: view.sessionId });
            if (!result.ok) return void toast.error(t(result.error));
            if (result.data.role === "HOST") onTakeOver(result.data);
            toast.success(t("You're now hosting this game."));
          })
        }
      >
        {t("Take over hosting")}</Button>
    </div>
  );
}

function useFullscreen() {
  const t = useT();
  const [active, setActive] = useState(false);
  useEffect(() => {
    const update = () => setActive(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  return {
    active,
    toggle: () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen?.().catch(() => toast.error(t("Full screen isn't available here.")));
    },
  };
}

/** Transition cues for the host screen (respects the game's sound settings). */
function useStateSounds(view: HostView) {
  const last = useRef({ state: view.state, players: view.playerCount, index: view.question?.index ?? -1 });
  const { sound, transitionSounds } = view.settings;
  useEffect(() => {
    const prev = last.current;
    const index = view.question?.index ?? -1;
    if (view.state === "LOBBY" && view.playerCount > prev.players) playCue("join", sound);
    else if (view.state === "QUESTION_ACTIVE" && (prev.state !== "QUESTION_ACTIVE" || index !== prev.index))
      playCue("start", sound && transitionSounds);
    else if (view.state === "ANSWER_REVEAL" && prev.state !== "ANSWER_REVEAL") playCue("reveal", sound && transitionSounds);
    else if (view.state === "COMPLETED" && prev.state !== "COMPLETED") playCue("finish", sound);
    last.current = { state: view.state, players: view.playerCount, index };
  }, [view.state, view.playerCount, view.question?.index, sound, transitionSounds]);
}
