"use server";

// Quiz library mutations: create/update (drafts and publishing), duplicate,
// delete, sharing and custom categories. The creator owns a quiz and decides
// who else may edit, copy, host or manage it (src/lib/games/quiz-permissions.ts);
// deleting stays with the owner and games moderators.

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma/client";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { removeUnusedQuizMedia } from "@/lib/storage/quiz-media";
import { readContent } from "@/lib/games/builder/slides";
import { MAX_IMAGE_SIDE, MIN_IMAGE_SIDE, imageSize } from "@/lib/games/image-size";
import { BUILT_IN_CATEGORIES, BUILT_IN_CATEGORY_KEYS } from "@/lib/games/constants";
import { ACTIVITY_TYPES } from "@/lib/realtime/channels";
import {
  MAX_VIDEO_BYTES,
  categoryNameSchema,
  confirmVideoSchema,
  publishIssues,
  quizDraftSchema,
  translateIssue,
  videoUploadSchema,
  type QuizDraft,
} from "@/lib/validation/games";
import { getT } from "@/lib/i18n/server";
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
import { assertQuizCan, loadQuizRules } from "@/server/games/quiz-access";
import {
  QUIZ_ACTIONS,
  QUIZ_SCOPES,
  type QuizRules,
} from "@/lib/games/quiz-permissions";
import { visibleMemberFilter } from "@/lib/authorization/roles";

const uuid = z.string().uuid();


/** Every image and uploaded video must sit in this family's quiz folder. */
function assertFamilyMedia(access: GameAccess, draft: QuizDraft) {
  const prefix = `${access.familyId}/quizzes/`;
  const paths = [
    draft.coverImagePath,
    ...draft.questions.flatMap((q) => {
      const { source } = q.type === "VIDEO" ? readContent("VIDEO", q.content) : { source: null };
      return [q.imagePath, ...q.options.map((o) => o.imagePath), source?.kind === "upload" ? source.path : null];
    }),
  ].filter(Boolean) as string[];
  if (paths.some((path) => !path.startsWith(prefix)))
    throw new GameError("One of the images or videos could not be found. Upload it again.");
}
const intentSchema = z.enum(["draft", "publish", "save"]);
export type SaveQuizIntent = z.infer<typeof intentSchema>;

function revalidateGames(quizId?: string) {
  revalidatePath("/games");
  revalidatePath("/games/quizora");
  if (quizId) revalidatePath(`/games/${quizId}`);
}

async function editableQuiz(tx: Tx, access: GameAccess, quizId: string) {
  const quiz = await tx.quiz.findFirst({
    where: { id: quizId, familyId: access.familyId, deletedAt: null },
    select: { id: true, createdByMemberId: true, status: true, publishedAt: true, title: true },
  });
  if (!quiz) throw new GameError("This quiz could not be found.");
  await assertQuizCan(tx, access, quiz, "EDIT");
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
      description: q.description,
      content: { ...q.content },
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
        data: q.options.map((o, i) => ({
          questionId,
          text: o.text,
          isCorrect: o.isCorrect,
          description: o.description,
          imagePath: o.imagePath,
          position: i,
        })),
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
    assertFamilyMedia(access, draft);

    const result = await prisma.$transaction(async (tx) => {
      const current = quizId ? await editableQuiz(tx, access, quizId) : null;
      const status: "DRAFT" | "PUBLISHED" =
        intent === "publish" || (intent === "save" && current?.status === "PUBLISHED")
          ? "PUBLISHED"
          : "DRAFT";
      if (status === "PUBLISHED") {
        const issues = publishIssues(draft);
        if (issues.length)
          throw new GameError(translateIssue(issues[0], await getT()), issues);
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
        if (issues.length)
          throw new GameError(translateIssue(issues[0], await getT()), issues);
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
      where: { id, familyId: access.familyId, deletedAt: null },
      include: { questions: { orderBy: { position: "asc" }, include: { options: { orderBy: { position: "asc" } } } } },
    });
    if (!source) throw new GameError("This quiz could not be found.");
    await assertQuizCan(prisma, access, source, "DUPLICATE");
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
          description: q.description,
          content: readContent(q.type, q.content),
          explanation: q.explanation,
          imagePath: q.imagePath,
          timeLimitSeconds: q.timeLimitSeconds,
          points: q.points,
          options: q.options.map((o) => ({
            text: o.text,
            isCorrect: o.isCorrect,
            description: o.description,
            imagePath: o.imagePath,
          })),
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
      const quiz = await tx.quiz.findFirst({
        where: { id, familyId: access.familyId, deletedAt: null },
        select: { id: true, createdByMemberId: true, title: true },
      });
      if (!quiz) throw new GameError("This quiz could not be found.");
      // Deleting is never shared: owner, or a games moderator (audited below).
      if (quiz.createdByMemberId !== access.memberId && !canModerateGames(access))
        throw new GameError("Only the quiz owner can delete it.");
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

/**
 * Each upload also clears the family's old unused files, once the response is
 * sent. Storage only grows through uploads, so no scheduled job is needed.
 */
function tidyQuizMedia(familyId: string) {
  after(() =>
    removeUnusedQuizMedia(familyId).catch((error) => console.error("Quiz media cleanup failed", error)),
  );
}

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
    const size = imageSize(bytes);
    if (!size) throw new GameError("Use a PNG, JPEG, WebP or GIF image.");
    if (Math.min(size.width, size.height) < MIN_IMAGE_SIDE || Math.max(size.width, size.height) > MAX_IMAGE_SIDE)
      throw new GameError("Images must be between 16 and 8000 pixels on each side.");
    const path = `${access.familyId}/quizzes/${crypto.randomUUID()}.${type.ext}`;
    const storage = (await getSupabaseServerClient()).storage.from("families");
    const uploaded = await storage.upload(path, bytes, { contentType: file.type, upsert: false });
    if (uploaded.error) throw new GameError("The image could not be uploaded. Please try again.");
    const signed = await storage.createSignedUrl(path, 60 * 60);
    tidyQuizMedia(access.familyId);
    return { path, url: signed.data?.signedUrl ?? "" };
  }, "The image could not be uploaded. Please try again.");
}

/**
 * A one-time address to upload a video straight to Storage (videos are too
 * big to pass through the server). The path is chosen here, never by the
 * client; confirmQuizVideo checks what actually arrived.
 */
export async function createVideoUpload(
  rawInput: unknown,
): Promise<GameResult<{ path: string; token: string; signedUrl: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const input = videoUploadSchema.parse(rawInput);
    const path = `${access.familyId}/quizzes/${crypto.randomUUID()}.${input.contentType === "video/mp4" ? "mp4" : "webm"}`;
    const { data, error } = await (await getSupabaseServerClient()).storage.from("families").createSignedUploadUrl(path);
    if (error || !data) throw new GameError("The video could not be uploaded. Please try again.");
    tidyQuizMedia(access.familyId);
    return { path, token: data.token, signedUrl: data.signedUrl };
  }, "The video could not be uploaded. Please try again.");
}

/** MP4 files name their brand after "ftyp"; WebM files start with an EBML header. */
const VIDEO_MAGIC: Record<string, (b: Uint8Array) => boolean> = {
  mp4: (b) => String.fromCharCode(...b.slice(4, 8)) === "ftyp",
  webm: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
};

/** Checks an uploaded video's real size and format; a bad file is deleted. */
export async function confirmQuizVideo(rawInput: unknown): Promise<GameResult<{ path: string; url: string }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const { path } = confirmVideoSchema.parse(rawInput);
    const [, file] = path.split(`${access.familyId}/quizzes/`);
    const ext = /^[0-9a-f-]{36}\.(mp4|webm)$/.exec(file ?? "")?.[1];
    if (!path.startsWith(`${access.familyId}/quizzes/`) || !ext) throw new GameError("The video could not be found. Upload it again.");
    const storage = (await getSupabaseServerClient()).storage.from("families");
    const signed = await storage.createSignedUrl(path, 60 * 60);
    if (!signed.data) throw new GameError("The video could not be found. Upload it again.");
    const head = await fetch(signed.data.signedUrl, { headers: { Range: "bytes=0-31" } });
    const bytes = new Uint8Array((await head.arrayBuffer()).slice(0, 32));
    const total = Number(head.headers.get("content-range")?.split("/")[1] ?? head.headers.get("content-length") ?? 0);
    if (!head.ok || !VIDEO_MAGIC[ext](bytes) || total > MAX_VIDEO_BYTES) {
      // Members can't delete from the shared bucket, so the server does it.
      await getSupabaseAdminClient().storage.from("families").remove([path]);
      throw new GameError(total > MAX_VIDEO_BYTES ? "Videos must be 50 MB or smaller." : "Use an MP4 or WebM video.");
    }
    return { path, url: signed.data.signedUrl };
  }, "The video could not be checked. Please try again.");
}

// --- Sharing ---------------------------------------------------------------

export type QuizSharing = {
  quizId: string;
  ownerName: string;
  rules: QuizRules;
  members: { id: string; name: string; avatarUrl: string | null }[];
};

const ruleSchema = z.object({
  scope: z.enum(QUIZ_SCOPES),
  memberIds: z.array(uuid).max(100).default([]),
});
const sharingSchema = z.object({
  VIEW: ruleSchema,
  PREVIEW: ruleSchema,
  HOST: ruleSchema,
  DUPLICATE: ruleSchema,
  EDIT: ruleSchema,
  MANAGE: ruleSchema,
});

async function sharableQuiz(access: GameAccess, quizId: string) {
  const id = uuid.parse(quizId);
  const quiz = await prisma.quiz.findFirst({
    where: { id, familyId: access.familyId, deletedAt: null },
    select: {
      id: true,
      title: true,
      status: true,
      createdByMemberId: true,
      createdBy: { select: { user: { select: { displayName: true } } } },
    },
  });
  if (!quiz) throw new GameError("This quiz could not be found.");
  return quiz;
}

/** Current rules plus the family members who can be picked for a custom rule. */
export async function getQuizSharing(quizId: string): Promise<GameResult<QuizSharing>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const quiz = await sharableQuiz(access, quizId);
    const rules = await assertQuizCan(prisma, access, quiz, "MANAGE");
    const members = await prisma.familyMember.findMany({
      where: {
        familyId: access.familyId,
        status: "ACTIVE",
        ...(quiz.createdByMemberId ? { id: { not: quiz.createdByMemberId } } : {}),
        ...visibleMemberFilter(access.internalRole),
      },
      select: { id: true, user: { select: { displayName: true, avatarUrl: true } } },
      orderBy: { user: { displayName: "asc" } },
    });
    return {
      quizId: quiz.id,
      ownerName: quiz.createdBy?.user.displayName ?? "Former member",
      rules,
      members: members.map((m) => ({ id: m.id, name: m.user.displayName, avatarUrl: m.user.avatarUrl })),
    };
  });
}

export async function saveQuizSharing(quizId: string, rawRules: unknown): Promise<GameResult<{ rules: QuizRules }>> {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.create");
    const quiz = await sharableQuiz(access, quizId);
    const parsed: QuizRules = sharingSchema.parse(rawRules);
    const allIds = [...new Set(QUIZ_ACTIONS.flatMap((a) => (parsed[a].scope === "CUSTOM" ? parsed[a].memberIds : [])))];
    const valid = new Set(
      (
        await prisma.familyMember.findMany({
          where: { id: { in: allIds }, familyId: access.familyId },
          select: { id: true },
        })
      ).map((m) => m.id),
    );
    if (allIds.some((id) => !valid.has(id))) throw new GameError("Someone you picked isn't in the family.");
    await prisma.$transaction(async (tx) => {
      await assertQuizCan(tx, access, quiz, "MANAGE");
      for (const action of QUIZ_ACTIONS) {
        const rule = parsed[action];
        const share = await tx.quizShare.upsert({
          where: { quizId_action: { quizId: quiz.id, action } },
          create: { quizId: quiz.id, action, scope: rule.scope },
          update: { scope: rule.scope },
          select: { id: true },
        });
        await tx.quizShareMember.deleteMany({ where: { shareId: share.id } });
        if (rule.scope === "CUSTOM" && rule.memberIds.length)
          await tx.quizShareMember.createMany({
            data: [...new Set(rule.memberIds)].map((memberId) => ({ shareId: share.id, memberId })),
            skipDuplicates: true,
          });
      }
    });
    revalidateGames(quiz.id);
    const rules = (await loadQuizRules([quiz.id])).get(quiz.id)!;
    return { rules };
  }, "Couldn't save the sharing settings. Please try again.");
}
