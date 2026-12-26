"use client";

// Shows a slide exactly as the game would: the live components, fed by the
// server's own view builder with sample players. Nothing is saved and no
// session exists. Each device is drawn in its own frame, so phone and desktop
// layouts are the real ones, just scaled down.

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/games/editor/fields";
import type { EditorQuestion, EditorQuiz } from "@/components/games/editor/model";
import { HostStage } from "@/components/games/live/slides/host-stage";
import { PlayerStage } from "@/components/games/live/slides/player-stage";
import { DEFAULT_AVATAR, withChoice, type AvatarConfig } from "@/lib/games/avatar";
import { PODIUM_DONE, isPresentation, readContent, type SlideState } from "@/lib/games/builder/slides";
import type { HostView, ParticipantView } from "@/lib/games/projections";
import { DEFAULT_GAME_SETTINGS } from "@/lib/games/settings";
import { buildSessionView, type LoadedAnswer, type LoadedParticipant, type LoadedQuestion, type LoadedSession } from "@/server/games/views";
import { useT } from "@/lib/i18n/client";

type Role = "host" | "player";
type Device = "desktop" | "phone";
type Phase = "during" | "after";
const DEVICES = { desktop: { width: 1280, height: 760 }, phone: { width: 390, height: 760 } } as const;

const look = (patch: Partial<Record<keyof AvatarConfig, string>>) =>
  Object.entries(patch).reduce((avatar, [key, value]) => withChoice(avatar, key as Exclude<keyof AvatarConfig, "v">, value), DEFAULT_AVATAR);
const SAMPLE = [
  { name: "Maya", score: 4200, avatar: look({ hair: "curly", hairColor: "black", skin: "brown", topColor: "yellow" }) },
  { name: "Leo", score: 3650, avatar: look({ hair: "spiky", topColor: "teal", accessory: "glasses" }) },
  { name: "Nana", score: 2900, avatar: look({ hair: "bob", hairColor: "gray", skin: "warm", top: "sweater", topColor: "purple" }) },
  { name: "Sam", score: 1750, avatar: look({ body: "buddy", skin: "mint", topColor: "orange" }) },
];

/** Puzzle pieces shown out of order, like in a game. */
const mixed = <T,>(list: T[]) => (list.length > 1 ? [...list.slice(1), list[0]] : list);

function sampleAnswers(question: EditorQuestion, ids: string[]): LoadedAnswer[] {
  const right = question.options.filter((o) => o.isCorrect).map((o) => o.key);
  const wrong = ids.find((id) => !right.includes(id)) ?? ids[0];
  const spot = question.type === "MAP_PIN" ? readContent("MAP_PIN", question.content) : null;
  return SAMPLE.map((_, i) => {
    const good = i !== 2;
    // Sample pins scattered around the right spot, one of them well off.
    const nudge = (spot?.radius ?? 0) * (good ? 0.3 * (i + 1) : 3);
    const pin = spot?.target
      ? { pinX: Math.min(1, Math.max(0, spot.target.x + (i % 2 ? -nudge : nudge) * 0.7)), pinY: Math.min(1, Math.max(0, spot.target.y + (i < 2 ? -nudge : nudge) * 0.5)) }
      : {};
    const picks =
      question.type === "PUZZLE" ? (good ? ids : mixed(ids)) : question.type === "POLL" ? [ids[[0, 1, 0, 2][i] % ids.length]] : good && right.length ? right : [wrong];
    return {
      participantId: `p${i}`,
      isCorrect: question.type === "POLL" ? null : good,
      points: good && question.type !== "POLL" ? question.points : 0,
      responseMs: 3000,
      selections: picks.flatMap((optionId, position) => (optionId ? [{ optionId, position }] : [])),
      ...pin,
    };
  });
}

export function previewView(quiz: EditorQuiz, index: number, phase: Phase, role: Role, now: Date): HostView | ParticipantView {
  const question = quiz.questions[index];
  const type = question.type;
  const board = type === "LEADERBOARD";
  const state = board ? "LEADERBOARD" : isPresentation(type) ? "PRESENTING" : phase === "after" ? "ANSWER_REVEAL" : "QUESTION_ACTIVE";
  const ids = question.options.map((o) => o.key);
  const options = question.options.map((o, i) => ({ id: o.key, text: o.text, isCorrect: o.isCorrect, description: o.description, imagePath: o.imageUrl ?? null, correctPosition: i }));
  const slideState: SlideState = board
    ? { podiumStep: phase === "after" ? PODIUM_DONE : 2 }
    : type === "IMAGE"
      ? { captionShown: phase === "after" || !readContent("IMAGE", question.content).captionHidden }
      : {};
  const loaded: LoadedQuestion = {
    id: question.key,
    position: index,
    type,
    prompt: question.prompt || (isPresentation(type) || board ? "" : "…"),
    description: question.description || null,
    content: question.content,
    explanation: question.explanation || null,
    imagePath: question.imageUrl,
    timeLimitSeconds: question.timeLimitSeconds,
    points: question.points,
    revealedAt: state === "ANSWER_REVEAL" ? now : null,
    options: (type === "PUZZLE" ? mixed(options) : options).map((o, position) => ({ ...o, position })),
    answers: state === "ANSWER_REVEAL" && (ids.length || type === "MAP_PIN") ? sampleAnswers(question, ids) : [],
  };
  const participants: LoadedParticipant[] = SAMPLE.map((p, i) => ({
    id: `p${i}`,
    memberId: `p${i}`,
    displayNameSnapshot: p.name,
    avatarPathSnapshot: null,
    gameName: null,
    avatarToken: "star-teal",
    avatarConfig: p.avatar,
    score: p.score,
    correctCount: 4 - i,
    incorrectCount: i,
    answeredCount: 4,
    streak: i === 0 ? 3 : 0,
    maxStreak: 3,
    totalResponseMs: 9000 + i * 1000,
    rank: i + 1,
    previousRank: i + 1,
    status: "ACTIVE",
    lastSeenAt: now,
  }));
  const session: LoadedSession = {
    id: "preview",
    code: "PREVEW",
    quizId: null,
    quizTitle: quiz.meta.title,
    state,
    stateVersion: 0,
    currentIndex: index,
    questionCount: quiz.questions.length,
    settings: { ...DEFAULT_GAME_SETTINGS, language: quiz.meta.language },
    slideState,
    slides: quiz.questions.map((q) => ({ type: q.type })),
    hostMemberId: "host",
    hostName: "Alex",
    hostLastSeenAt: now,
    questionStartedAt: now,
    questionEndsAt: new Date(now.getTime() + question.timeLimitSeconds * 1000),
    phaseEndsAt: null,
    pausedAt: null,
    completedAt: null,
    lobbyLocked: true,
    participants,
  };
  return buildSessionView(session, loaded, { memberId: role === "host" ? "host" : "p0", canModerate: false, canHost: role === "host" }, now)!;
}

/** An empty document with this page's styles and theme, drawn at a real size. */
function DeviceFrame({ device, title, children }: { device: Device; title: string; children: React.ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [scale, setScale] = useState(0.5);
  const { width, height } = DEVICES[device];

  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    for (const node of document.head.querySelectorAll('style, link[rel="stylesheet"]')) doc.head.append(node.cloneNode(true));
    for (const { name, value } of document.documentElement.attributes) doc.documentElement.setAttribute(name, value);
    doc.body.className = document.body.className;
    setBody(doc.body);
  }, []);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => setScale(Math.min(1, element.clientWidth / width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width]);

  return (
    <div ref={box} className="mx-auto w-full overflow-hidden rounded-2xl border border-border bg-background" style={{ height: height * scale, maxWidth: width }}>
      <iframe ref={frame} title={title} className="origin-top-left border-0" style={{ width, height, transform: `scale(${scale})` }} />
      {body ? createPortal(children, body) : null}
    </div>
  );
}

export function SlidePreviewDialog({ quiz, index, open, onOpenChange }: { quiz: EditorQuiz; index: number; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const question = quiz.questions[index];
  const [role, setRole] = useState<Role>("host");
  const [device, setDevice] = useState<Device>("desktop");
  const [phase, setPhase] = useState<Phase>("during");
  const [now, setNow] = useState(() => new Date());
  const view = useMemo(() => previewView(quiz, index, phase, role, now), [quiz, index, phase, role, now]);
  const clock = useMemo(() => ({ now: () => Date.now() }), []);
  const media = {
    url: question.imageUrl,
    videoUrl: question.videoUrl ?? null,
    optionUrls: Object.fromEntries(question.options.flatMap((o) => (o.imageUrl ? [[o.key, o.imageUrl]] : []))),
    loading: false,
  };
  const after =
    question.type === "LEADERBOARD"
      ? t("Everything shown")
      : question.type === "IMAGE" && readContent("IMAGE", question.content).captionHidden
        ? t("With the caption")
        : isPresentation(question.type)
          ? null
          : t("Results");
  const restart = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setNow(new Date());
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94dvh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Preview")}</DialogTitle>
          <DialogDescription>{t("With sample players. Nothing here is saved.")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Segmented label={t("Who sees it")} size="sm" value={role} onChange={restart(setRole)} options={[{ value: "host", label: t("Host's screen") }, { value: "player", label: t("Player's screen") }]} />
          <Segmented label={t("Screen")} size="sm" value={device} onChange={setDevice} options={[{ value: "desktop", label: t("Computer") }, { value: "phone", label: t("Phone") }]} />
          {after ? (
            <Segmented label={t("Moment")} size="sm" value={phase} onChange={restart(setPhase)} options={[{ value: "during", label: t("At first") }, { value: "after", label: after }]} />
          ) : null}
        </div>
        <DeviceFrame key={device} device={device} title={t("Preview")}>
          <div className="famora-play flex min-h-dvh flex-col gap-4 bg-background p-4 sm:p-6">
            {role === "host" ? (
              <HostStage view={view as HostView} media={media} clock={clock} presentation={false} />
            ) : (
              <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4">
                <PlayerStage key={phase} view={view as ParticipantView} media={media} clock={clock} onSubmit={async () => true} />
              </div>
            )}
          </div>
        </DeviceFrame>
      </DialogContent>
    </Dialog>
  );
}
