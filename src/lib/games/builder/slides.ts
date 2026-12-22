// The slide types a Quizora quiz can hold, and each type's own content.
//
// A quiz is an ordered list of slides. Questions are slides too: the choice
// types existed first, and the others add to them. What a type does (is it
// scored? do players answer? is there a timer?) is decided here and nowhere
// else, for the server, the web and the Android app alike.
//
// `content` is stored as JSON. The server validates it strictly before it is
// written (src/lib/validation/slides.ts); readContent() below reads it back
// and fills in defaults, so a slide saved before an option existed still works.

import { ACCENT_COLORS, tKey, type AccentColor } from "./limits";

export const SLIDE_TYPES = [
  "TITLE",
  "SINGLE_CHOICE",
  "MULTIPLE_SELECT",
  "TRUE_FALSE",
  "PUZZLE",
  "POLL",
  "IMAGE",
  "VIDEO",
  "LEADERBOARD",
] as const;
export type SlideType = (typeof SLIDE_TYPES)[number];

export type SlideFacts = {
  label: string;
  /** One line for the Add slide menu. */
  hint: string;
  group: "QUESTION" | "OPINION" | "PRESENTATION";
  /** Right answers earn points and move the ranking. */
  scored: boolean;
  /** Players send something: a choice, a vote or an order. */
  answers: boolean;
};

export const SLIDE_FACTS: Record<SlideType, SlideFacts> = {
  SINGLE_CHOICE: { label: tKey("Single choice"), hint: tKey("One right answer out of two to six."), group: "QUESTION", scored: true, answers: true },
  MULTIPLE_SELECT: { label: tKey("Multiple select"), hint: tKey("Several right answers, all needed."), group: "QUESTION", scored: true, answers: true },
  TRUE_FALSE: { label: tKey("True or false"), hint: tKey("A statement players judge."), group: "QUESTION", scored: true, answers: true },
  PUZZLE: { label: tKey("Puzzle"), hint: tKey("Put the items in the right order."), group: "QUESTION", scored: true, answers: true },
  POLL: { label: tKey("Poll"), hint: tKey("Ask for opinions. No points."), group: "OPINION", scored: false, answers: true },
  TITLE: { label: tKey("Title"), hint: tKey("Open the quiz or a new part of it."), group: "PRESENTATION", scored: false, answers: false },
  IMAGE: { label: tKey("Image"), hint: tKey("Show a picture on every screen."), group: "PRESENTATION", scored: false, answers: false },
  VIDEO: { label: tKey("Video"), hint: tKey("Play a YouTube, Vimeo or uploaded video."), group: "PRESENTATION", scored: false, answers: false },
  LEADERBOARD: { label: tKey("Final leaderboard"), hint: tKey("Reveal the winners. Always last."), group: "PRESENTATION", scored: false, answers: false },
};
export const SLIDE_GROUPS = [
  { id: "QUESTION", label: tKey("Questions") },
  { id: "OPINION", label: tKey("Opinions") },
  { id: "PRESENTATION", label: tKey("Presentation") },
] as const;

export const isScored = (type: SlideType) => SLIDE_FACTS[type].scored;
export const takesAnswers = (type: SlideType) => SLIDE_FACTS[type].answers;
/** Shown by the host until they move on: title, image and video. */
export const isPresentation = (type: SlideType) => type === "TITLE" || type === "IMAGE" || type === "VIDEO";
/** Scored by the options a player picks (not by their order). */
export const isChoice = (type: SlideType): type is "SINGLE_CHOICE" | "MULTIPLE_SELECT" | "TRUE_FALSE" =>
  type === "SINGLE_CHOICE" || type === "MULTIPLE_SELECT" || type === "TRUE_FALSE";
/** Types older apps can't show. */
export const isNewSlide = (type: SlideType) => !isChoice(type);

// --- Content ----------------------------------------------------------------

export const SLIDE_BACKGROUNDS = ["stage", ...ACCENT_COLORS] as const;
export type SlideBackground = "stage" | AccentColor;

export const TITLE_TEMPLATES = [
  { id: "night", label: tKey("Family quiz night"), background: "stage" },
  { id: "lab", label: tKey("Science challenge"), background: "blue" },
  { id: "atlas", label: tKey("Geography adventure"), background: "teal" },
  { id: "cup", label: tKey("General knowledge tournament"), background: "amber" },
] as const satisfies readonly { id: string; label: string; background: SlideBackground }[];
export type TitleTemplate = (typeof TITLE_TEMPLATES)[number]["id"];

export const COUNTDOWN_CHOICES = [0, 3, 5, 10] as const;
export const IMAGE_FITS = [
  { id: "contain", label: tKey("Whole image") },
  { id: "cover", label: tKey("Full width") },
  { id: "background", label: tKey("Behind the text") },
] as const;
export const LEADERBOARD_SIZES = [3, 5, 10, 0] as const;

export type VideoSource =
  | { kind: "youtube"; videoId: string }
  | { kind: "vimeo"; videoId: string; hash: string | null }
  | { kind: "upload"; path: string };

export type TitleContent = {
  template: TitleTemplate;
  background: SlideBackground;
  subtitle: string;
  /** Shown to players while they wait. */
  message: string;
  showHost: boolean;
  countdownSeconds: (typeof COUNTDOWN_CHOICES)[number];
};
export type ImageContent = {
  fit: (typeof IMAGE_FITS)[number]["id"];
  background: SlideBackground;
  caption: string;
  /** The host shows the caption when they want to. */
  captionHidden: boolean;
  attribution: string;
};
export type PollContent = {
  multiple: boolean;
  anonymous: boolean;
  allowChange: boolean;
  /** The host sees votes come in before closing the poll. */
  liveResults: boolean;
};
export type VideoContent = {
  source: VideoSource | null;
  durationSeconds: number | null;
  autoplay: boolean;
  /** Players' videos follow the host's. */
  hostControlled: boolean;
  playerControls: boolean;
  advanceOnEnd: boolean;
};
export type LeaderboardContent = {
  /** Rows shown under the podium; 0 = everyone. */
  size: (typeof LEADERBOARD_SIZES)[number];
  /** Third, second, then first place, one click at a time. */
  stepByStep: boolean;
  confetti: boolean;
};
export type QuestionContent = {
  speedBonus: boolean;
  /** Keep the answers in this order even when the host shuffles answers. */
  keepOrder: boolean;
};

export type SlideContentByType = {
  TITLE: TitleContent;
  IMAGE: ImageContent;
  POLL: PollContent;
  VIDEO: VideoContent;
  LEADERBOARD: LeaderboardContent;
  PUZZLE: QuestionContent;
  SINGLE_CHOICE: QuestionContent;
  MULTIPLE_SELECT: QuestionContent;
  TRUE_FALSE: QuestionContent;
};
export type SlideContent = SlideContentByType[SlideType];

const QUESTION_CONTENT: QuestionContent = { speedBonus: true, keepOrder: false };
const DEFAULTS: SlideContentByType = {
  TITLE: { template: "night", background: "stage", subtitle: "", message: "", showHost: true, countdownSeconds: 0 },
  IMAGE: { fit: "contain", background: "stage", caption: "", captionHidden: false, attribution: "" },
  POLL: { multiple: false, anonymous: true, allowChange: true, liveResults: true },
  VIDEO: { source: null, durationSeconds: null, autoplay: false, hostControlled: true, playerControls: false, advanceOnEnd: false },
  LEADERBOARD: { size: 10, stepByStep: true, confetti: true },
  PUZZLE: QUESTION_CONTENT,
  SINGLE_CHOICE: QUESTION_CONTENT,
  MULTIPLE_SELECT: QUESTION_CONTENT,
  TRUE_FALSE: QUESTION_CONTENT,
};

export const defaultContent = <T extends SlideType>(type: T): SlideContentByType[T] => ({ ...DEFAULTS[type] });

/** Text limits for content fields, matching the server's validation. */
export const CONTENT_LIMITS = {
  description: 600,
  subtitle: 160,
  message: 200,
  caption: 300,
  attribution: 160,
  itemDescription: 120,
} as const;

/** Allowed values for content fields that are picked from a list. */
const CHOICES: Record<string, readonly unknown[]> = {
  template: TITLE_TEMPLATES.map((t) => t.id),
  background: SLIDE_BACKGROUNDS,
  countdownSeconds: COUNTDOWN_CHOICES,
  fit: IMAGE_FITS.map((f) => f.id),
  size: LEADERBOARD_SIZES,
};

/** Stored content, with a default for anything missing or no longer valid. */
export function readContent<T extends SlideType>(type: T, raw: unknown): SlideContentByType[T] {
  const defaults = DEFAULTS[type] as Record<string, unknown>;
  const stored = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const result: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = stored[key];
    if (key === "source") result[key] = readVideoSource(value);
    else if (key === "durationSeconds") result[key] = typeof value === "number" && value > 0 ? value : null;
    else if (CHOICES[key]) result[key] = CHOICES[key].includes(value) ? value : fallback;
    else result[key] = typeof value === typeof fallback ? value : fallback;
  }
  return result as SlideContentByType[T];
}

// --- Video ------------------------------------------------------------------

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{5,12}$/;
const VIMEO_HASH = /^[a-f0-9]{6,20}$/;

function readVideoSource(raw: unknown): VideoSource | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  if (source.kind === "youtube" && typeof source.videoId === "string" && YOUTUBE_ID.test(source.videoId))
    return { kind: "youtube", videoId: source.videoId };
  if (source.kind === "vimeo" && typeof source.videoId === "string" && VIMEO_ID.test(source.videoId))
    return {
      kind: "vimeo",
      videoId: source.videoId,
      hash: typeof source.hash === "string" && VIMEO_HASH.test(source.hash) ? source.hash : null,
    };
  if (source.kind === "upload" && typeof source.path === "string" && source.path) return { kind: "upload", path: source.path };
  return null;
}
export const isVideoSource = (raw: unknown): raw is VideoSource => readVideoSource(raw) !== null;

/**
 * Reads a pasted YouTube or Vimeo link. Only the provider and the video's id
 * are ever kept; the address that gets embedded is built by embedUrl().
 */
export function parseVideoUrl(input: string): VideoSource | null {
  const match = /^https?:\/\/([a-z0-9.-]+)(\/[^?#\s]*)?(\?[^#\s]*)?(#\S*)?$/i.exec(input.trim());
  if (!match) return null;
  const host = match[1].toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = (match[2] ?? "").split("/").filter(Boolean);
  const query = new Map(
    (match[3] ?? "")
      .slice(1)
      .split("&")
      .map((pair) => pair.split("=") as [string, string]),
  );
  if (host === "youtu.be") return readVideoSource({ kind: "youtube", videoId: parts[0] });
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (parts[0] === "watch") return readVideoSource({ kind: "youtube", videoId: query.get("v") });
    if (["embed", "shorts", "live"].includes(parts[0])) return readVideoSource({ kind: "youtube", videoId: parts[1] });
    return null;
  }
  if (host === "vimeo.com") return readVideoSource({ kind: "vimeo", videoId: parts[0], hash: parts[1] ?? query.get("h") });
  if (host === "player.vimeo.com" && parts[0] === "video")
    return readVideoSource({ kind: "vimeo", videoId: parts[1], hash: query.get("h") });
  return null;
}

/** The provider's own page, for the "open it there" fallback. */
export function watchUrl(source: VideoSource): string | null {
  if (source.kind === "youtube") return `https://www.youtube.com/watch?v=${source.videoId}`;
  if (source.kind === "vimeo") return `https://vimeo.com/${source.videoId}${source.hash ? `/${source.hash}` : ""}`;
  return null;
}

/** The embed address we build ourselves; null for uploaded videos. */
export function embedUrl(source: VideoSource, options: { controls: boolean; origin: string }): string | null {
  const controls = options.controls ? 1 : 0;
  if (source.kind === "youtube")
    return `https://www.youtube-nocookie.com/embed/${source.videoId}?enablejsapi=1&playsinline=1&rel=0&controls=${controls}&disablekb=${1 - controls}&origin=${encodeURIComponent(options.origin)}`;
  if (source.kind === "vimeo")
    return `https://player.vimeo.com/video/${source.videoId}?playsinline=1&dnt=1&controls=${controls}${source.hash ? `&h=${source.hash}` : ""}`;
  return null;
}

// --- Live state -------------------------------------------------------------

/** What the host has done on the slide that is on screen now. */
export type SlideState = {
  video?: { status: "idle" | "playing" | "paused" | "ended"; positionMs: number; at: string };
  captionShown?: boolean;
  /** Final leaderboard: 0 nothing yet, 1 third, 2 second, 3 first, 4 everyone. */
  podiumStep?: number;
};
export const PODIUM_DONE = 4;

export const SLIDE_ACTIONS = [
  "VIDEO_PLAY",
  "VIDEO_PAUSE",
  "VIDEO_RESTART",
  "VIDEO_ENDED",
  "CAPTION_SHOW",
  "CAPTION_HIDE",
  "COUNTDOWN",
  "PODIUM_NEXT",
  "PODIUM_ALL",
] as const;
export type SlideAction = (typeof SLIDE_ACTIONS)[number];

export function readSlideState(raw: unknown): SlideState {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as SlideState) : {};
}

/** Where the host's video is at `nowMs` (server time), in milliseconds. */
export function videoPositionMs(video: NonNullable<SlideState["video"]>, nowMs: number): number {
  return video.status === "playing" ? Math.max(0, video.positionMs + nowMs - Date.parse(video.at)) : video.positionMs;
}

/** Rough per-question overhead (reveal, leaderboard, transitions). */
export const QUESTION_OVERHEAD_SECONDS = 10;

type TimedSlide = { type?: string; timeLimitSeconds: number; content?: unknown };

/** Seconds a slide is likely to take. */
export function slideSeconds(slide: TimedSlide): number {
  switch (slide.type) {
    case "TITLE":
      return 10;
    case "IMAGE":
    case "LEADERBOARD":
      return 20;
    case "VIDEO":
      return (readContent("VIDEO", slide.content).durationSeconds ?? 60) + 5;
    default:
      return slide.timeLimitSeconds + QUESTION_OVERHEAD_SECONDS;
  }
}

export const estimateQuizDurationSeconds = (slides: readonly TimedSlide[]) =>
  slides.reduce((total, slide) => total + slideSeconds(slide), 0);
