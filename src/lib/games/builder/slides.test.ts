import { describe, expect, it } from "vitest";

import { parseSlideContent } from "@/lib/validation/slides";
import { quizDraftSchema } from "@/lib/validation/games";
import {
  SLIDE_TYPES,
  blankQuiz,
  changeType,
  defaultContent,
  embedUrl,
  estimateQuizDurationSeconds,
  leaderboardLast,
  newQuestion,
  parseVideoUrl,
  pinCloseness,
  pinDistance,
  publishIssues,
  readContent,
  toDraft,
  videoPositionMs,
  withoutAnswer,
  type EditorQuestion,
  type SlideType,
} from "./index";

const slide = (type: SlideType, patch: Partial<EditorQuestion> = {}): EditorQuestion => ({ ...newQuestion(type, "en"), prompt: "Text", ...patch });
const withTexts = (type: SlideType, texts: string[], correct: number[] = []) => {
  const base = slide(type);
  return { ...base, options: texts.map((text, i) => ({ key: String(i), text, isCorrect: correct.includes(i) })) };
};
const issues = (...questions: EditorQuestion[]) =>
  publishIssues(toDraft({ ...blankQuiz(), meta: { ...blankQuiz().meta, title: "T" }, questions })).map((i) => i.message);
const good = () => withTexts("SINGLE_CHOICE", ["a", "b"], [0]);

describe("video links", () => {
  it("accepts YouTube and Vimeo links in their usual shapes", () => {
    const yt = { kind: "youtube", videoId: "dQw4w9WgXcQ" };
    for (const url of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10",
      "https://youtube.com/watch?list=x&v=dQw4w9WgXcQ",
      "http://m.youtube.com/shorts/dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      " https://www.youtube.com/live/dQw4w9WgXcQ ",
    ])
      expect(parseVideoUrl(url), url).toEqual(yt);
    expect(parseVideoUrl("https://vimeo.com/76979871")).toEqual({ kind: "vimeo", videoId: "76979871", hash: null });
    expect(parseVideoUrl("https://vimeo.com/76979871/abcdef1234")).toEqual({ kind: "vimeo", videoId: "76979871", hash: "abcdef1234" });
    expect(parseVideoUrl("https://player.vimeo.com/video/76979871?h=abcdef1234")).toMatchObject({ hash: "abcdef1234" });
  });

  it("refuses everything else", () => {
    for (const url of [
      "",
      "dQw4w9WgXcQ",
      "javascript:alert(1)",
      "https://evil.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com@evil.com/watch?v=dQw4w9WgXcQ",
      "https://evil.com/?u=https://youtu.be/dQw4w9WgXcQ",
      'https://youtu.be/"><script>',
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/playlist?list=PL123",
      "https://vimeo.com/channels/staffpicks",
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>',
    ])
      expect(parseVideoUrl(url), url).toBeNull();
  });

  it("builds the embed address itself", () => {
    const url = embedUrl({ kind: "youtube", videoId: "dQw4w9WgXcQ" }, { controls: false, origin: "https://a.b" })!;
    expect(url.startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?")).toBe(true);
    expect(url).toContain("controls=0");
    expect(embedUrl({ kind: "upload", path: "x" }, { controls: true, origin: "" })).toBeNull();
  });

  it("follows the host's playback on the server's clock", () => {
    const at = "2026-12-21T12:00:00.000Z";
    const now = Date.parse(at) + 5000;
    expect(videoPositionMs({ status: "playing", positionMs: 2000, at }, now)).toBe(7000);
    expect(videoPositionMs({ status: "paused", positionMs: 2000, at }, now)).toBe(2000);
  });
});

describe("slide content", () => {
  it("accepts each type's defaults and refuses anything it doesn't know", () => {
    for (const type of SLIDE_TYPES) {
      expect(parseSlideContent(type, defaultContent(type)).success, type).toBe(true);
      expect(parseSlideContent(type, undefined).success, type).toBe(true);
      expect(parseSlideContent(type, { ...defaultContent(type), html: "<b>" }).success, type).toBe(false);
    }
    expect(parseSlideContent("TITLE", { ...defaultContent("TITLE"), countdownSeconds: 7 }).success).toBe(false);
    expect(parseSlideContent("IMAGE", { ...defaultContent("IMAGE"), background: "url(x)" }).success).toBe(false);
  });

  it("stores only a provider and id, or a video in a family's quiz folder", () => {
    const video = (source: unknown) => parseSlideContent("VIDEO", { ...defaultContent("VIDEO"), source }).success;
    const id = "00000000-0000-4000-8000-000000000001";
    expect(video({ kind: "youtube", videoId: "dQw4w9WgXcQ" })).toBe(true);
    expect(video({ kind: "upload", path: `${id}/quizzes/${id}.mp4` })).toBe(true);
    expect(video({ kind: "youtube", videoId: "dQw4w9WgXcQ", src: "https://evil" })).toBe(false);
    expect(video({ kind: "upload", path: "https://evil/x.mp4" })).toBe(false);
    expect(video({ kind: "upload", path: `${id}/files/${id}.mp4` })).toBe(false);
    expect(video({ kind: "upload", path: `${id}/quizzes/${id}.html` })).toBe(false);
  });

  it("reads old or broken stored content with safe defaults", () => {
    expect(readContent("SINGLE_CHOICE", null)).toEqual({ speedBonus: true, keepOrder: false });
    expect(readContent("TITLE", { background: "red;}", subtitle: 4, countdownSeconds: 5 })).toMatchObject({
      background: "stage",
      subtitle: "",
      countdownSeconds: 5,
    });
  });
});

describe("drafts", () => {
  const draft = (questions: unknown[]) => quizDraftSchema.safeParse({ title: "T", category: "SCIENCE", questions });
  const raw = { prompt: "P", explanation: null, imagePath: null, timeLimitSeconds: 20, points: 1000 };

  it("drops what a type can't have: a poll has no right answer or points", () => {
    const parsed = draft([
      { ...raw, type: "POLL", options: [{ text: "a", isCorrect: true, imagePath: "f/x.png" }, { text: "b", isCorrect: false }] },
      { ...raw, type: "TITLE", options: [{ text: "a", isCorrect: true }] },
    ]);
    expect(parsed.success).toBe(true);
    const [poll, title] = parsed.data!.questions;
    expect(poll).toMatchObject({ points: 0, options: [{ isCorrect: false, imagePath: null }, { isCorrect: false }] });
    expect(title).toMatchObject({ points: 0, options: [] });
  });

  it("still accepts a question saved by an app that knows no content", () => {
    const parsed = draft([{ ...raw, type: "SINGLE_CHOICE", options: [{ text: "a", isCorrect: true }, { text: "b", isCorrect: false }] }]);
    expect(parsed.data!.questions[0].content).toEqual({ speedBonus: true, keepOrder: false });
  });
});

describe("publishing", () => {
  it("asks only for what each slide needs", () => {
    expect(issues(good(), slide("TITLE", { prompt: "" }))).toEqual(["Slide 2 needs a title."]);
    expect(issues(good(), slide("IMAGE", { prompt: "" }))).toEqual(["Slide 2 needs an image."]);
    expect(issues(good(), slide("VIDEO", { prompt: "" }))).toEqual(["Slide 2 needs a video."]);
    expect(issues(good(), slide("LEADERBOARD", { prompt: "" }))).toEqual([]);
    expect(issues(withTexts("POLL", ["a", "b"]))).toEqual([]);
    expect(issues(withTexts("POLL", ["a"]))).toEqual(["Slide 1 needs at least 2 answers."]);
  });

  it("lets a puzzle piece be a picture, but not nothing", () => {
    const puzzle: EditorQuestion = withTexts("PUZZLE", ["a", ""]);
    expect(issues(puzzle)).toEqual(["Slide 1 has an empty item."]);
    puzzle.options[1] = { ...puzzle.options[1], imagePath: "f/quizzes/x.png" };
    expect(issues(puzzle)).toEqual([]);
  });

  it("needs something to play, and one leaderboard at the very end", () => {
    expect(issues(slide("TITLE"))).toEqual(["Add at least one question or poll."]);
    expect(issues(slide("LEADERBOARD"), good())).toEqual(["The final leaderboard must be the last slide."]);
    expect(issues(good(), slide("LEADERBOARD"), slide("LEADERBOARD"))).toEqual(["A quiz has only one final leaderboard."]);
    expect(leaderboardLast([slide("LEADERBOARD"), good()]).map((s) => s.type)).toEqual(["SINGLE_CHOICE", "LEADERBOARD"]);
  });
});

describe("editing", () => {
  it("changes type without inventing answers or points", () => {
    const poll = changeType(good(), "POLL", "en");
    expect(poll.points).toBe(0);
    expect(poll.options.map((o) => [o.text, o.isCorrect])).toEqual([["a", false], ["b", false]]);
    expect(changeType(poll, "SINGLE_CHOICE", "en")).toMatchObject({ points: 1000, options: [{ isCorrect: true }, { isCorrect: false }] });
    expect(changeType(good(), "TITLE", "en").options).toEqual([]);
    expect(changeType(slide("TITLE"), "PUZZLE", "en").options).toHaveLength(4);
  });

  it("estimates a quiz's length from all its slides", () => {
    expect(estimateQuizDurationSeconds([{ timeLimitSeconds: 20 }])).toBe(30);
    expect(estimateQuizDurationSeconds([good(), slide("TITLE"), slide("VIDEO", { content: { ...defaultContent("VIDEO"), durationSeconds: 95 } })])).toBe(140);
  });
});

describe("map pin", () => {
  const target = { x: 0.4, y: 0.6 };
  const content = (patch: Record<string, unknown> = {}) => ({ ...defaultContent("MAP_PIN"), ...patch });

  it("accepts only a spot on the picture, one of the radii and a sane shape", () => {
    const ok = (patch: Record<string, unknown>) => parseSlideContent("MAP_PIN", content(patch)).success;
    expect(ok({ target, radius: 0.04, aspect: 1.5 })).toBe(true);
    expect(ok({ target: { x: 1.2, y: 0.5 } })).toBe(false);
    expect(ok({ target: { x: -0.1, y: 0.5 } })).toBe(false);
    expect(ok({ target: { ...target, z: 1 } })).toBe(false);
    expect(ok({ radius: 0.9 })).toBe(false);
    expect(ok({ aspect: 0 })).toBe(false);
  });

  it("needs a picture, a marked spot and a question before publishing", () => {
    expect(issues(slide("MAP_PIN"))).toEqual(["Slide 1 needs a map or picture."]);
    expect(issues(slide("MAP_PIN", { imagePath: "f/quizzes/map.png" }))).toEqual(["Slide 1 needs the right spot marked on the picture."]);
    expect(issues(slide("MAP_PIN", { imagePath: "f/quizzes/map.png", content: content({ target }) as never }))).toEqual([]);
  });

  it("strips the right spot from content, and measures distance in picture widths", () => {
    expect(withoutAnswer("MAP_PIN", content({ target }))).toMatchObject({ target: null });
    // On a picture twice as wide as it is tall, half the height is a quarter of the width.
    expect(pinDistance({ x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }, 2)).toBeCloseTo(0.25);
    expect(pinCloseness(0, 0.08)).toBe(1);
    expect(pinCloseness(0.02, 0.08)).toBe(1);
    expect(pinCloseness(0.08, 0.08)).toBe(0.5);
    expect(pinCloseness(0.0801, 0.08)).toBe(0);
  });
});
