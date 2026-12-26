// Pure builders for role-specific game views (see src/lib/games/projections.ts).
// Everything a client sees about a live game passes through here, so these
// functions are where answer keys, other players' scores and real identities
// behind randomized names are withheld.

import {
  DISCONNECTED_AFTER_MS,
  HOST_IDLE_TAKEOVER_MS,
  OPTION_LABELS,
  type ParticipantStatus,
  type SessionState,
} from "@/lib/games/constants";
import { PODIUM_DONE, isPresentation, isScored, readContent, readPoint, readSlideState, withoutAnswer, type MapPoint, type SlideType } from "@/lib/games/builder/slides";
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
import { isTerminal, leaderboardDue } from "@/lib/games/state-machine";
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
  /** Set when the host took them out. */
  removedAt?: Date | null;
};

export type LoadedAnswer = {
  participantId: string;
  /** Null for a poll vote. */
  isCorrect: boolean | null;
  points: number;
  responseMs: number;
  pinX?: number | null;
  pinY?: number | null;
  selections: { optionId: string; position?: number | null }[];
};

export type LoadedQuestion = {
  id: string;
  position: number;
  type: SlideType;
  prompt: string;
  description?: string | null;
  content?: unknown;
  explanation: string | null;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  revealedAt: Date | null;
  options: {
    id: string;
    text: string;
    isCorrect: boolean;
    position: number;
    description?: string | null;
    imagePath?: string | null;
    correctPosition?: number | null;
  }[];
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
  slideState?: unknown;
  /** Every slide of the started game, in order (empty in the lobby). */
  slides?: { type: SlideType; content?: unknown; timeLimitSeconds?: number }[];
  hostMemberId: string | null;
  hostName: string;
  /** Who this host keeps out of their games. */
  host?: { blockedPlayers: { memberId: string }[] };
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

/** The name in this game: random, chosen by the player, or their own. */
export function playerName(p: Pick<LoadedParticipant, "gameName" | "displayNameSnapshot">): string {
  return p.gameName ?? p.displayNameSnapshot;
}

function playerStatus(p: LoadedParticipant, now: Date): ParticipantStatus {
  if (p.status === "LEFT") return "LEFT";
  return now.getTime() - p.lastSeenAt.getTime() > DISCONNECTED_AFTER_MS ? "DISCONNECTED" : "ACTIVE";
}

function card(p: LoadedParticipant, viewer: Viewer, now: Date): PlayerCard {
  return {
    participantId: p.id,
    name: playerName(p),
    avatarToken: p.avatarToken,
    avatar: parseAvatar(p.avatarConfig),
    avatarPath: p.gameName ? null : p.avatarPathSnapshot,
    status: playerStatus(p, now),
    isYou: p.memberId === viewer.memberId,
  };
}

export function buildStandings(
  participants: readonly LoadedParticipant[],
  viewer: Viewer,
  now: Date,
): StandingRow[] {
  // Players who left before scoring anything are not ranked, nor is anyone
  // the host took out.
  const ranked = rankParticipants(
    participants
      .filter((p) => !p.removedAt && (p.status !== "LEFT" || p.answeredCount > 0))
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
    ...card(r.p, viewer, now),
    rank: r.rank,
    tied: r.tied,
    change: r.change,
    score: r.p.score,
    correctCount: r.p.correctCount,
    streak: r.p.streak,
  }));
}

/** A puzzle's pieces in the right order. */
const inRightOrder = (question: LoadedQuestion) =>
  [...question.options].sort((a, b) => (a.correctPosition ?? 0) - (b.correctPosition ?? 0));

/** What someone picked; for a puzzle, in the order they put it. */
const selectedIds = (answer: LoadedAnswer) =>
  [...answer.selections].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((s) => s.optionId);

const pinOf = (answer: LoadedAnswer | undefined): MapPoint | null =>
  answer ? readPoint({ x: answer.pinX, y: answer.pinY }) : null;

function questionView(question: LoadedQuestion, total: number, number: number | null): QuestionView {
  return {
    sessionQuestionId: question.id,
    index: question.position,
    total,
    number,
    type: question.type,
    prompt: question.prompt,
    description: question.description ?? null,
    // Deliberately no right spot for a map pin: that only comes with the reveal.
    content: withoutAnswer(question.type, question.content),
    imagePath: question.imagePath,
    timeLimitSeconds: question.timeLimitSeconds,
    points: question.points,
    // Deliberately no `isCorrect` and no `correctPosition`.
    options: [...question.options]
      .sort((a, b) => a.position - b.position)
      .map((o, i) => ({ id: o.id, label: OPTION_LABELS[i] ?? String(i + 1), text: o.text, description: o.description ?? null, hasImage: !!o.imagePath })),
  };
}

function countVotes(question: LoadedQuestion): Record<string, number> {
  const distribution: Record<string, number> = Object.fromEntries(
    question.options.map((o) => [o.id, 0]),
  );
  for (const answer of question.answers)
    for (const s of answer.selections)
      distribution[s.optionId] = (distribution[s.optionId] ?? 0) + 1;
  return distribution;
}

function pinReveal(question: LoadedQuestion, myId: string | undefined, out: ReadonlySet<string>): RevealView["pin"] {
  if (question.type !== "MAP_PIN") return null;
  const { target, radius, aspect } = readContent("MAP_PIN", question.content);
  if (!target) return null;
  const pins = question.answers.flatMap((a) => {
    const pin = pinOf(a);
    return pin && !out.has(a.participantId) ? [{ ...pin, inside: a.isCorrect === true, isYou: a.participantId === myId }] : [];
  });
  return { target, radius, aspect, pins };
}

function revealView(
  question: LoadedQuestion,
  settings: GameSettings,
  voterName: ((id: string) => string) | null,
  myId: string | undefined,
  out: ReadonlySet<string>,
): RevealView {
  const named = voterName && question.type === "POLL" && !readContent("POLL", question.content).anonymous;
  return {
    correctOptionIds:
      question.type === "PUZZLE"
        ? inRightOrder(question).map((o) => o.id)
        : question.options.filter((o) => o.isCorrect).map((o) => o.id),
    explanation: settings.showExplanations ? question.explanation : null,
    // Counting picks says nothing about a puzzle, where everyone picks all.
    distribution: question.type === "PUZZLE" ? {} : countVotes(question),
    voters: named
      ? Object.fromEntries(
          question.options.map((o) => [
            o.id,
            question.answers.filter((a) => a.selections.some((s) => s.optionId === o.id)).map((a) => voterName(a.participantId)),
          ]),
        )
      : null,
    answeredCount: question.answers.length,
    correctCount: question.answers.filter((a) => a.isCorrect).length,
    pin: pinReveal(question, myId, out),
  };
}

function myResult(answer: LoadedAnswer | undefined): MyResult {
  if (!answer) return { status: "UNANSWERED", points: 0 };
  if (answer.isCorrect === null) return { status: "VOTED", points: 0 };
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
    (session.state === "PRESENTING" ||
      session.state === "QUESTION_ACTIVE" ||
      session.state === "ANSWER_REVEAL" ||
      session.state === "LEADERBOARD");
  const revealed =
    live &&
    question!.revealedAt !== null &&
    (session.state === "ANSWER_REVEAL" || session.state === "LEADERBOARD");
  const showStandings = session.state === "LEADERBOARD" || session.state === "COMPLETED";
  const slideState = readSlideState(session.slideState);
  const slides = session.slides ?? [];
  const scoredCount = slides.length ? slides.filter((s) => isScored(s.type)).length : session.questionCount;
  // The final leaderboard slide is revealed step by step. Places the host
  // hasn't shown yet never leave the server, not even to the host's screen.
  const board = live && session.state === "LEADERBOARD" && question!.type === "LEADERBOARD";
  const step = board ? (slideState.podiumStep ?? PODIUM_DONE) : PODIUM_DONE;
  const shownRank = (rank: number) => step >= PODIUM_DONE || (rank <= 3 && rank >= 4 - step);
  const everyone = buildStandings(session.participants, viewer, now);
  const standings = everyone.filter((row) => shownRank(row.rank));
  const name = (id: string) => {
    const p = session.participants.find((x) => x.id === id);
    return p ? playerName(p) : "";
  };
  const seesVotes = isHost || !me;

  const out = new Set(session.participants.filter((p) => p.removedAt).map((p) => p.id));

  const base = {
    sessionId: session.id,
    code: session.code,
    quizTitle: session.quizTitle,
    state: session.state,
    stateVersion: session.stateVersion,
    hostName: session.hostName,
    language: settings.language,
    questionCount: scoredCount,
    slideCount: session.questionCount,
    playerCount: session.participants.filter((p) => p.status !== "LEFT").length,
    answeredCount: live ? question!.answers.filter((a) => !out.has(a.participantId)).length : 0,
    players: session.participants
      .filter((p) => p.status !== "LEFT")
      .map((p) => card(p, viewer, now)),
    timing: {
      serverNow: now.toISOString(),
      questionStartedAt: live ? iso(session.questionStartedAt) : null,
      questionEndsAt: live ? iso(session.questionEndsAt) : null,
      phaseEndsAt: iso(session.phaseEndsAt),
      pausedAt: iso(session.pausedAt),
    },
    question: live
      ? questionView(
          question!,
          session.questionCount,
          isScored(question!.type)
            ? slides.length
              ? slides.slice(0, question!.position + 1).filter((s) => isScored(s.type)).length
              : question!.position + 1
            : null,
        )
      : null,
    slideState: live ? slideState : {},
    reveal: revealed ? revealView(question!, settings, seesVotes ? name : null, me?.id, out) : null,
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
      canGoBack:
        session.state === "PRESENTING" && session.currentIndex > 0 && !!slides[session.currentIndex - 1] && isPresentation(slides[session.currentIndex - 1].type),
      leaderboardNext:
        session.state === "ANSWER_REVEAL" &&
        live &&
        isScored(question!.type) &&
        slides[session.currentIndex + 1]?.type !== "LEADERBOARD" &&
        leaderboardDue(
          slides.slice(0, session.currentIndex).filter((s) => isScored(s.type)).length,
          Number.POSITIVE_INFINITY,
          settings.leaderboardFrequency,
        ),
      liveVotes:
        live &&
        session.state === "QUESTION_ACTIVE" &&
        question!.type === "POLL" &&
        readContent("POLL", question!.content).liveResults
          ? countVotes(question!)
          : null,
      identities: session.participants
        .filter((p) => p.status !== "LEFT")
        .map((p) => ({
          participantId: p.id,
          memberName: p.displayNameSnapshot,
          gameName: p.gameName,
        })),
      removed: session.participants
        .filter((p) => p.removedAt)
        .map((p) => ({ participantId: p.id, memberName: p.displayNameSnapshot })),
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
      name: playerName(me),
      avatarToken: me.avatarToken,
      avatar: parseAvatar(me.avatarConfig),
      avatarEditable: session.state === "LOBBY" && settings.avatarsEnabled,
      chosenName: settings.nameMode === "RANDOM" ? null : me.gameName,
      // Own totals only ever include revealed questions.
      score: me.score,
      streak: me.streak,
      rank: showStandings ? (standings.find((s) => s.participantId === me.id)?.rank ?? null) : null,
      submittedOptionIds: myAnswer ? selectedIds(myAnswer) : null,
      submittedPin: pinOf(myAnswer),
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
  // Only questions that were revealed count (an early end skips the open one).
  const shown = questions.filter((q) => q.revealedAt !== null).sort((a, b) => a.position - b.position);
  const scored = shown.filter((q) => isScored(q.type));
  const standings = buildStandings(session.participants, viewer, now).map((row) => {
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
    winners: session.state === "COMPLETED" && scored.length ? standings.filter((s) => s.rank === 1).map((w) => w.name) : [],
    identities:
      session.hostMemberId === viewer.memberId
        ? session.participants.map((p) => ({ participantId: p.id, memberName: p.displayNameSnapshot }))
        : null,
    me: me ? (standings.find((s) => s.participantId === me.id) ?? null) : null,
    questions: scored.map((q) => {
      const options = q.type === "PUZZLE" ? inRightOrder(q) : [...q.options].sort((a, b) => a.position - b.position);
      // A puzzle piece may be a picture with no words.
      const label = (id: string) => {
        const i = options.findIndex((o) => o.id === id);
        return options[i]?.text || OPTION_LABELS[i] || "";
      };
      const mine = me ? q.answers.find((a) => a.participantId === me.id) : undefined;
      const map = q.type === "MAP_PIN" ? readContent("MAP_PIN", q.content) : null;
      return {
        index: q.position,
        prompt: q.prompt,
        type: q.type,
        correctAnswers: options.filter((o) => q.type === "PUZZLE" || o.isCorrect).map((o) => label(o.id)),
        explanation: q.explanation,
        answeredCount: q.answers.length,
        correctCount: q.answers.filter((a) => a.isCorrect).length,
        myAnswer: me
          ? {
              optionTexts: mine
                ? q.type === "PUZZLE"
                  ? selectedIds(mine).map(label)
                  : options.filter((o) => mine.selections.some((s) => s.optionId === o.id)).map((o) => o.text)
                : [],
              status: myResult(mine).status,
              points: mine?.points ?? 0,
            }
          : null,
        pin: map?.target
          ? { imagePath: q.imagePath, imageUrl: null, target: map.target, radius: map.radius, aspect: map.aspect, mine: pinOf(mine) }
          : null,
      };
    }),
    polls: shown
      .filter((q) => q.type === "POLL")
      .map((q) => {
        const votes = countVotes(q);
        return {
          index: q.position,
          prompt: q.prompt,
          answeredCount: q.answers.length,
          options: [...q.options]
            .sort((a, b) => a.position - b.position)
            .map((o) => ({ text: o.text, votes: votes[o.id] ?? 0 })),
        };
      }),
  };
}
