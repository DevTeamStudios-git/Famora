"use server";

// Live game engine. Every operation:
//   1. resolves access (membership, `games` flag, permission),
//   2. scopes the session to the caller's family,
//   3. locks the session row and re-reads it inside a transaction,
//   4. validates the move with the pure state machine / settings rules,
//   5. persists with a conditional update on (state, stateVersion),
//   6. publishes a payload-light realtime notification (delivered on commit),
//   7. returns the caller's fresh, role-specific view.
// Time comes from Postgres. Scores are computed here and applied at reveal.

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma/client";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { hasPermission } from "@/lib/authorization/authorization";
import { generateJoinCode } from "@/lib/games/codes";
import {
  DISCONNECTED_AFTER_MS,
  HEARTBEAT_WRITE_INTERVAL_MS,
  HOST_IDLE_TAKEOVER_MS,
  QUIZ_LANGUAGE_CODES,
} from "@/lib/games/constants";
import { hostDefaultsPatch } from "@/lib/games/host-defaults";
import { assertQuizCan } from "@/server/games/quiz-access";
import { rankParticipants } from "@/lib/games/leaderboard";
import { drawAvatarToken, drawGameName, rerollGameNames } from "@/lib/games/names";
import type { SessionView } from "@/lib/games/projections";
import { secureRandomSource } from "@/lib/games/random";
import { applyQuestionResult, isAnswerCorrect, scoreAnswer, scoringRules } from "@/lib/games/scoring";
import {
  DEFAULT_GAME_SETTINGS,
  applySettingsPatch,
  parseGameSettings,
  type GameSettings,
} from "@/lib/games/settings";
import { buildSessionSnapshot } from "@/lib/games/snapshot";
import {
  isAcceptingAnswers,
  isTerminal,
  pendingSystemEvent,
  responseMs,
  transition,
  type GameActor,
  type GameEvent,
  type SessionSnapshot,
} from "@/lib/games/state-machine";
import { ACTIVITY_TYPES, QUIZ_EVENTS, type QuizEvent } from "@/lib/realtime/channels";
import { NOTIFICATION_TYPES } from "@/lib/realtime/registry";
import {
  createSessionSchema,
  hostActionSchema,
  joinSessionSchema,
  sessionIdSchema,
  submitAnswerSchema,
  updateSessionSettingsSchema,
} from "@/lib/validation/games";
import {
  GameError,
  canModerateGames,
  requireGameAccess,
  runGameAction,
  type GameAccess,
  type GameResult,
} from "@/server/games/access";
import { dbNow, lockSession, publishQuizEvent, type Tx } from "@/server/games/db";
import { loadQuestion, loadSession } from "@/server/games/load";
import { buildSessionView, type LoadedSession } from "@/server/games/views";
import { notifyFamily } from "@/server/notifications";
import { viewerFor } from "@/server/queries/games";
import { getT } from "@/lib/i18n/server";

const NOT_FOUND = "This game could not be found.";
const MOVED_ON = "The game moved on. Your screen has been refreshed.";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function snapshotOf(session: LoadedSession): SessionSnapshot {
  return {
    state: session.state,
    currentIndex: session.currentIndex,
    questionCount: session.questionCount,
    questionStartedAt: session.questionStartedAt,
    questionEndsAt: session.questionEndsAt,
    phaseEndsAt: session.phaseEndsAt,
    pausedAt: session.pausedAt,
  };
}

async function requireSession(tx: Tx, access: GameAccess, sessionId: string): Promise<LoadedSession> {
  const session = await loadSession(tx, access.familyId, sessionId);
  if (!session) throw new GameError(NOT_FOUND);
  return session;
}

async function lockedSession(tx: Tx, access: GameAccess, sessionId: string) {
  // Family check before taking the lock, so other families' rows are never locked.
  const exists = await tx.quizSession.findFirst({
    where: { id: sessionId, familyId: access.familyId },
    select: { id: true },
  });
  if (!exists) throw new GameError(NOT_FOUND);
  await lockSession(tx, sessionId);
  return requireSession(tx, access, sessionId);
}

async function currentView(tx: Tx, access: GameAccess, sessionId: string, now?: Date): Promise<SessionView> {
  const session = await requireSession(tx, access, sessionId);
  const question = await loadQuestion(tx, sessionId, session.currentIndex);
  const view = buildSessionView(session, question, viewerFor(access), now ?? (await dbNow(tx)));
  if (!view) throw new GameError("Join this game with its code first.");
  return view;
}

function activeParticipants(session: LoadedSession) {
  return session.participants.filter((p) => p.status !== "LEFT");
}

function myParticipant(session: LoadedSession, access: GameAccess) {
  return session.participants.find((p) => p.memberId === access.memberId && p.status !== "LEFT") ?? null;
}

async function memberIdentity(tx: Tx, access: GameAccess) {
  const member = await tx.familyMember.findFirst({
    where: { id: access.memberId, familyId: access.familyId, status: "ACTIVE" },
    select: { user: { select: { displayName: true, avatarUrl: true } } },
  });
  if (!member) throw new GameError("Your family membership is not active.");
  return member.user;
}

// Per-member limit on failed code lookups (process-local; codes are not
// credentials, this only slows down guessing within a family).
const failedJoins = new Map<string, number[]>();
const JOIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_FAILED_JOINS = 10;

function assertJoinAllowed(memberId: string, now: number) {
  const recent = (failedJoins.get(memberId) ?? []).filter((t) => now - t < JOIN_WINDOW_MS);
  failedJoins.set(memberId, recent);
  if (recent.length >= MAX_FAILED_JOINS)
    throw new GameError("Too many attempts. Wait a few minutes and try again.");
}

function recordFailedJoin(memberId: string, now: number) {
  failedJoins.set(memberId, [...(failedJoins.get(memberId) ?? []), now]);
}

/** Freezes the published quiz into the session (once, at START). */
async function freezeQuiz(tx: Tx, session: LoadedSession, settings: GameSettings): Promise<number> {
  if (!session.quizId) throw new GameError("The quiz for this game was removed.");
  const quiz = await tx.quiz.findFirst({
    where: { id: session.quizId, deletedAt: null, status: "PUBLISHED" },
    include: {
      questions: { orderBy: { position: "asc" }, include: { options: { orderBy: { position: "asc" } } } },
    },
  });
  if (!quiz) throw new GameError("This quiz is no longer published.");
  if (quiz.questions.length === 0) throw new GameError("This quiz has no questions.");
  await tx.quizSessionQuestion.deleteMany({ where: { sessionId: session.id } });
  const snapshot = buildSessionSnapshot(quiz.questions, settings, secureRandomSource());
  for (const q of snapshot)
    await tx.quizSessionQuestion.create({
      data: {
        sessionId: session.id,
        sourceQuestionId: q.sourceQuestionId,
        position: q.position,
        type: q.type,
        prompt: q.prompt,
        explanation: q.explanation,
        imagePath: q.imagePath,
        timeLimitSeconds: q.timeLimitSeconds,
        points: q.points,
        options: { create: q.options },
      },
    });
  return snapshot.length;
}

/** Applies a revealed question to every participant's totals (idempotent). */
async function scoreQuestion(tx: Tx, session: LoadedSession, index: number, now: Date) {
  const question = await loadQuestion(tx, session.id, index);
  if (!question || question.revealedAt) return;
  await tx.quizSessionQuestion.update({ where: { id: question.id }, data: { revealedAt: now } });
  const totals = session.participants.map((p) => {
    const answer = question.answers.find((a) => a.participantId === p.id) ?? null;
    return { p, next: applyQuestionResult(p, answer) };
  });
  const ranked = rankParticipants(
    totals.map(({ p, next }) => ({ id: p.id, score: next.score, correctCount: next.correctCount, totalResponseMs: next.totalResponseMs })),
  );
  for (const { p, next } of totals)
    await tx.quizParticipant.update({
      where: { id: p.id },
      data: { ...next, previousRank: p.rank, rank: ranked.find((r) => r.id === p.id)?.rank ?? null },
    });
  await tx.quizAnswer.updateMany({ where: { sessionQuestionId: question.id }, data: { scoredAt: now } });
}

/**
 * Validates and persists one state transition plus its side effects.
 * Returns null instead of throwing for system events that are not (or no
 * longer) applicable, so sync stays idempotent.
 */
async function applyTransition(
  tx: Tx,
  access: GameAccess,
  session: LoadedSession,
  event: GameEvent,
  actor: GameActor,
  now: Date,
): Promise<QuizEvent | null> {
  const settings = parseGameSettings(session.settings);
  let questionCount = session.questionCount;
  if (event.type === "START") {
    if (session.state !== "LOBBY") throw new GameError("The game has already started.");
    questionCount = await freezeQuiz(tx, session, settings);
  }
  const limits = new Map(
    (
      await tx.quizSessionQuestion.findMany({
        where: { sessionId: session.id },
        select: { position: true, timeLimitSeconds: true },
      })
    ).map((q) => [q.position, q.timeLimitSeconds]),
  );
  const result = transition({ ...snapshotOf(session), questionCount }, event, actor, {
    now,
    settings,
    questionTimeLimitSeconds: (index) => limits.get(index) ?? settings.timerSeconds,
  });
  if (!result.ok) {
    if (actor === "SYSTEM") return null;
    throw new GameError(result.error);
  }

  const updated = await tx.quizSession.updateMany({
    where: { id: session.id, state: session.state, stateVersion: session.stateVersion },
    data: { ...result.patch, questionCount, stateVersion: { increment: 1 } },
  });
  if (updated.count === 0) {
    if (actor === "SYSTEM") return null;
    throw new GameError(MOVED_ON);
  }

  if (result.startedIndex !== undefined)
    await tx.quizSessionQuestion.update({
      where: { sessionId_position: { sessionId: session.id, position: result.startedIndex } },
      data: { startedAt: result.patch.questionStartedAt, endsAt: result.patch.questionEndsAt },
    });
  if (result.revealIndex !== undefined) await scoreQuestion(tx, session, result.revealIndex, now);

  const t = await getT();
  const participantMemberIds = activeParticipants(session).map((p) => p.memberId);
  if (event.type === "START") {
    await tx.activityEvent.create({
      data: {
        familyId: access.familyId,
        type: ACTIVITY_TYPES.GAME_SESSION_STARTED,
        actorMemberId: access.memberId,
        targetType: "quiz_session",
        targetId: session.id,
        metadata: { title: session.quizTitle },
      },
    });
    // Only players who are not looking at the lobby right now are notified.
    const away = activeParticipants(session)
      .filter((p) => now.getTime() - p.lastSeenAt.getTime() > DISCONNECTED_AFTER_MS)
      .map((p) => p.memberId);
    if (away.length)
      await notifyFamily(tx, {
        familyId: access.familyId,
        actorUserId: access.user.id,
        memberIds: away,
        category: "games",
        type: NOTIFICATION_TYPES.GAME_SESSION_STARTED,
        title: t('"{title}" has started', { title: session.quizTitle }),
        body: t("Jump back in to play."),
        link: `/games/play/${session.id}`,
      });
  }
  if (result.patch.state === "COMPLETED") {
    await tx.activityEvent.create({
      data: {
        familyId: access.familyId,
        type: ACTIVITY_TYPES.GAME_COMPLETED,
        actorMemberId: access.memberId,
        targetType: "quiz_session",
        targetId: session.id,
        metadata: { title: session.quizTitle, players: participantMemberIds.length },
      },
    });
    if (participantMemberIds.length)
      await notifyFamily(tx, {
        familyId: access.familyId,
        actorUserId: access.user.id,
        memberIds: participantMemberIds,
        category: "games",
        type: NOTIFICATION_TYPES.GAME_RESULTS_READY,
        title: t('Results for "{title}" are ready', { title: session.quizTitle }),
        link: `/games/results/${session.id}`,
      });
  }
  if (actor === "MODERATOR")
    await tx.auditLog.create({
      data: {
        familyId: access.familyId,
        actorMemberId: access.memberId,
        actorRole: access.internalRole,
        action: `games.session.${event.type.toLowerCase()}`,
        targetType: "quiz_session",
        targetId: session.id,
      },
    });

  await publishQuizEvent(tx, session.id, result.event, session.stateVersion + 1);
  return result.event;
}

function revalidateSession(sessionId: string) {
  revalidatePath("/games");
  revalidatePath(`/games/results/${sessionId}`);
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

export async function createGameSession(
  rawInput: unknown,
): Promise<GameResult<{ sessionId: string; code: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.host");
    const input = createSessionSchema.parse(rawInput);
    const quiz = await prisma.quiz.findFirst({
      where: { id: input.quizId, familyId: access.familyId, deletedAt: null, status: "PUBLISHED" },
      select: {
        id: true,
        title: true,
        language: true,
        status: true,
        createdByMemberId: true,
        _count: { select: { questions: true } },
      },
    });
    if (!quiz) throw new GameError("Choose a published quiz to host.");
    // The quiz owner decides who may host it.
    await assertQuizCan(prisma, access, quiz, "HOST");
    if (quiz._count.questions === 0) throw new GameError("This quiz has no questions.");

    const language = (QUIZ_LANGUAGE_CODES as readonly string[]).includes(quiz.language)
      ? (quiz.language as GameSettings["language"])
      : DEFAULT_GAME_SETTINGS.language;
    // The host's own Playroom preferences (Settings → Playroom) come first,
    // then anything chosen for this particular game.
    const prefs = await prisma.userSettings.findUnique({
      where: { userId: access.user.id },
      select: { appearanceJson: true },
    });
    const saved = prefs?.appearanceJson as Record<string, unknown> | null | undefined;
    const settings = applySettingsPatch(
      { ...DEFAULT_GAME_SETTINGS, language },
      { ...hostDefaultsPatch(saved?.playroom), ...(input.settings ?? {}) },
      "LOBBY",
    );
    if (!settings.ok) throw new GameError(settings.error);

    let created: { id: string; code: string } | null = null;
    for (let attempt = 0; attempt < 6 && !created; attempt++) {
      try {
        created = await prisma.quizSession.create({
          data: {
            familyId: access.familyId,
            quizId: quiz.id,
            hostMemberId: access.memberId,
            code: generateJoinCode(),
            quizTitle: quiz.title || "Untitled quiz",
            questionCount: quiz._count.questions,
            settings: settings.settings,
          },
          select: { id: true, code: true },
        });
      } catch (error) {
        if ((error as { code?: string } | null)?.code !== "P2002") throw error;
      }
    }
    if (!created) throw new GameError("Couldn't create a joining code. Please try again.");

    const host = await memberIdentity(prisma, access);
    const t = await getT();
    await prisma.$transaction((tx) =>
      notifyFamily(tx, {
        familyId: access.familyId,
        actorUserId: access.user.id,
        category: "games",
        type: NOTIFICATION_TYPES.GAME_SESSION_INVITATION,
        title: t("{host} is hosting \"{title}\"", { host: host.displayName, title: quiz.title }),
        body: t("Join with code {code}.", { code: created!.code }),
        link: `/games/join?code=${created!.code}`,
      }),
    );
    revalidatePath("/games");
    return { sessionId: created.id, code: created.code };
  }, "Couldn't create the game. Please try again.");
}

export async function joinGameSession(
  rawInput: unknown,
): Promise<GameResult<{ sessionId: string; role: "HOST" | "PARTICIPANT"; reconnected: boolean }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.play");
    const started = Date.now();
    assertJoinAllowed(access.memberId, started);
    const { code } = joinSessionSchema.parse(rawInput);
    // Codes resolve only inside the caller's family: another family's code
    // is indistinguishable from a code that does not exist.
    const found = await prisma.quizSession.findFirst({
      where: { code, familyId: access.familyId },
      select: { id: true, hostMemberId: true, state: true },
    });
    if (!found) {
      recordFailedJoin(access.memberId, started);
      throw new GameError("No open game uses that code in your family. Check the code and try again.");
    }
    if (isTerminal(found.state)) throw new GameError("This game has already finished.");
    if (found.hostMemberId === access.memberId)
      return { sessionId: found.id, role: "HOST" as const, reconnected: true };

    return prisma.$transaction(async (tx) => {
      const session = await lockedSession(tx, access, found.id);
      if (isTerminal(session.state)) throw new GameError("This game has already finished.");
      const settings = parseGameSettings(session.settings);
      const now = await dbNow(tx);
      const existing = session.participants.find((p) => p.memberId === access.memberId);
      const active = activeParticipants(session);

      if (existing && existing.status !== "LEFT") {
        const wasAway = now.getTime() - existing.lastSeenAt.getTime() > DISCONNECTED_AFTER_MS;
        await tx.quizParticipant.update({ where: { id: existing.id }, data: { lastSeenAt: now } });
        if (wasAway)
          await publishQuizEvent(tx, session.id, QUIZ_EVENTS.PARTICIPANT_RECONNECTED, session.stateVersion);
        return { sessionId: session.id, role: "PARTICIPANT" as const, reconnected: true };
      }

      if (existing) {
        if (session.state !== "LOBBY" && !settings.allowReconnect)
          throw new GameError("Rejoining is turned off for this game.");
        if (active.length >= settings.maxPlayers) throw new GameError("This game is full.");
        const gameName =
          settings.nameMode === "RANDOM"
            ? (existing.gameName ?? drawGameName(active.flatMap((p) => p.gameName ?? []), secureRandomSource()))
            : existing.gameName;
        await tx.quizParticipant.update({
          where: { id: existing.id },
          data: { status: "ACTIVE", leftAt: null, lastSeenAt: now, gameName },
        });
        await publishQuizEvent(
          tx,
          session.id,
          session.state === "LOBBY" ? QUIZ_EVENTS.PARTICIPANT_JOINED : QUIZ_EVENTS.PARTICIPANT_RECONNECTED,
          session.stateVersion,
        );
        return { sessionId: session.id, role: "PARTICIPANT" as const, reconnected: true };
      }

      if (session.state !== "LOBBY") throw new GameError("This game has already started.");
      if (active.length >= settings.maxPlayers) throw new GameError("This game is full.");
      const me = await memberIdentity(tx, access);
      const random = secureRandomSource();
      await tx.quizParticipant.create({
        data: {
          sessionId: session.id,
          memberId: access.memberId,
          // Public projection only: display name and avatar, never a role.
          displayNameSnapshot: me.displayName,
          avatarPathSnapshot: me.avatarUrl,
          gameName:
            settings.nameMode === "RANDOM"
              ? drawGameName(session.participants.flatMap((p) => p.gameName ?? []), random)
              : null,
          avatarToken: drawAvatarToken(session.participants.map((p) => p.avatarToken), random),
          lastSeenAt: now,
        },
      });
      await publishQuizEvent(tx, session.id, QUIZ_EVENTS.PARTICIPANT_JOINED, session.stateVersion);
      return { sessionId: session.id, role: "PARTICIPANT" as const, reconnected: false };
    });
  }, "Couldn't join the game. Please try again.");
}

export async function leaveGameSession(rawInput: unknown): Promise<GameResult<{ sessionId: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.play");
    const { sessionId } = sessionIdSchema.parse(rawInput);
    await prisma.$transaction(async (tx) => {
      const session = await lockedSession(tx, access, sessionId);
      const me = myParticipant(session, access);
      if (!me) return;
      const now = await dbNow(tx);
      await tx.quizParticipant.update({
        where: { id: me.id },
        // A lobby name is released; once playing, the identity stays with the score.
        data: { status: "LEFT", leftAt: now, ...(session.state === "LOBBY" ? { gameName: null } : {}) },
      });
      await publishQuizEvent(tx, sessionId, QUIZ_EVENTS.PARTICIPANT_LEFT, session.stateVersion);
    });
    return { sessionId };
  });
}

/**
 * Idempotent heartbeat + reconciliation. Applies an expired deadline or an
 * auto-advance if one is due (any connected client may trigger it, but only
 * deadline-driven moves), then returns the caller's view.
 */
export async function syncGameSession(rawInput: unknown): Promise<GameResult<SessionView>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.play");
    const { sessionId } = sessionIdSchema.parse(rawInput);
    return prisma.$transaction(async (tx) => {
      let session = await requireSession(tx, access, sessionId);
      let now = await dbNow(tx);
      const isHost = session.hostMemberId === access.memberId;
      const me = myParticipant(session, access);
      if (!isHost && !me && !canModerateGames(access))
        throw new GameError("Join this game with its code first.");

      if (pendingSystemEvent(snapshotOf(session), parseGameSettings(session.settings), now)) {
        await lockSession(tx, sessionId);
        session = await requireSession(tx, access, sessionId);
        now = await dbNow(tx);
        const pending = pendingSystemEvent(snapshotOf(session), parseGameSettings(session.settings), now);
        if (pending) await applyTransition(tx, access, session, { type: pending }, "SYSTEM", now);
      }

      if (isHost && now.getTime() - session.hostLastSeenAt.getTime() > HEARTBEAT_WRITE_INTERVAL_MS)
        await tx.quizSession.update({ where: { id: sessionId }, data: { hostLastSeenAt: now } });
      if (me && now.getTime() - me.lastSeenAt.getTime() > HEARTBEAT_WRITE_INTERVAL_MS) {
        await tx.quizParticipant.update({ where: { id: me.id }, data: { lastSeenAt: now } });
        if (now.getTime() - me.lastSeenAt.getTime() > DISCONNECTED_AFTER_MS)
          await publishQuizEvent(tx, sessionId, QUIZ_EVENTS.PARTICIPANT_RECONNECTED, session.stateVersion);
      }
      return currentView(tx, access, sessionId, now);
    });
  }, "Couldn't refresh the game.");
}

// ---------------------------------------------------------------------------
// Host controls
// ---------------------------------------------------------------------------

async function requireHost(tx: Tx, access: GameAccess, sessionId: string) {
  const session = await lockedSession(tx, access, sessionId);
  if (session.hostMemberId !== access.memberId || !hasPermission(access.membership, "games.host"))
    throw new GameError("Only the host can change this game.");
  return session;
}

export async function updateGameSettings(rawInput: unknown): Promise<GameResult<SessionView>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.host");
    const input = updateSessionSettingsSchema.parse(rawInput);
    return prisma.$transaction(async (tx) => {
      const session = await requireHost(tx, access, input.sessionId);
      const current = parseGameSettings(session.settings);
      const change = applySettingsPatch(current, input.settings, session.state);
      if (!change.ok) throw new GameError(change.error);
      if (change.changed.length === 0) return currentView(tx, access, session.id);
      const active = activeParticipants(session);
      if (change.settings.maxPlayers < active.length) {
        const t = await getT();
        throw new GameError(
          t("{count} players have already joined; raise the maximum.", { count: active.length }),
        );
      }

      if (change.changed.includes("nameMode")) {
        await tx.quizParticipant.updateMany({ where: { sessionId: session.id }, data: { gameName: null } });
        if (change.settings.nameMode === "RANDOM")
          for (const [id, gameName] of rerollGameNames(
            active.map((p) => ({ id: p.id, gameName: null })),
            secureRandomSource(),
          ))
            await tx.quizParticipant.update({ where: { id }, data: { gameName } });
      }
      const updated = await tx.quizSession.updateMany({
        where: { id: session.id, stateVersion: session.stateVersion },
        data: { settings: change.settings, stateVersion: { increment: 1 } },
      });
      if (updated.count === 0) throw new GameError(MOVED_ON);
      await publishQuizEvent(tx, session.id, QUIZ_EVENTS.SETTINGS_UPDATED, session.stateVersion + 1);
      return currentView(tx, access, session.id);
    });
  }, "Couldn't save the settings.");
}

/** Lobby-only: gives every player a fresh random name. */
export async function rerollGameNamesAction(rawInput: unknown): Promise<GameResult<SessionView>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.host");
    const { sessionId } = sessionIdSchema.parse(rawInput);
    return prisma.$transaction(async (tx) => {
      const session = await requireHost(tx, access, sessionId);
      if (session.state !== "LOBBY")
        throw new GameError("Names are locked once the game starts.");
      if (parseGameSettings(session.settings).nameMode !== "RANDOM")
        throw new GameError("Turn on randomized names first.");
      const active = activeParticipants(session);
      const names = rerollGameNames(active, secureRandomSource());
      // Clear first so swapped names never collide with the unique index.
      await tx.quizParticipant.updateMany({ where: { sessionId }, data: { gameName: null } });
      for (const [id, gameName] of names) await tx.quizParticipant.update({ where: { id }, data: { gameName } });
      await publishQuizEvent(tx, sessionId, QUIZ_EVENTS.NAMES_REROLLED, session.stateVersion);
      return currentView(tx, access, sessionId);
    });
  }, "Couldn't re-roll the names.");
}

/** START / REVEAL / NEXT / PAUSE / RESUME / END / CANCEL. */
export async function hostGameAction(rawInput: unknown): Promise<GameResult<SessionView>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.play");
    const input = hostActionSchema.parse(rawInput);
    const view = await prisma.$transaction(async (tx) => {
      const session = await lockedSession(tx, access, input.sessionId);
      let actor: GameActor;
      if (session.hostMemberId === access.memberId && hasPermission(access.membership, "games.host"))
        actor = "HOST";
      else if (canModerateGames(access) && (input.action === "END" || input.action === "CANCEL"))
        actor = "MODERATOR";
      else throw new GameError("Only the host can control this game.");
      if (input.expectedVersion !== undefined && input.expectedVersion !== session.stateVersion)
        throw new GameError(MOVED_ON);

      const now = await dbNow(tx);
      const event: GameEvent =
        input.action === "START"
          ? { type: "START", playerCount: activeParticipants(session).length }
          : { type: input.action };
      await applyTransition(tx, access, session, event, actor, now);
      return currentView(tx, access, session.id);
    });
    if (view.state === "COMPLETED" || view.state === "CANCELLED") revalidateSession(view.sessionId);
    return view;
  }, "Couldn't update the game.");
}

/**
 * Host recovery: a games moderator may take over at any time; a participant
 * with games.host may take over once the host has been idle long enough.
 */
export async function takeOverGameHost(rawInput: unknown): Promise<GameResult<SessionView>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.play");
    const { sessionId } = sessionIdSchema.parse(rawInput);
    return prisma.$transaction(async (tx) => {
      const session = await lockedSession(tx, access, sessionId);
      if (isTerminal(session.state)) throw new GameError("This game has already finished.");
      if (session.hostMemberId === access.memberId) return currentView(tx, access, sessionId);
      const now = await dbNow(tx);
      const moderator = canModerateGames(access);
      if (!moderator) {
        if (!hasPermission(access.membership, "games.host") || !myParticipant(session, access))
          throw new GameError("Only players who can host may take over.");
        if (now.getTime() - session.hostLastSeenAt.getTime() <= HOST_IDLE_TAKEOVER_MS)
          throw new GameError("The host is still connected.");
      }
      const updated = await tx.quizSession.updateMany({
        where: { id: sessionId, stateVersion: session.stateVersion },
        data: { hostMemberId: access.memberId, hostLastSeenAt: now, stateVersion: { increment: 1 } },
      });
      if (updated.count === 0) throw new GameError(MOVED_ON);
      await tx.auditLog.create({
        data: {
          familyId: access.familyId,
          actorMemberId: access.memberId,
          actorRole: access.internalRole,
          action: "games.session.takeover",
          targetType: "quiz_session",
          targetId: sessionId,
          metadata: { previousHostMemberId: session.hostMemberId, viaModeration: moderator },
        },
      });
      await publishQuizEvent(tx, sessionId, QUIZ_EVENTS.HOST_CHANGED, session.stateVersion + 1);
      return currentView(tx, access, sessionId, now);
    });
  }, "Couldn't take over hosting.");
}

/**
 * Short-lived signed URL for the image of the question that is live right
 * now. Only the current question's image is signed (never a future one), only
 * for the host, a registered player or a moderator, and only inside the
 * family's storage folder.
 */
export async function signCurrentQuestionImage(rawInput: unknown): Promise<GameResult<{ url: string | null }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.play");
    const { sessionId } = sessionIdSchema.parse(rawInput);
    const session = await loadSession(prisma, access.familyId, sessionId);
    if (!session) throw new GameError(NOT_FOUND);
    const allowed =
      session.hostMemberId === access.memberId || !!myParticipant(session, access) || canModerateGames(access);
    if (!allowed) throw new GameError("Join this game with its code first.");
    if (session.state === "LOBBY" || isTerminal(session.state)) return { url: null };
    const question = await loadQuestion(prisma, sessionId, session.currentIndex);
    const path = question?.imagePath;
    if (!path || !path.startsWith(`${access.familyId}/quizzes/`)) return { url: null };
    const { data } = await (await getSupabaseServerClient()).storage.from("families").createSignedUrl(path, 60 * 30);
    return { url: data?.signedUrl ?? null };
  });
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

const ANSWER_LOCKED = "You already answered this question.";

export async function submitGameAnswer(
  rawInput: unknown,
): Promise<GameResult<{ sessionQuestionId: string; optionIds: string[] }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.play");
    // Only ids are accepted; any score, timestamp or correctness is stripped.
    const input = submitAnswerSchema.parse(rawInput);
    try {
      return await prisma.$transaction(async (tx) => {
        const session = await lockedSession(tx, access, input.sessionId);
        const me = myParticipant(session, access);
        if (!me) throw new GameError("Join this game with its code first.");
        const now = await dbNow(tx);
        const question = await loadQuestion(tx, session.id, session.currentIndex);
        if (session.state !== "QUESTION_ACTIVE" || !question || question.id !== input.sessionQuestionId)
          throw new GameError("This question is closed.");
        const snapshot = snapshotOf(session);
        if (!isAcceptingAnswers(snapshot, now))
          throw new GameError("Time's up. Your answer arrived too late.");
        if (question.answers.some((a) => a.participantId === me.id)) throw new GameError(ANSWER_LOCKED);

        const validIds = new Set(question.options.map((o) => o.id));
        if (!input.optionIds.every((id) => validIds.has(id)))
          throw new GameError("That answer is not part of this question.");
        if (question.type !== "MULTIPLE_SELECT" && input.optionIds.length !== 1)
          throw new GameError("Choose one answer.");

        const settings = parseGameSettings(session.settings);
        const correct = isAnswerCorrect(
          question.type,
          input.optionIds,
          question.options.filter((o) => o.isCorrect).map((o) => o.id),
        );
        const elapsed = responseMs(snapshot, now);
        const { points } = scoreAnswer({
          isCorrect: correct,
          questionPoints: question.points,
          responseMs: elapsed,
          timeLimitMs: snapshot.questionEndsAt!.getTime() - snapshot.questionStartedAt!.getTime(),
          streakBefore: me.streak,
          rules: scoringRules(settings),
        });
        await tx.quizAnswer.create({
          data: {
            sessionId: session.id,
            participantId: me.id,
            sessionQuestionId: question.id,
            submittedAt: now,
            responseMs: elapsed,
            isCorrect: correct,
            points,
            selections: { create: input.optionIds.map((optionId) => ({ optionId })) },
          },
        });
        await tx.quizParticipant.update({ where: { id: me.id }, data: { lastSeenAt: now } });
        await publishQuizEvent(tx, session.id, QUIZ_EVENTS.ANSWER_RECEIVED, session.stateVersion);

        // Everyone connected has answered → reveal now (automatic reveal only).
        const waitingFor = activeParticipants(session).filter(
          (p) =>
            p.id !== me.id &&
            now.getTime() - p.lastSeenAt.getTime() <= DISCONNECTED_AFTER_MS &&
            !question.answers.some((a) => a.participantId === p.id),
        );
        if (waitingFor.length === 0 && settings.revealMode === "AUTO")
          await applyTransition(tx, access, session, { type: "ALL_ANSWERED" }, "SYSTEM", now);

        return { sessionQuestionId: question.id, optionIds: input.optionIds };
      });
    } catch (error) {
      if ((error as { code?: string } | null)?.code === "P2002") throw new GameError(ANSWER_LOCKED);
      throw error;
    }
  }, "Couldn't send your answer. Please try again.");
}
