import "server-only";

// Server side of quiz ownership and sharing. Loads a quiz's sharing rules
// and answers "may this member do X with this quiz?" through quizCan, so the
// library, details page, builder, duplicate, delete and hosting all agree.

import { hasPermission } from "@/lib/authorization/authorization";
import { prisma } from "@/lib/prisma/client";
import {
  quizAbilities,
  quizCan,
  resolveQuizRules,
  type QuizAction,
  type QuizRules,
  type QuizSubject,
  type QuizViewer,
} from "@/lib/games/quiz-permissions";
import { GameError, canModerateGames, type GameAccess } from "@/server/games/access";

type Db = Pick<typeof prisma, "quizShare" | "auditLog">;

export function quizViewer(access: GameAccess): QuizViewer {
  return {
    memberId: access.memberId,
    isModerator: canModerateGames(access),
    hasRole: (permission) => hasPermission(access.membership, permission),
  };
}

/** Sharing rules for many quizzes at once (defaults where nothing is stored). */
export async function loadQuizRules(quizIds: readonly string[], db: Db = prisma): Promise<Map<string, QuizRules>> {
  const rows = quizIds.length
    ? await db.quizShare.findMany({
        where: { quizId: { in: [...quizIds] } },
        select: { quizId: true, action: true, scope: true, members: { select: { memberId: true } } },
      })
    : [];
  const byQuiz = new Map<string, typeof rows>();
  for (const row of rows) byQuiz.set(row.quizId, [...(byQuiz.get(row.quizId) ?? []), row]);
  return new Map(
    quizIds.map((id) => [
      id,
      resolveQuizRules(
        (byQuiz.get(id) ?? []).map((r) => ({
          action: r.action,
          scope: r.scope,
          memberIds: r.members.map((m) => m.memberId),
        })),
      ),
    ]),
  );
}

export function subjectOf(
  quiz: { createdByMemberId: string | null; status: QuizSubject["status"] },
  rules: QuizRules,
): QuizSubject {
  return { ownerMemberId: quiz.createdByMemberId, status: quiz.status, rules };
}

const DENIED: Record<QuizAction, string> = {
  VIEW: "This quiz could not be found.",
  PREVIEW: "The owner hasn't shared these questions with you.",
  HOST: "You can't host this quiz.",
  DUPLICATE: "You can't copy this quiz.",
  EDIT: "You can't edit this quiz.",
  MANAGE: "You can't change who can use this quiz.",
};

/**
 * Throws unless the caller may do `action`. When a moderator acts on someone
 * else's quiz only because of their override, the action is audited.
 */
export async function assertQuizCan(
  db: Db,
  access: GameAccess,
  quiz: { id: string; title?: string; createdByMemberId: string | null; status: QuizSubject["status"] },
  action: QuizAction,
): Promise<QuizRules> {
  const rules = (await loadQuizRules([quiz.id], db)).get(quiz.id)!;
  const viewer = quizViewer(access);
  const subject = subjectOf(quiz, rules);
  if (!quizCan(viewer, subject, action)) throw new GameError(DENIED[action]);
  const isOwner = quiz.createdByMemberId === access.memberId;
  if (!isOwner && viewer.isModerator && (action === "EDIT" || action === "MANAGE")) {
    const allowedWithoutOverride = quizCan({ ...viewer, isModerator: false }, subject, action);
    if (!allowedWithoutOverride)
      await db.auditLog.create({
        data: {
          familyId: access.familyId,
          actorMemberId: access.memberId,
          actorRole: access.internalRole,
          action: `games.quiz.override.${action.toLowerCase()}`,
          targetType: "quiz",
          targetId: quiz.id,
          metadata: { title: quiz.title ?? null },
        },
      });
  }
  return rules;
}

export { quizAbilities };
