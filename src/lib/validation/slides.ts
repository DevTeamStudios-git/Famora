// Strict schemas for each slide type's own content. Nothing reaches the
// database's JSON column without passing one of these: unknown keys, wrong
// types and values outside the lists are refused, not cleaned up.

import { z } from "zod";

import {
  CONTENT_LIMITS,
  COUNTDOWN_CHOICES,
  IMAGE_FITS,
  LEADERBOARD_SIZES,
  PIN_ASPECT_RANGE,
  PIN_RADII,
  SLIDE_BACKGROUNDS,
  TITLE_TEMPLATES,
  defaultContent,
  isVideoSource,
  type SlideContent,
  type SlideType,
  type VideoSource,
} from "@/lib/games/builder/slides";

const oneOf = <T extends string | number>(values: readonly T[]) =>
  z.custom<T>((value) => (values as readonly unknown[]).includes(value), "Choose one of the options.");
const text = (max: number) => z.string().trim().max(max, "That text is too long.");
const background = oneOf(SLIDE_BACKGROUNDS);

/** Uploaded videos live in the family's quiz folder; the family is checked by the action. */
const videoSource = z.custom<VideoSource>((value) => {
  if (!isVideoSource(value)) return false;
  if (Object.keys(value).some((key) => !["kind", "videoId", "hash", "path"].includes(key))) return false;
  return value.kind !== "upload" || /^[0-9a-f-]{36}\/quizzes\/[0-9a-f-]{36}\.(mp4|webm)$/.test(value.path);
}, "Use a YouTube or Vimeo link, or upload a video.");

const question = z.strictObject({ speedBonus: z.boolean(), keepOrder: z.boolean() });

const fraction = z.number().min(0).max(1);
export const mapPointSchema = z.strictObject({ x: fraction, y: fraction });

const CONTENT_SCHEMAS = {
  TITLE: z.strictObject({
    template: oneOf(TITLE_TEMPLATES.map((t) => t.id)),
    background,
    subtitle: text(CONTENT_LIMITS.subtitle),
    message: text(CONTENT_LIMITS.message),
    showHost: z.boolean(),
    countdownSeconds: oneOf(COUNTDOWN_CHOICES),
  }),
  IMAGE: z.strictObject({
    fit: oneOf(IMAGE_FITS.map((f) => f.id)),
    background,
    caption: text(CONTENT_LIMITS.caption),
    captionHidden: z.boolean(),
    attribution: text(CONTENT_LIMITS.attribution),
  }),
  POLL: z.strictObject({
    multiple: z.boolean(),
    anonymous: z.boolean(),
    allowChange: z.boolean(),
    liveResults: z.boolean(),
  }),
  VIDEO: z.strictObject({
    source: videoSource.nullable(),
    durationSeconds: z.number().positive().max(6 * 60 * 60).nullable(),
    autoplay: z.boolean(),
    hostControlled: z.boolean(),
    playerControls: z.boolean(),
    advanceOnEnd: z.boolean(),
  }),
  LEADERBOARD: z.strictObject({ size: oneOf(LEADERBOARD_SIZES), stepByStep: z.boolean(), confetti: z.boolean() }),
  PUZZLE: question,
  SINGLE_CHOICE: question,
  MULTIPLE_SELECT: question,
  TRUE_FALSE: question,
  MAP_PIN: z.strictObject({
    speedBonus: z.boolean(),
    target: mapPointSchema.nullable(),
    radius: oneOf<number>(PIN_RADII.map((r) => r.value)),
    aspect: z.number().min(PIN_ASPECT_RANGE.min).max(PIN_ASPECT_RANGE.max),
  }),
} as const satisfies Record<SlideType, z.ZodType<SlideContent>>;

/** Checks a slide's content; a slide sent without any gets its type's defaults. */
export function parseSlideContent(type: SlideType, raw: unknown) {
  return CONTENT_SCHEMAS[type].safeParse(raw ?? defaultContent(type));
}
