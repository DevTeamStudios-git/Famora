// Server-controlled game state machine.
//
//   LOBBY → QUESTION_ACTIVE → ANSWER_REVEAL → LEADERBOARD → QUESTION_ACTIVE …
//   final question:            ANSWER_REVEAL → LEADERBOARD → COMPLETED
//   any non-terminal state → CANCELLED
//
// Slides that aren't questions follow the same path with fewer stops:
//   title, image, video:       PRESENTING → next slide
//   poll:                      QUESTION_ACTIVE → ANSWER_REVEAL → next slide
//   final leaderboard:         LEADERBOARD (always the last slide)
// `questionCount` and `currentIndex` count slides, whatever their type.
//
// When the leaderboard frequency skips a leaderboard, ANSWER_REVEAL goes
// straight to the next QUESTION_ACTIVE. The final leaderboard is always shown.
// With manual reveal, a question whose deadline passed stays QUESTION_ACTIVE
// (answers are already rejected as late) until the host reveals it.
//
// `transition` is pure: callers persist `patch` with a conditional update on
// (id, state, stateVersion) so concurrent or duplicate requests are atomic
// and idempotent. No background worker is needed: DEADLINE and AUTO_ADVANCE
// are applied by an idempotent sync request from any connected client.

import { QUIZ_EVENTS, type QuizEvent } from "@/lib/realtime/channels";
import { isPresentation, isScored, type SlideType } from "@/lib/games/builder/slides";
import {
  ANSWER_GRACE_MS,
  TERMINAL_STATES,
  type SessionState,
} from "@/lib/games/constants";
import {
  effectiveTimeLimitSeconds,
  type GameSettings,
  type LeaderboardFrequency,
} from "@/lib/games/settings";

export type SessionSnapshot = {
  state: SessionState;
  currentIndex: number;
  questionCount: number;
  questionStartedAt: Date | null;
  questionEndsAt: Date | null;
  phaseEndsAt: Date | null;
  pausedAt: Date | null;
};

export type GameEvent =
  | { type: "START"; playerCount: number }
  | { type: "REVEAL" }
  // Stop answers now, without showing the results yet.
  | { type: "CLOSE" }
  | { type: "NEXT" }
  // Back to the presentation slide before this one.
  | { type: "PREVIOUS" }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  | { type: "END" }
  | { type: "CANCEL" }
  // System events: deadline/auto-advance reconciliation by any client's sync.
  | { type: "DEADLINE" }
  | { type: "AUTO_ADVANCE" }
  // Every active participant answered (automatic reveal mode only).
  | { type: "ALL_ANSWERED" };

export type GameActor = "HOST" | "MODERATOR" | "SYSTEM";

export type TransitionContext = {
  now: Date;
  settings: GameSettings;
  /** The snapshot question's own time limit (before the global timer setting). */
  questionTimeLimitSeconds: (index: number) => number;
  /** Each slide's type; without it every slide is a question. */
  slideType?: (index: number) => SlideType;
};

export type SessionPatch = {
  state: SessionState;
  currentIndex: number;
  questionStartedAt: Date | null;
  questionEndsAt: Date | null;
  phaseEndsAt: Date | null;
  pausedAt: Date | null;
  startedAt?: Date;
  completedAt?: Date;
  cancelledAt?: Date;
};

export type TransitionResult =
  | {
      ok: true;
      patch: SessionPatch;
      event: QuizEvent;
      /** Index of the question whose answers must be scored now. */
      revealIndex?: number;
      /** Index of the question that just started (set its timestamps). */
      startedIndex?: number;
    }
  | { ok: false; error: string };

const HOST_EVENTS = new Set<GameEvent["type"]>([
  "START",
  "REVEAL",
  "CLOSE",
  "NEXT",
  "PREVIOUS",
  "PAUSE",
  "RESUME",
  "END",
  "CANCEL",
]);

export function isTerminal(state: SessionState): boolean {
  return TERMINAL_STATES.includes(state);
}

export function leaderboardDue(
  index: number,
  questionCount: number,
  frequency: LeaderboardFrequency,
): boolean {
  if (index >= questionCount - 1) return true; // final standings always shown
  if (frequency === "EVERY") return true;
  if (frequency === "EVERY_TWO") return (index + 1) % 2 === 0;
  return false;
}

export function answerDeadline(snapshot: Pick<SessionSnapshot, "questionEndsAt">): Date | null {
  return snapshot.questionEndsAt
    ? new Date(snapshot.questionEndsAt.getTime() + ANSWER_GRACE_MS)
    : null;
}

export function isAcceptingAnswers(snapshot: SessionSnapshot, now: Date): boolean {
  if (snapshot.state !== "QUESTION_ACTIVE" || !snapshot.questionStartedAt) return false;
  const deadline = answerDeadline(snapshot);
  return (
    now.getTime() >= snapshot.questionStartedAt.getTime() &&
    !!deadline &&
    now.getTime() <= deadline.getTime()
  );
}

/** Response time measured from server timestamps, clamped to the time limit. */
export function responseMs(snapshot: SessionSnapshot, submittedAt: Date): number {
  if (!snapshot.questionStartedAt || !snapshot.questionEndsAt) return 0;
  const limit = snapshot.questionEndsAt.getTime() - snapshot.questionStartedAt.getTime();
  const elapsed = submittedAt.getTime() - snapshot.questionStartedAt.getTime();
  return Math.min(Math.max(0, elapsed), Math.max(0, limit));
}

/** The system event a sync request should apply now, if any. */
export function pendingSystemEvent(
  snapshot: SessionSnapshot,
  settings: GameSettings,
  now: Date,
  /** The current slide's type. */
  type: SlideType = "SINGLE_CHOICE",
): "DEADLINE" | "AUTO_ADVANCE" | null {
  if (snapshot.state === "QUESTION_ACTIVE") {
    // The host decides when a poll's results are shown.
    if (type === "POLL") return null;
    const deadline = answerDeadline(snapshot);
    return settings.revealMode === "AUTO" && deadline && now >= deadline ? "DEADLINE" : null;
  }
  // An intro countdown runs out whatever the auto-advance setting is.
  if (snapshot.state === "PRESENTING")
    return !snapshot.pausedAt && snapshot.phaseEndsAt && now >= snapshot.phaseEndsAt ? "AUTO_ADVANCE" : null;
  if (
    (snapshot.state === "ANSWER_REVEAL" || snapshot.state === "LEADERBOARD") &&
    settings.autoAdvance &&
    !snapshot.pausedAt &&
    snapshot.phaseEndsAt &&
    now >= snapshot.phaseEndsAt
  )
    return "AUTO_ADVANCE";
  return null;
}

const fail = (error: string): TransitionResult => ({ ok: false, error });

export function transition(
  snapshot: SessionSnapshot,
  event: GameEvent,
  actor: GameActor,
  context: TransitionContext,
): TransitionResult {
  const { now, settings } = context;
  if (isTerminal(snapshot.state)) return fail("This game has already finished.");
  if (HOST_EVENTS.has(event.type) && actor === "SYSTEM")
    return fail("Only the host can do this.");

  const typeAt = (index: number): SlideType => context.slideType?.(index) ?? "SINGLE_CHOICE";
  const lastIndex = snapshot.questionCount - 1;
  const phaseEnd = () =>
    settings.autoAdvance ? new Date(now.getTime() + settings.autoAdvanceSeconds * 1000) : null;

  const startQuestion = (index: number, extra: Partial<SessionPatch> = {}): TransitionResult => {
    const type = typeAt(index);
    if (isPresentation(type) || type === "LEADERBOARD")
      return {
        ok: true,
        event: index === 0 && snapshot.state === "LOBBY" ? QUIZ_EVENTS.GAME_STARTED : QUIZ_EVENTS.SLIDE_STARTED,
        startedIndex: index,
        patch: {
          state: type === "LEADERBOARD" ? "LEADERBOARD" : "PRESENTING",
          currentIndex: index,
          questionStartedAt: now,
          questionEndsAt: null,
          // A video plays for as long as it plays; the podium waits for the host.
          phaseEndsAt: type === "TITLE" || type === "IMAGE" ? phaseEnd() : null,
          pausedAt: null,
          ...extra,
        },
      };
    const seconds = type === "POLL" ? context.questionTimeLimitSeconds(index) : effectiveTimeLimitSeconds(context.questionTimeLimitSeconds(index), settings);
    return {
      ok: true,
      event: index === 0 ? QUIZ_EVENTS.GAME_STARTED : QUIZ_EVENTS.QUESTION_STARTED,
      startedIndex: index,
      patch: {
        state: "QUESTION_ACTIVE",
        currentIndex: index,
        questionStartedAt: now,
        questionEndsAt: new Date(now.getTime() + seconds * 1000),
        phaseEndsAt: null,
        pausedAt: null,
        ...extra,
      },
    };
  };

  const reveal = (): TransitionResult => ({
    ok: true,
    event: QUIZ_EVENTS.QUESTION_REVEALED,
    revealIndex: snapshot.currentIndex,
    patch: {
      state: "ANSWER_REVEAL",
      currentIndex: snapshot.currentIndex,
      questionStartedAt: snapshot.questionStartedAt,
      // Closing early (host reveal) also closes answering.
      questionEndsAt:
        snapshot.questionEndsAt && snapshot.questionEndsAt < now ? snapshot.questionEndsAt : now,
      phaseEndsAt: phaseEnd(),
      pausedAt: null,
    },
  });

  const complete = (): TransitionResult => ({
    ok: true,
    event: QUIZ_EVENTS.GAME_COMPLETED,
    patch: { ...pick(snapshot), state: "COMPLETED", phaseEndsAt: null, pausedAt: null, completedAt: now },
  });

  /** After the last slide: the final ranking, if anything was scored. */
  const finish = () => {
    for (let i = 0; i <= lastIndex; i++) if (isScored(typeAt(i))) return standings();
    return complete();
  };

  /** The standings between questions, or the closing ones after the last slide. */
  const standings = (): TransitionResult => ({
    ok: true,
    event: QUIZ_EVENTS.LEADERBOARD_UPDATED,
    patch: {
      ...pick(snapshot),
      state: "LEADERBOARD",
      phaseEndsAt: snapshot.currentIndex >= lastIndex ? null : phaseEnd(),
      pausedAt: null,
    },
  });
  /** Whether the ranking is shown before moving on from a scored slide. */
  const standingsDue = () => {
    const index = snapshot.currentIndex;
    // The final leaderboard slide comes next: don't show the ranking twice.
    if (typeAt(index + 1) === "LEADERBOARD") return false;
    let scoredBefore = 0;
    for (let i = 0; i < index; i++) if (isScored(typeAt(i))) scoredBefore++;
    return leaderboardDue(scoredBefore, Number.POSITIVE_INFINITY, settings.leaderboardFrequency);
  };

  const advance = (): TransitionResult => {
    if (snapshot.pausedAt) return fail("Resume the game first.");
    const isLast = snapshot.currentIndex >= lastIndex;
    if (snapshot.state === "PRESENTING") return isLast ? finish() : startQuestion(snapshot.currentIndex + 1);
    if (snapshot.state === "ANSWER_REVEAL") {
      if (isLast) return finish();
      if (isScored(typeAt(snapshot.currentIndex)) && standingsDue()) return standings();
      return startQuestion(snapshot.currentIndex + 1);
    }
    if (snapshot.state === "LEADERBOARD") {
      if (isLast) return complete();
      return startQuestion(snapshot.currentIndex + 1);
    }
    return fail("The next step is not available yet.");
  };

  switch (event.type) {
    case "START":
      if (snapshot.state !== "LOBBY") return fail("The game has already started.");
      if (snapshot.questionCount < 1) return fail("This quiz has no questions.");
      if (event.playerCount < settings.minPlayers)
        return fail("Not enough players have joined to start the game.");
      return startQuestion(0, { startedAt: now });

    case "REVEAL":
      if (snapshot.state !== "QUESTION_ACTIVE") return fail("There is no question to reveal.");
      return reveal();

    case "DEADLINE": {
      if (snapshot.state !== "QUESTION_ACTIVE") return fail("There is no running question.");
      if (settings.revealMode !== "AUTO" || typeAt(snapshot.currentIndex) === "POLL")
        return fail("Waiting for the host to reveal.");
      const deadline = answerDeadline(snapshot);
      if (!deadline || now < deadline) return fail("The question is still running.");
      return reveal();
    }

    case "ALL_ANSWERED":
      if (snapshot.state !== "QUESTION_ACTIVE") return fail("There is no running question.");
      if (settings.revealMode !== "AUTO" || typeAt(snapshot.currentIndex) === "POLL")
        return fail("Waiting for the host to reveal.");
      return reveal();

    case "CLOSE": {
      if (!isAcceptingAnswers(snapshot, now)) return fail("Answers are already closed.");
      // The grace period is for slow networks after a timer, not after this.
      const closed = new Date(now.getTime() - ANSWER_GRACE_MS - 1);
      return { ok: true, event: QUIZ_EVENTS.ANSWERS_CLOSED, patch: { ...pick(snapshot), questionEndsAt: closed } };
    }

    case "NEXT":
      return advance();

    case "PREVIOUS": {
      // Only between presentation slides: a question is never reopened.
      const index = snapshot.currentIndex - 1;
      if (snapshot.state !== "PRESENTING" || index < 0 || !isPresentation(typeAt(index)))
        return fail("You can only go back to a title, image or video slide.");
      return startQuestion(index);
    }

    case "AUTO_ADVANCE":
      if (pendingSystemEvent(snapshot, settings, now, typeAt(snapshot.currentIndex)) !== "AUTO_ADVANCE")
        return fail("Not ready to advance.");
      return advance();

    case "PAUSE":
      if (!settings.allowPause) return fail("Pausing is turned off for this game.");
      if (snapshot.state !== "PRESENTING" && snapshot.state !== "ANSWER_REVEAL" && snapshot.state !== "LEADERBOARD")
        return fail("You can pause between questions.");
      if (snapshot.pausedAt) return fail("The game is already paused.");
      return {
        ok: true,
        event: QUIZ_EVENTS.GAME_PAUSED,
        patch: { ...pick(snapshot), phaseEndsAt: null, pausedAt: now },
      };

    case "RESUME":
      if (!snapshot.pausedAt) return fail("The game is not paused.");
      return {
        ok: true,
        event: QUIZ_EVENTS.GAME_RESUMED,
        patch: {
          ...pick(snapshot),
          phaseEndsAt:
            typeAt(snapshot.currentIndex) === "VIDEO" ||
            (snapshot.state === "LEADERBOARD" && snapshot.currentIndex >= lastIndex)
              ? null
              : phaseEnd(),
          pausedAt: null,
        },
      };

    case "END":
      if (snapshot.state === "LOBBY") return fail("The game has not started; close the session instead.");
      return complete();

    case "CANCEL":
      return {
        ok: true,
        event: QUIZ_EVENTS.GAME_CANCELLED,
        patch: {
          ...pick(snapshot),
          state: "CANCELLED",
          phaseEndsAt: null,
          pausedAt: null,
          cancelledAt: now,
        },
      };
  }
}

function pick(snapshot: SessionSnapshot): SessionPatch {
  return {
    state: snapshot.state,
    currentIndex: snapshot.currentIndex,
    questionStartedAt: snapshot.questionStartedAt,
    questionEndsAt: snapshot.questionEndsAt,
    phaseEndsAt: snapshot.phaseEndsAt,
    pausedAt: snapshot.pausedAt,
  };
}
