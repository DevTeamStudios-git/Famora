// Zod schemas for Famora Play (Quizora). Every server operation parses its
// input with one of these; client-supplied scores, timestamps, correctness
// or identities are never part of a schema, so they are stripped.

import { z } from "zod";

import {
  ACCENT_COLORS,
  MAX_OPTIONS,
  MAX_POINTS,
  MAX_QUESTIONS,
  MAX_TIME_LIMIT_SECONDS,
  MIN_OPTIONS,
  MIN_POINTS,
  MIN_TIME_LIMIT_SECONDS,
  QUIZ_LANGUAGE_CODES,
  type QuestionType,
} from "@/lib/games/constants";
import { CONTENT_LIMITS, SLIDE_ACTIONS, SLIDE_TYPES, hasOptions, isChoice, isScored } from "@/lib/games/builder/slides";
import { mapPointSchema, parseSlideContent } from "@/lib/validation/slides";
import { isValidJoinCode, normalizeJoinCode } from "@/lib/games/codes";
import { playerNameSchema } from "@/lib/validation/player-name";
import { gameSettingsPatchSchema } from "@/lib/games/settings";
import { validateAvatar, type AvatarConfig } from "@/lib/games/avatar";

/** The most Supabase Storage accepts in one file on this project. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const uuid = z.string().uuid();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((value) => (value ? value : null));

export const categoryNameSchema = z
  .string()
  .trim()
  .min(1, "Give the category a name.")
  .max(40, "Category names are at most 40 characters.");

const storagePath = z
  .string()
  .trim()
  .max(500)
  .regex(/^[\w\-./]+$/, "Invalid file reference.")
  .refine((path) => !path.includes(".."), "Invalid file reference.");

export const quizOptionDraftSchema = z.object({
  id: uuid.optional(),
  text: z.string().trim().max(200, "Answers are at most 200 characters."),
  isCorrect: z.boolean(),
  description: optionalText(CONTENT_LIMITS.itemDescription),
  imagePath: storagePath.optional().nullable().transform((v) => v ?? null),
});

export const quizQuestionDraftSchema = z.object({
  id: uuid.optional(),
  type: z.enum(SLIDE_TYPES),
  prompt: z.string().trim().max(500, "Questions are at most 500 characters."),
  description: optionalText(CONTENT_LIMITS.description),
  explanation: optionalText(1000),
  imagePath: storagePath.optional().nullable().transform((v) => v ?? null),
  timeLimitSeconds: z
    .number()
    .int()
    .min(MIN_TIME_LIMIT_SECONDS, "Time limits are at least 5 seconds.")
    .max(MAX_TIME_LIMIT_SECONDS, "Time limits are at most 120 seconds."),
  points: z.number().int().min(MIN_POINTS).max(MAX_POINTS, "Points are at most 2000."),
  // Missing from quizzes saved by apps that predate slides.
  content: z.unknown().optional(),
  options: z.array(quizOptionDraftSchema).max(MAX_OPTIONS, "At most 6 answers."),
}).transform((slide, ctx) => {
  const content = parseSlideContent(slide.type, slide.content);
  if (!content.success) {
    const issue = content.error.issues[0];
    ctx.addIssue({ code: "custom", path: ["content", ...issue.path], message: issue.message });
    return z.NEVER;
  }
  // What the type can't have is dropped here, so a poll can never carry a
  // right answer or points, nor a title slide answers.
  return {
    ...slide,
    content: content.data,
    points: isScored(slide.type) ? slide.points : 0,
    options: !hasOptions(slide.type)
      ? []
      : slide.options.map((option) =>
          slide.type === "PUZZLE"
            ? { ...option, isCorrect: false }
            : { ...option, isCorrect: isChoice(slide.type) && option.isCorrect, description: null, imagePath: null },
        ),
  };
});

export const quizDraftSchema = z.object({
  title: z.string().trim().max(120, "Titles are at most 120 characters."),
  description: optionalText(600),
  category: categoryNameSchema,
  language: z.enum(QUIZ_LANGUAGE_CODES).default("en"),
  coverImagePath: storagePath.optional().nullable().transform((v) => v ?? null),
  accentColor: z.enum(ACCENT_COLORS).optional().nullable().transform((v) => v ?? null),
  questions: z
    .array(quizQuestionDraftSchema)
    .max(MAX_QUESTIONS, "A quiz has at most 100 questions."),
});

export type QuizOptionDraft = z.infer<typeof quizOptionDraftSchema>;
export type QuizQuestionDraft = z.infer<typeof quizQuestionDraftSchema>;
export type QuizDraft = z.infer<typeof quizDraftSchema>;

// Publish rules are shared with the Android builder (src/lib/games/builder).
export {
  optionCountRange,
  publishIssues,
  questionIssues,
  translateIssue,
  type PublishIssue,
} from "@/lib/games/builder/rules";
import { publishIssues } from "@/lib/games/builder/rules";

/** Draft schema plus every publish rule. */
export const quizPublishSchema = quizDraftSchema.superRefine((quiz, ctx) => {
  for (const issue of publishIssues(quiz))
    ctx.addIssue({
      code: "custom",
      message: issue.message,
      path:
        issue.questionIndex === null
          ? [issue.field]
          : ["questions", issue.questionIndex, issue.field],
    });
});

export const joinCodeSchema = z
  .string()
  .max(20)
  .transform(normalizeJoinCode)
  .refine(isValidJoinCode, "Enter the six-character code shown on the host's screen.");

export const sessionIdSchema = z.object({ sessionId: uuid });

export const createSessionSchema = z.object({
  quizId: uuid,
  settings: gameSettingsPatchSchema.optional(),
});

/**
 * A custom avatar: option IDs only, checked against the catalog and its
 * compatibility rules (src/lib/games/avatar). Anything else is rejected.
 */
export const avatarConfigSchema = z.unknown().transform((value, ctx): AvatarConfig => {
  const issues = validateAvatar(value);
  for (const issue of issues)
    ctx.addIssue({ code: "custom", path: issue.field === "v" ? [] : [issue.field], message: issue.message });
  return value as AvatarConfig;
});

export const checkCodeSchema = z.object({ code: joinCodeSchema });

export const joinSessionSchema = z.object({
  code: joinCodeSchema,
  /** The character to play as; ignored when the host turned avatars off. */
  avatar: avatarConfigSchema.optional(),
  /** Also keep it as my saved avatar for future family-name games. */
  saveAvatar: z.boolean().optional(),
  /** Another name for this game; ignored when names are random. */
  name: playerNameSchema,
});

export const renameInGameSchema = z.object({ sessionId: uuid, name: playerNameSchema });

export const removePlayerSchema = z.object({
  sessionId: uuid,
  participantId: uuid,
  /** Also keep them out of every game this host opens. */
  block: z.boolean().default(false),
});
export const restorePlayerSchema = z.object({ sessionId: uuid, participantId: uuid });

export const updateMyGameAvatarSchema = z.object({
  sessionId: uuid,
  avatar: avatarConfigSchema,
  saveAvatar: z.boolean().optional(),
});

export const saveAvatarSchema = z.object({ avatar: avatarConfigSchema });

export const lobbyLockSchema = z.object({
  sessionId: uuid,
  locked: z.boolean(),
  expectedVersion: z.number().int().min(0).optional(),
});

export const updateSessionSettingsSchema = z.object({
  sessionId: uuid,
  settings: gameSettingsPatchSchema,
});

export const hostActionSchema = z.object({
  sessionId: uuid,
  action: z.enum(["START", "CLOSE", "REVEAL", "NEXT", "PREVIOUS", "PAUSE", "RESUME", "END", "CANCEL"]),
  /** The state version the host acted on; stale clicks are rejected. */
  expectedVersion: z.number().int().min(0).optional(),
});

export const slideActionSchema = z.object({
  sessionId: uuid,
  /** The slide acted on, so a late click can't touch the next one. */
  slideId: uuid,
  action: z.enum(SLIDE_ACTIONS),
});

export const videoUploadSchema = z.object({
  contentType: z.enum(["video/mp4", "video/webm"], "Use an MP4 or WebM video."),
  size: z.number().int().positive().max(MAX_VIDEO_BYTES, "Videos must be 50 MB or smaller."),
});
export const confirmVideoSchema = z.object({ path: storagePath });

export const submitAnswerSchema = z
  .object({
    sessionId: uuid,
    sessionQuestionId: uuid,
    optionIds: z
      .array(uuid)
      .max(MAX_OPTIONS)
      .refine((ids) => new Set(ids).size === ids.length, "Each answer can be chosen once.")
      .default([]),
    /** A map pin slide's answer: where the player tapped. */
    pin: mapPointSchema.optional(),
  })
  .refine((answer) => (answer.optionIds.length > 0) !== !!answer.pin, "Choose an answer.");

export type SubmitAnswerInput = z.infer<typeof submitAnswerSchema>;
