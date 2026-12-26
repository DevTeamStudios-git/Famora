import "server-only";

// Loaders that turn database rows into the plain shapes the pure view
// builders (views.ts) expect. Every query is scoped by family.

import type { Tx } from "@/server/games/db";
import { hostBlocks } from "@/server/games/host-blocks";
import type { LoadedQuestion, LoadedSession } from "@/server/games/views";

type Db = Pick<Tx, "quizSession" | "quizSessionQuestion">;

const participantSelect = {
  id: true,
  memberId: true,
  displayNameSnapshot: true,
  avatarPathSnapshot: true,
  gameName: true,
  avatarToken: true,
  avatarConfig: true,
  score: true,
  correctCount: true,
  incorrectCount: true,
  answeredCount: true,
  streak: true,
  maxStreak: true,
  totalResponseMs: true,
  rank: true,
  previousRank: true,
  status: true,
  lastSeenAt: true,
  removedAt: true,
} as const;

const questionInclude = {
  options: {
    orderBy: { position: "asc" },
    select: { id: true, text: true, isCorrect: true, position: true, description: true, imagePath: true, correctPosition: true },
  },
  answers: {
    select: {
      participantId: true,
      isCorrect: true,
      points: true,
      responseMs: true,
      pinX: true,
      pinY: true,
      selections: { select: { optionId: true, position: true } },
    },
  },
} as const;

export async function loadSession(
  db: Db,
  familyId: string,
  sessionId: string,
): Promise<LoadedSession | null> {
  const row = await db.quizSession.findFirst({
    where: { id: sessionId, familyId },
    include: {
      host: { select: { user: { select: { displayName: true } }, ...hostBlocks.select } },
      participants: { orderBy: { joinedAt: "asc" }, select: participantSelect },
      questions: { orderBy: { position: "asc" }, select: { type: true, content: true, timeLimitSeconds: true } },
    },
  });
  if (!row) return null;
  const { host, questions, ...session } = row;
  return { ...session, slides: questions, hostName: host?.user.displayName ?? "Host", host: { blockedPlayers: host?.blockedPlayers ?? [] } };
}

export async function loadQuestion(
  db: Db,
  sessionId: string,
  position: number,
): Promise<LoadedQuestion | null> {
  if (position < 0) return null;
  return db.quizSessionQuestion.findUnique({
    where: { sessionId_position: { sessionId, position } },
    select: {
      id: true,
      position: true,
      type: true,
      prompt: true,
      description: true,
      content: true,
      explanation: true,
      imagePath: true,
      timeLimitSeconds: true,
      points: true,
      revealedAt: true,
      ...questionInclude,
    },
  });
}

export async function loadAllQuestions(db: Db, sessionId: string): Promise<LoadedQuestion[]> {
  return db.quizSessionQuestion.findMany({
    where: { sessionId },
    orderBy: { position: "asc" },
    select: {
      id: true,
      position: true,
      type: true,
      prompt: true,
      description: true,
      content: true,
      explanation: true,
      imagePath: true,
      timeLimitSeconds: true,
      points: true,
      revealedAt: true,
      ...questionInclude,
    },
  });
}
