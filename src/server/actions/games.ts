"use server";

// Quiz library mutations: create/update (drafts and publishing), duplicate,
// delete and custom categories. Quizzes are family content; only the creator
// (with games.create) or a games moderator may change one.

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/prisma/client";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { BUILT_IN_CATEGORIES, BUILT_IN_CATEGORY_KEYS } from "@/lib/games/constants";
import { ACTIVITY_TYPES } from "@/lib/realtime/channels";
import {
  categoryNameSchema,
  publishIssues,
  quizDraftSchema,
  type QuizDraft,
} from "@/lib/validation/games";
import {
  GameError,
  canModerateGames,
  isUniqueViolation,
  requireGameAccess,
  runGameAction,
  type GameAccess,
  type GameResult,
} from "@/server/games/access";
import type { Tx } from "@/server/games/db";

const uuid = z.string().uuid();


function assertFamilyImages(access: GameAccess, draft: QuizDraft) {
  const prefix = `${access.familyId}/quizzes/`;
  const paths = [draft.coverImagePath, ...draft.questions.map((q) => q.imagePath)].filter(Boolean) as string[];
  if (paths.some((path) => !path.startsWith(prefix)))
    throw new GameError("One of the images could not be found. Upload it again.");
}
const intentSchema = z.enum(["draft", "publish", "save"]);
export type SaveQuizIntent = z.infer<typeof intentSchema>;

function revalidateGames(quizId?: string) {
  revalidatePath("/games");
  if (quizId) revalidatePath(`/games/${quizId}`);
}

async function editableQuiz(tx: Tx, access: GameAccess, quizId: string) {
  const quiz = await tx.quiz.findFirst({
    where: { id: quizId, familyId: access.familyId, deletedAt: null },
    select: { id: true, createdByMemberId: true, status: true, publishedAt: true, title: true },
  });
  if (!quiz) throw new GameError("This quiz could not be found.");
  if (quiz.createdByMemberId !== access.memberId && !canModerateGames(access))
    throw new GameError("You can only change your own quizzes.");
  return quiz;
}

/** Built-in key, or an existing/new custom category name for this family. */
async function resolveCategory(tx: Tx, access: GameAccess, category: string): Promise<string> {
  if (BUILT_IN_CATEGORY_KEYS.includes(category)) return category;
  const builtIn = BUILT_IN_CATEGORIES.find((c) => c.label.toLowerCase() === category.toLowerCase());
  if (builtIn) return builtIn.key;
  const existing = await tx.quizCategory.findFirst({
    where: { familyId: access.familyId, name: { equals: category, mode: "insensitive" } },
    select: { name: true },
  });
  if (existing) return existing.name;
  await tx.quizCategory.create({
    data: { familyId: access.familyId, name: category, createdByMemberId: access.memberId },
  });
  return category;
}

async function writeQuestions(tx: Tx, quizId: string, questions: QuizDraft["questions"]): Promise<string[]> {
  const existing = await tx.quizQuestion.findMany({ where: { quizId }, select: { id: true } });
  const existingIds = new Set(existing.map((q) => q.id));
  const keepIds = new Set(questions.map((q) => q.id).filter((id): id is string => !!id && existingIds.has(id)));
  await tx.quizQuestion.deleteMany({ where: { quizId, id: { notIn: [...keepIds] } } });
  const ids: string[] = [];
  for (const [position, q] of questions.entries()) {
    const data = {
      type: q.type,
      prompt: q.prompt,
      explanation: q.explanation,
      imagePath: q.imagePath,
      timeLimitSeconds: q.timeLimitSeconds,
      points: q.points,
      position,
    };
    let questionId: string;
    if (q.id && keepIds.has(q.id)) {
      await tx.quizQuestion.update({ where: { id: q.id }, data });
      await tx.quizQuestionOption.deleteMany({ where: { questionId: q.id } });
      questionId = q.id;
    } else {
      questionId = (await tx.quizQuestion.create({ data: { ...data, quizId }, select: { id: true } })).id;
    }
    if (q.options.length)
      await tx.quizQuestionOption.createMany({
        data: q.options.map((o, i) => ({ questionId, text: o.text, isCorrect: o.isCorrect, position: i })),
      });
    ids.push(questionId);
  }
  return ids;
}

/**
 * Creates (quizId = null) or updates a quiz with all of its questions.
 *  - "draft":   saves and marks the quiz DRAFT (unpublishes it)
 *  - "publish": validates every publish rule, then marks it PUBLISHED
 *  - "save":    keeps the current status; a published quiz must stay valid
 */
export async function saveQuiz(
  quizId: string | null,
  rawQuiz: unknown,
  rawIntent: SaveQuizIntent = "save",
): Promise<GameResult<{ id: string; status: "DRAFT" | "PUBLISHED"; questionIds: string[] }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const intent = intentSchema.parse(rawIntent);
    const parsed = quizDraftSchema.safeParse(rawQuiz);
    if (!parsed.success) throw new GameError(parsed.error.issues[0]?.message ?? "Check the quiz details.");
    const draft = parsed.data;
    if (quizId !== null && !uuid.safeParse(quizId).success) throw new GameError("This quiz could not be found.");
    assertFamilyImages(access, draft);

    const result = await prisma.$transaction(async (tx) => {
      const current = quizId ? await editableQuiz(tx, access, quizId) : null;
      const status: "DRAFT" | "PUBLISHED" =
        intent === "publish" || (intent === "save" && current?.status === "PUBLISHED")
          ? "PUBLISHED"
          : "DRAFT";
      if (status === "PUBLISHED") {
        const issues = publishIssues(draft);
        if (issues.length) throw new GameError(issues[0].message, issues);
      }
      const category = await resolveCategory(tx, access, draft.category);
      const firstPublish = status === "PUBLISHED" && !current?.publishedAt;
      const data = {
        title: draft.title,
        description: draft.description,
        category,
        language: draft.language,
        coverImagePath: draft.coverImagePath,
        accentColor: draft.accentColor,
        status,
        ...(firstPublish ? { publishedAt: new Date() } : {}),
      } as const;
      const quiz = current
        ? await tx.quiz.update({ where: { id: current.id }, data, select: { id: true } })
        : await tx.quiz.create({
            data: { ...data, familyId: access.familyId, createdByMemberId: access.memberId },
            select: { id: true },
          });
      const questionIds = await writeQuestions(tx, quiz.id, draft.questions);
      if (firstPublish)
        await tx.activityEvent.create({
          data: {
            familyId: access.familyId,
            type: ACTIVITY_TYPES.QUIZ_CREATED,
            actorMemberId: access.memberId,
            targetType: "quiz",
            targetId: quiz.id,
            metadata: { title: draft.title },
          },
        });
      return { id: quiz.id, status, questionIds };
    });
    revalidateGames(result.id);
    return result;
  }, "Couldn't save the quiz. Please try again.");
}

export async function setQuizPublished(
  quizId: string,
  published: boolean,
): Promise<GameResult<{ id: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const id = uuid.parse(quizId);
    await prisma.$transaction(async (tx) => {
      const current = await editableQuiz(tx, access, id);
      if (published) {
        const quiz = await tx.quiz.findUniqueOrThrow({
          where: { id },
          include: { questions: { orderBy: { position: "asc" }, include: { options: { orderBy: { position: "asc" } } } } },
        });
        const issues = publishIssues({ title: quiz.title, questions: quiz.questions });
        if (issues.length) throw new GameError(issues[0].message, issues);
      }
      await tx.quiz.update({
        where: { id },
        data: {
          status: published ? "PUBLISHED" : "DRAFT",
          ...(published && !current.publishedAt ? { publishedAt: new Date() } : {}),
        },
      });
    });
    revalidateGames(id);
    return { id };
  });
}

/** Copies a visible quiz into a new draft owned by the caller. */
export async function duplicateQuiz(quizId: string): Promise<GameResult<{ id: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const id = uuid.parse(quizId);
    const source = await prisma.quiz.findFirst({
      where: {
        id,
        familyId: access.familyId,
        deletedAt: null,
        ...(canModerateGames(access)
          ? {}
          : { OR: [{ status: "PUBLISHED" as const }, { createdByMemberId: access.memberId }] }),
      },
      include: { questions: { orderBy: { position: "asc" }, include: { options: { orderBy: { position: "asc" } } } } },
    });
    if (!source) throw new GameError("This quiz could not be found.");
    const copy = await prisma.$transaction(async (tx) => {
      const quiz = await tx.quiz.create({
        data: {
          familyId: access.familyId,
          createdByMemberId: access.memberId,
          title: `${source.title || "Untitled quiz"} (copy)`.slice(0, 120),
          description: source.description,
          category: source.category,
          language: source.language,
          coverImagePath: source.coverImagePath,
          accentColor: source.accentColor,
          status: "DRAFT",
        },
        select: { id: true },
      });
      await writeQuestions(
        tx,
        quiz.id,
        source.questions.map((q) => ({
          type: q.type,
          prompt: q.prompt,
          explanation: q.explanation,
          imagePath: q.imagePath,
          timeLimitSeconds: q.timeLimitSeconds,
          points: q.points,
          options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
        })),
      );
      return quiz;
    });
    revalidateGames();
    return copy;
  });
}

/** Soft delete: finished games keep their history and frozen questions. */
export async function deleteQuiz(quizId: string): Promise<GameResult<{ id: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const id = uuid.parse(quizId);
    await prisma.$transaction(async (tx) => {
      const quiz = await editableQuiz(tx, access, id);
      await tx.quiz.update({ where: { id }, data: { deletedAt: new Date(), status: "ARCHIVED" } });
      if (quiz.createdByMemberId !== access.memberId)
        await tx.auditLog.create({
          data: {
            familyId: access.familyId,
            actorMemberId: access.memberId,
            actorRole: access.internalRole,
            action: "games.quiz.delete",
            targetType: "quiz",
            targetId: id,
            metadata: { title: quiz.title },
          },
        });
    });
    revalidateGames(id);
    return { id };
  });
}

export async function createQuizCategory(rawName: unknown): Promise<GameResult<{ id: string; name: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const name = categoryNameSchema.parse(rawName);
    if (BUILT_IN_CATEGORIES.some((c) => c.label.toLowerCase() === name.toLowerCase()))
      throw new GameError("That category already exists.");
    try {
      const category = await prisma.quizCategory.create({
        data: { familyId: access.familyId, name, createdByMemberId: access.memberId },
        select: { id: true, name: true },
      });
      revalidateGames();
      return category;
    } catch (error) {
      if (isUniqueViolation(error)) throw new GameError("That category already exists.");
      throw error;
    }
  });
}

export async function deleteQuizCategory(categoryId: string): Promise<GameResult<{ id: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const id = uuid.parse(categoryId);
    const category = await prisma.quizCategory.findFirst({
      where: { id, familyId: access.familyId },
      select: { createdByMemberId: true },
    });
    if (!category) throw new GameError("This category could not be found.");
    if (category.createdByMemberId !== access.memberId && !canModerateGames(access))
      throw new GameError("You can only remove categories you created.");
    // Quizzes keep the category name as a label.
    await prisma.quizCategory.delete({ where: { id } });
    revalidateGames();
    return { id };
  });
}

const IMAGE_TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "image/png": { ext: "png", magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/webp": {
    ext: "webp",
    magic: (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP",
  },
  "image/gif": { ext: "gif", magic: (b) => String.fromCharCode(...b.slice(0, 4)) === "GIF8" },
};
const MAX_QUIZ_IMAGE_BYTES = 4 * 1024 * 1024;

/** Uploads a cover or question image; returns its storage path and a preview URL. */
export async function uploadQuizImage(form: FormData): Promise<GameResult<{ path: string; url: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const file = form.get("file");
    if (!(file instanceof File)) throw new GameError("Choose an image.");
    if (file.size > MAX_QUIZ_IMAGE_BYTES) throw new GameError("Images must be 4 MB or smaller.");
    const type = IMAGE_TYPES[file.type];
    const bytes = new Uint8Array(await file.arrayBuffer());
    // The declared type must match the file's real signature.
    if (!type || !type.magic(bytes)) throw new GameError("Use a PNG, JPEG, WebP or GIF image.");
    const path = `${access.familyId}/quizzes/${crypto.randomUUID()}.${type.ext}`;
    const storage = (await getSupabaseServerClient()).storage.from("families");
    const uploaded = await storage.upload(path, bytes, { contentType: file.type, upsert: false });
    if (uploaded.error) throw new GameError("The image could not be uploaded. Please try again.");
    const signed = await storage.createSignedUrl(path, 60 * 60);
    return { path, url: signed.data?.signedUrl ?? "" };
  }, "The image could not be uploaded. Please try again.");
}
