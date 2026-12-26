import "server-only";

// Read side of Famora Play: quiz library, quiz details, history and live/
// finished game views. All reads go through requireGameAccess and are scoped
// to the caller's family. What each person sees of a quiz follows its owner's
// sharing rules (src/lib/games/quiz-permissions.ts): the library lists quizzes
// they may VIEW, questions need PREVIEW, and answer keys need EDIT.

import { prisma } from "@/lib/prisma/client";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { hasPermission } from "@/lib/authorization/authorization";
import {
  BUILT_IN_CATEGORIES,
  TERMINAL_STATES,
  categoryLabel,
  estimateQuizDurationSeconds,
  type QuizStatus,
} from "@/lib/games/constants";
import { rankParticipants } from "@/lib/games/leaderboard";
import { readContent, takesAnswers, withoutAnswer, type SlideContent, type SlideType } from "@/lib/games/builder/slides";
import type { ResultsView, SessionView } from "@/lib/games/projections";
import {
  GameError,
  canModerateGames,
  requireGameAccess,
  runGameAction,
  type GameAccess,
  type GameResult,
} from "@/server/games/access";
import { notInGame } from "@/server/games/players";
import { loadAllQuestions, loadQuestion, loadSession } from "@/server/games/load";
import { buildResultsView, buildSessionView, playerName, type Viewer } from "@/server/games/views";
import { loadQuizRules, quizAbilities, quizViewer, subjectOf } from "@/server/games/quiz-access";

export type QuizCard = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  categoryLabel: string;
  language: string;
  accentColor: string | null;
  coverImagePath: string | null;
  status: QuizStatus;
  creatorName: string;
  isMine: boolean;
  /** Scored slides and polls. */
  questionCount: number;
  slideCount: number;
  estimatedSeconds: number;
  completedSessions: number;
  lastPlayedAt: string | null;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
  canHost: boolean;
  canPreview: boolean;
  canDuplicate: boolean;
  /** May change the sharing rules (owner, MANAGE share, or moderator). */
  canManage: boolean;
};

export type QuizDetail = Omit<QuizCard, "completedSessions" | "lastPlayedAt"> & {
  /** True when the caller may see correct answers (creator / moderator). */
  includesAnswers: boolean;
  questions: {
    id: string;
    type: SlideType;
    prompt: string;
    description: string | null;
    content: SlideContent;
    explanation: string | null;
    imagePath: string | null;
    timeLimitSeconds: number;
    points: number;
    position: number;
    options: {
      id: string;
      text: string;
      position: number;
      isCorrect?: boolean;
      description: string | null;
      imagePath: string | null;
    }[];
  }[];
};

export function viewerFor(access: GameAccess): Viewer {
  return {
    memberId: access.memberId,
    canModerate: canModerateGames(access),
    canHost: hasPermission(access.membership, "games.host"),
  };
}

/** Candidate quizzes; each is then filtered by its sharing rules. */
function familyQuizWhere(access: GameAccess) {
  return { familyId: access.familyId, deletedAt: null };
}

/** UI flags from the sharing rules. Deleting is owner or moderator only. */
function quizFlags(
  access: GameAccess,
  quiz: { createdByMemberId: string | null; status: QuizStatus },
  abilities: ReturnType<typeof quizAbilities>,
  questionCount: number,
) {
  return {
    canEdit: abilities.EDIT,
    canDelete:
      hasPermission(access.membership, "games.create") &&
      (quiz.createdByMemberId === access.memberId || canModerateGames(access)),
    canHost: abilities.HOST && questionCount > 0,
    canPreview: abilities.PREVIEW,
    canDuplicate: abilities.DUPLICATE,
    canManage: abilities.MANAGE,
  };
}

export async function listQuizLibrary(
  filter: { search?: string; category?: string } = {},
): Promise<QuizCard[]> {
  const access = await requireGameAccess("games.read");
  const search = filter.search?.trim().slice(0, 100);
  const quizzes = await prisma.quiz.findMany({
    where: {
      ...familyQuizWhere(access),
      ...(filter.category ? { category: filter.category } : {}),
      ...(search
        ? {
            AND: [
              {
                OR: [
                  { title: { contains: search, mode: "insensitive" as const } },
                  { description: { contains: search, mode: "insensitive" as const } },
                ],
              },
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: {
      createdBy: { select: { user: { select: { displayName: true } } } },
      questions: { select: { type: true, content: true, timeLimitSeconds: true } },
      sessions: {
        where: { state: "COMPLETED" },
        select: { completedAt: true },
        orderBy: { completedAt: "desc" },
      },
    },
  });
  const rules = await loadQuizRules(quizzes.map((q) => q.id));
  const viewer = quizViewer(access);
  return quizzes.flatMap((quiz) => {
    const abilities = quizAbilities(viewer, subjectOf(quiz, rules.get(quiz.id)!));
    if (!abilities.VIEW) return [];
    return [{
    id: quiz.id,
    title: quiz.title || "Untitled quiz",
    description: quiz.description,
    category: quiz.category,
    categoryLabel: categoryLabel(quiz.category),
    language: quiz.language,
    accentColor: quiz.accentColor,
    coverImagePath: quiz.coverImagePath,
    status: quiz.status,
    creatorName: quiz.createdBy?.user.displayName ?? "Former member",
    isMine: quiz.createdByMemberId === access.memberId,
    questionCount: quiz.questions.filter((q) => takesAnswers(q.type)).length,
    slideCount: quiz.questions.length,
    estimatedSeconds: estimateQuizDurationSeconds(quiz.questions),
    completedSessions: quiz.sessions.length,
    lastPlayedAt: quiz.sessions[0]?.completedAt?.toISOString() ?? null,
    updatedAt: quiz.updatedAt.toISOString(),
    ...quizFlags(access, quiz, abilities, quiz.questions.length),
  }];
  });
}

/**
 * Quiz details. `mode: "edit"` requires edit rights and includes answers;
 * `mode: "preview"` includes answers only for people who could edit anyway.
 */
export async function getQuiz(quizId: string, mode: "preview" | "edit" = "preview"): Promise<QuizDetail> {
  const access = await requireGameAccess(mode === "edit" ? "games.create" : "games.read");
  const quiz = await prisma.quiz.findFirst({
    where: { id: quizId, ...familyQuizWhere(access) },
    include: {
      createdBy: { select: { user: { select: { displayName: true } } } },
      questions: {
        orderBy: { position: "asc" },
        include: { options: { orderBy: { position: "asc" } } },
      },
    },
  });
  if (!quiz) throw new GameError("This quiz could not be found.");
  const rules = (await loadQuizRules([quiz.id])).get(quiz.id)!;
  const abilities = quizAbilities(quizViewer(access), subjectOf(quiz, rules));
  if (!abilities.VIEW) throw new GameError("This quiz could not be found.");
  const flags = quizFlags(access, quiz, abilities, quiz.questions.length);
  const canEdit = flags.canEdit;
  if (mode === "edit" && !canEdit) throw new GameError("You can't edit this quiz.");
  // Without PREVIEW the page shows the quiz card only, not its questions.
  const shownQuestions = abilities.PREVIEW ? quiz.questions : [];
  return {
    id: quiz.id,
    title: quiz.title,
    description: quiz.description,
    category: quiz.category,
    categoryLabel: categoryLabel(quiz.category),
    language: quiz.language,
    accentColor: quiz.accentColor,
    coverImagePath: quiz.coverImagePath,
    status: quiz.status,
    creatorName: quiz.createdBy?.user.displayName ?? "Former member",
    isMine: quiz.createdByMemberId === access.memberId,
    questionCount: quiz.questions.filter((q) => takesAnswers(q.type)).length,
    slideCount: quiz.questions.length,
    estimatedSeconds: estimateQuizDurationSeconds(quiz.questions),
    updatedAt: quiz.updatedAt.toISOString(),
    ...flags,
    includesAnswers: canEdit,
    questions: shownQuestions.map((q) => ({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      description: q.description,
      content: canEdit ? readContent(q.type, q.content) : withoutAnswer(q.type, q.content),
      explanation: canEdit ? q.explanation : null,
      imagePath: q.imagePath,
      timeLimitSeconds: q.timeLimitSeconds,
      points: q.points,
      position: q.position,
      // A puzzle's own order is its answer: readers get it mixed (by id).
      options: (q.type === "PUZZLE" && !canEdit
        ? [...q.options].sort((a, b) => (a.id < b.id ? -1 : 1))
        : q.options
      ).map((o, position) => ({
        id: o.id,
        text: o.text,
        position,
        description: o.description,
        imagePath: o.imagePath,
        ...(canEdit ? { isCorrect: o.isCorrect } : {}),
      })),
    })),
  };
}

export async function listQuizCategories() {
  const access = await requireGameAccess("games.read");
  const custom = await prisma.quizCategory.findMany({
    where: { familyId: access.familyId },
    orderBy: { name: "asc" },
    select: { id: true, name: true, createdByMemberId: true },
  });
  return {
    builtIn: BUILT_IN_CATEGORIES.map((c) => ({ key: c.key, label: c.label })),
    custom: custom.map((c) => ({
      id: c.id,
      name: c.name,
      canDelete: canModerateGames(access) || c.createdByMemberId === access.memberId,
    })),
  };
}

export type RecentGame = {
  sessionId: string;
  quizTitle: string;
  completedAt: string;
  playerCount: number;
  winnerNames: string[];
  topScores: { name: string; score: number; rank: number }[];
};

/** Completed family games, newest first, for the dashboard and history. */
export async function listRecentGames(limit = 10, before?: Date): Promise<RecentGame[]> {
  const access = await requireGameAccess("games.read");
  const sessions = await prisma.quizSession.findMany({
    where: { familyId: access.familyId, state: "COMPLETED", ...(before ? { completedAt: { lt: before } } : {}) },
    orderBy: { completedAt: "desc" },
    take: Math.min(Math.max(1, limit), 50),
    select: {
      id: true,
      quizTitle: true,
      completedAt: true,
      participants: {
        where: { removedAt: null, OR: [{ status: { not: "LEFT" } }, { answeredCount: { gt: 0 } }] },
        select: {
          id: true,
          displayNameSnapshot: true,
          gameName: true,
          score: true,
          correctCount: true,
          answeredCount: true,
          totalResponseMs: true,
        },
      },
    },
  });
  return sessions.map((session) => {
    const ranked = rankParticipants(
      session.participants.map((p) => ({ ...p, name: playerName(p) })),
    );
    return {
      sessionId: session.id,
      quizTitle: session.quizTitle,
      completedAt: (session.completedAt ?? new Date(0)).toISOString(),
      playerCount: ranked.length,
      winnerNames: ranked.filter((r) => r.rank === 1 && ranked.some((x) => x.answeredCount > 0)).map((r) => r.name),
      topScores: ranked.slice(0, 5).map((r) => ({ name: r.name, score: r.score, rank: r.rank })),
    };
  });
}

export type ActiveGame = {
  sessionId: string;
  quizTitle: string;
  code: string;
  state: string;
  role: "HOST" | "PARTICIPANT";
};

/** Unfinished games the caller hosts or plays in (for "Continue playing"). */
export async function listMyActiveGames(): Promise<ActiveGame[]> {
  const access = await requireGameAccess("games.read");
  const sessions = await prisma.quizSession.findMany({
    where: {
      familyId: access.familyId,
      state: { notIn: [...TERMINAL_STATES] },
      OR: [
        { hostMemberId: access.memberId },
        { participants: { some: { memberId: access.memberId, status: { not: "LEFT" } } } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { id: true, quizTitle: true, code: true, state: true, hostMemberId: true },
  });
  return sessions.map((s) => ({
    sessionId: s.id,
    quizTitle: s.quizTitle,
    code: s.code,
    state: s.state,
    role: s.hostMemberId === access.memberId ? "HOST" : "PARTICIPANT",
  }));
}

/** Read-only view of a live game for the caller's role (no reconciliation). */
export async function getSessionView(sessionId: string): Promise<GameResult<SessionView>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.play");
    const session = await loadSession(prisma, access.familyId, sessionId);
    if (!session) throw new GameError("This game could not be found.");
    const question = await loadQuestion(prisma, sessionId, session.currentIndex);
    const view = buildSessionView(session, question, viewerFor(access), new Date());
    if (!view) throw notInGame(session, access.memberId);
    return view;
  });
}

/** Final results of a finished game; any family member with games.read. */
export async function getResults(sessionId: string): Promise<GameResult<ResultsView>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.read");
    const session = await loadSession(prisma, access.familyId, sessionId);
    if (!session) throw new GameError("This game could not be found.");
    if (session.state !== "COMPLETED" && session.state !== "CANCELLED")
      throw new GameError("This game is still in progress.");
    const questions = await loadAllQuestions(prisma, sessionId);
    const results = buildResultsView(
      session as typeof session & { state: "COMPLETED" | "CANCELLED" },
      questions,
      viewerFor(access),
      new Date(),
    );
    // The maps of pin slides that were revealed, so the answer can be shown.
    const paths = results.questions.flatMap((q) => (q.pin?.imagePath ? [q.pin.imagePath] : []));
    if (paths.length) {
      const urls = await signQuizImages(paths);
      for (const q of results.questions) if (q.pin?.imagePath) q.pin.imageUrl = urls[q.pin.imagePath] ?? null;
    }
    return results;
  });
}

/**
 * Short-lived signed URLs for quiz images, keyed by storage path. Only paths
 * inside the caller's family folder are signed; storage RLS applies too.
 */
export async function signQuizImages(paths: readonly (string | null | undefined)[]): Promise<Record<string, string>> {
  const access = await requireGameAccess("games.read");
  const prefix = `${access.familyId}/quizzes/`;
  const wanted = [...new Set(paths.filter((p): p is string => !!p && p.startsWith(prefix)))];
  if (!wanted.length) return {};
  const { data } = await (await getSupabaseServerClient()).storage
    .from("families")
    .createSignedUrls(wanted, 60 * 60);
  const signed: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) signed[d.path] = d.signedUrl;
  return signed;
}
