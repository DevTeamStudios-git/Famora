// Pure builders for role-specific game views (see src/lib/games/projections.ts).
// Everything a client sees about a live game passes through here, so these
// functions are where answer keys, other players' scores and real identities
// behind randomized names are withheld.

import {
  DISCONNECTED_AFTER_MS,
  HOST_IDLE_TAKEOVER_MS,
  OPTION_LABELS,
  type ParticipantStatus,
  type QuestionType,
  type SessionState,
} from "@/lib/games/constants";
import { rankParticipants } from "@/lib/games/leaderboard";
import type {
  HostView,
  MyResult,
  ParticipantView,
  PlayerCard,
  QuestionView,
  ResultsView,
  RevealView,
  SessionView,
  StandingRow,
} from "@/lib/games/projections";
import { personalStats } from "@/lib/games/scoring";
import { parseGameSettings, participantSettings, type GameSettings } from "@/lib/games/settings";
import { isTerminal } from "@/lib/games/state-machine";
import { parseAvatar } from "@/lib/games/avatar";

export type LoadedParticipant = {
  id: string;
  memberId: string;
  displayNameSnapshot: string;
  avatarPathSnapshot: string | null;
  gameName: string | null;
  avatarToken: string;
  /** Raw stored snapshot; parsed (and dropped if invalid) in the views. */
  avatarConfig: unknown;
  score: number;
  correctCount: number;
  incorrectCount: number;
  answeredCount: number;
  streak: number;
  maxStreak: number;
  totalResponseMs: number;
  rank: number | null;
  previousRank: number | null;
  status: ParticipantStatus;
  lastSeenAt: Date;
};

export type LoadedAnswer = {
  participantId: string;
  isCorrect: boolean;
  points: number;
  responseMs: number;
  selections: { optionId: string }[];
};

export type LoadedQuestion = {
  id: string;
  position: number;
  type: QuestionType;
  prompt: string;
  explanation: string | null;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  revealedAt: Date | null;
  options: { id: string; text: string; isCorrect: boolean; position: number }[];
  answers: LoadedAnswer[];
};

export type LoadedSession = {
  id: string;
  code: string;
  quizId: string | null;
  quizTitle: string;
  state: SessionState;
  stateVersion: number;
  currentIndex: number;
  questionCount: number;
  settings: unknown;
  hostMemberId: string | null;
  hostName: string;
  hostLastSeenAt: Date;
  questionStartedAt: Date | null;
  questionEndsAt: Date | null;
  phaseEndsAt: Date | null;
  pausedAt: Date | null;
  completedAt: Date | null;
  lobbyLocked: boolean;
  participants: LoadedParticipant[];
};

export type Viewer = {
  memberId: string;
  canModerate: boolean;
  canHost: boolean;
};

const iso = (date: Date | null) => (date ? date.toISOString() : null);

export function playerName(
  p: Pick<LoadedParticipant, "gameName" | "displayNameSnapshot">,
  settings: Pick<GameSettings, "nameMode">): string {
  return settings.nameMode === "RANDOM" && p.gameName ? p.gameName : p.displayNameSnapshot;
}

function playerStatus(p: LoadedParticipant, now: Date): ParticipantStatus {
  if (p.status === "LEFT") return "LEFT";
  return now.getTime() - p.lastSeenAt.getTime() > DISCONNECTED_AFTER_MS ? "DISCONNECTED" : "ACTIVE";
}

function card(p: LoadedParticipant, settings: GameSettings, viewer: Viewer, now: Date): PlayerCard {
  return {
    participantId: p.id,
    name: playerName(p, settings),
    avatarToken: p.avatarToken,
    avatar: parseAvatar(p.avatarConfig),
    avatarPath: settings.nameMode === "RANDOM" ? null : p.avatarPathSnapshot,
    status: playerStatus(p, now),
    isYou: p.memberId === viewer.memberId,
  };
}

export function buildStandings(
  participants: readonly LoadedParticipant[],
  settings: GameSettings,
  viewer: Viewer,
  now: Date,
): StandingRow[] {
  // Players who left before scoring anything are not ranked.
  const ranked = rankParticipants(
    participants
      .filter((p) => p.status !== "LEFT" || p.answeredCount > 0)
      .map((p) => ({
        id: p.id,
        score: p.score,
        correctCount: p.correctCount,
        totalResponseMs: p.totalResponseMs,
        previousRank: p.previousRank,
        p,
      })),
  );
  return ranked.map((r) => ({
    ...card(r.p, settings, viewer, now),
    rank: r.rank,
    tied: r.tied,
    change: r.change,
    score: r.p.score,
    correctCount: r.p.correctCount,
    streak: r.p.streak,
  }));
}

function questionView(question: LoadedQuestion, total: number): QuestionView {
  return {
    sessionQuestionId: question.id,
    index: question.position,
    total,
    type: question.type,
    prompt: question.prompt,
    imagePath: question.imagePath,
    timeLimitSeconds: question.timeLimitSeconds,
    points: question.points,
    // Deliberately no `isCorrect`.
    options: [...question.options]
      .sort((a, b) => a.position - b.position)
      .map((o, i) => ({ id: o.id, label: OPTION_LABELS[i] ?? String(i + 1), text: o.text })),
  };
}

function revealView(question: LoadedQuestion, settings: GameSettings): RevealView {
  const distribution: Record<string, number> = Object.fromEntries(
    question.options.map((o) => [o.id, 0]),
  );
  for (const answer of question.answers)
    for (const s of answer.selections)
      distribution[s.optionId] = (distribution[s.optionId] ?? 0) + 1;
  return {
    correctOptionIds: question.options.filter((o) => o.isCorrect).map((o) => o.id),
    explanation: settings.showExplanations ? question.explanation : null,
    distribution,
    answeredCount: question.answers.length,
    correctCount: question.answers.filter((a) => a.isCorrect).length,
  };
}

function myResult(answer: LoadedAnswer | undefined): MyResult {
  if (!answer) return { status: "UNANSWERED", points: 0 };
  return { status: answer.isCorrect ? "CORRECT" : "INCORRECT", points: answer.points };
}

/**
 * Builds the caller's view, or null when the caller is neither the host, a
 * registered participant nor a games moderator.
 */
export function buildSessionView(
  session: LoadedSession,
  question: LoadedQuestion | null,
  viewer: Viewer,
  now: Date,
): SessionView | null {
  const settings = parseGameSettings(session.settings);
  const isHost = session.hostMemberId === viewer.memberId;
  const me = session.participants.find(
    (p) => p.memberId === viewer.memberId && p.status !== "LEFT",
  );
  if (!isHost && !me && !viewer.canModerate) return null;

  const live =
    question !== null &&
    question.position === session.currentIndex &&
    (session.state === "QUESTION_ACTIVE" ||
      session.state === "ANSWER_REVEAL" ||
      session.state === "LEADERBOARD");
  const revealed =
    live &&
    question!.revealedAt !== null &&
    (session.state === "ANSWER_REVEAL" || session.state === "LEADERBOARD");
  const showStandings = session.state === "LEADERBOARD" || session.state === "COMPLETED";
  const standings = buildStandings(session.participants, settings, viewer, now);

  const base = {
    sessionId: session.id,
    code: session.code,
    quizTitle: session.quizTitle,
    state: session.state,
    stateVersion: session.stateVersion,
    hostName: session.hostName,
    language: settings.language,
    questionCount: session.questionCount,
    playerCount: session.participants.filter((p) => p.status !== "LEFT").length,
    answeredCount: live ? question!.answers.length : 0,
    players: session.participants
      .filter((p) => p.status !== "LEFT")
      .map((p) => card(p, settings, viewer, now)),
    timing: {
      serverNow: now.toISOString(),
      questionStartedAt: live ? iso(session.questionStartedAt) : null,
      questionEndsAt: live ? iso(session.questionEndsAt) : null,
      phaseEndsAt: iso(session.phaseEndsAt),
      pausedAt: iso(session.pausedAt),
    },
    question: live ? questionView(question!, session.questionCount) : null,
    reveal: revealed ? revealView(question!, settings) : null,
    standings: showStandings ? standings : null,
    lobby: {
      locked: session.lobbyLocked,
      maxPlayers: settings.maxPlayers,
      avatarsEnabled: settings.avatarsEnabled,
    },
  };

  if (isHost || !me) {
    const view: HostView = {
      ...base,
      role: "HOST",
      isHost,
      settings,
      identities: session.participants
        .filter((p) => p.status !== "LEFT")
        .map((p) => ({
          participantId: p.id,
          memberName: p.displayNameSnapshot,
          gameName: settings.nameMode === "RANDOM" ? p.gameName : null,
        })),
    };
    return view;
  }

  const myAnswer = live ? question!.answers.find((a) => a.participantId === me.id) : undefined;
  const view: ParticipantView = {
    ...base,
    role: "PARTICIPANT",
    settings: participantSettings(settings),
    canTakeOverHost:
      viewer.canHost &&
      !isTerminal(session.state) &&
      now.getTime() - session.hostLastSeenAt.getTime() > HOST_IDLE_TAKEOVER_MS,
    me: {
      participantId: me.id,
      name: playerName(me, settings),
      avatarToken: me.avatarToken,
      avatar: parseAvatar(me.avatarConfig),
      avatarEditable: session.state === "LOBBY" && settings.avatarsEnabled,
      // Own totals only ever include revealed questions.
      score: me.score,
      streak: me.streak,
      rank: showStandings ? (standings.find((s) => s.participantId === me.id)?.rank ?? null) : null,
      submittedOptionIds: myAnswer ? myAnswer.selections.map((s) => s.optionId) : null,
      lastResult: revealed ? myResult(myAnswer) : null,
    },
  };
  return view;
}

/** Final results; any active family member may review a finished game. */
export function buildResultsView(
  session: LoadedSession & { state: "COMPLETED" | "CANCELLED" },
  questions: readonly LoadedQuestion[],
  viewer: Viewer,
  now: Date,
): ResultsView {
  const settings = parseGameSettings(session.settings);
  // Only questions that were revealed count (an early end skips the open one).
  const scored = questions.filter((q) => q.revealedAt !== null).sort((a, b) => a.position - b.position);
  const standings = buildStandings(session.participants, settings, viewer, now).map((row) => {
    const p = session.participants.find((x) => x.id === row.participantId)!;
    return { ...row, status: "ACTIVE" as const, stats: personalStats(p, scored.length) };
  });
  const me = session.participants.find((p) => p.memberId === viewer.memberId);
  return {
    sessionId: session.id,
    quizId: session.quizId,
    quizTitle: session.quizTitle,
    state: session.state,
    completedAt: iso(session.completedAt),
    hostName: session.hostName,
    isHost: session.hostMemberId === viewer.memberId,
    questionCount: scored.length,
    standings,
    winners: session.state === "COMPLETED" ? standings.filter((s) => s.rank === 1).map((w) => w.name) : [],
    me: me ? (standings.find((s) => s.participantId === me.id) ?? null) : null,
    questions: scored.map((q) => {
      const options = [...q.options].sort((a, b) => a.position - b.position);
      const mine = me ? q.answers.find((a) => a.participantId === me.id) : undefined;
      return {
        index: q.position,
        prompt: q.prompt,
        type: q.type,
        correctAnswers: options.filter((o) => o.isCorrect).map((o) => o.text),
        explanation: q.explanation,
        answeredCount: q.answers.length,
        correctCount: q.answers.filter((a) => a.isCorrect).length,
        myAnswer: me
          ? {
              optionTexts: mine
                ? options.filter((o) => mine.selections.some((s) => s.optionId === o.id)).map((o) => o.text)
                : [],
              status: myResult(mine).status,
              points: mine?.points ?? 0,
            }
          : null,
      };
    }),
  };
}
