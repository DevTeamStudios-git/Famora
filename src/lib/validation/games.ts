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
  QUESTION_TYPES,
  QUIZ_LANGUAGE_CODES,
  type QuestionType,
} from "@/lib/games/constants";
import { isValidJoinCode, normalizeJoinCode } from "@/lib/games/codes";
import { gameSettingsPatchSchema } from "@/lib/games/settings";
import { validateAvatar, type AvatarConfig } from "@/lib/games/avatar";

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
});

export const quizQuestionDraftSchema = z.object({
  id: uuid.optional(),
  type: z.enum(QUESTION_TYPES),
  prompt: z.string().trim().max(500, "Questions are at most 500 characters."),
  explanation: optionalText(1000),
  imagePath: storagePath.optional().nullable().transform((v) => v ?? null),
  timeLimitSeconds: z
    .number()
    .int()
    .min(MIN_TIME_LIMIT_SECONDS, "Time limits are at least 5 seconds.")
    .max(MAX_TIME_LIMIT_SECONDS, "Time limits are at most 120 seconds."),
  points: z.number().int().min(MIN_POINTS).max(MAX_POINTS, "Points are at most 2000."),
  options: z.array(quizOptionDraftSchema).max(MAX_OPTIONS, "At most 6 answers."),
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
});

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
  action: z.enum(["START", "REVEAL", "NEXT", "PAUSE", "RESUME", "END", "CANCEL"]),
  /** The state version the host acted on; stale clicks are rejected. */
  expectedVersion: z.number().int().min(0).optional(),
});

export const submitAnswerSchema = z.object({
  sessionId: uuid,
  sessionQuestionId: uuid,
  optionIds: z
    .array(uuid)
    .min(1, "Choose an answer.")
    .max(MAX_OPTIONS)
    .refine((ids) => new Set(ids).size === ids.length, "Each answer can be chosen once."),
});

export type SubmitAnswerInput = z.infer<typeof submitAnswerSchema>;
