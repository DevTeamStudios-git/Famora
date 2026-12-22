import { describe, expect, it } from "vitest";

import { SLIDE_TYPES, isScored, type SlideType } from "@/lib/games/builder/slides";
import { createSeededRandom } from "@/lib/games/random";
import { isPuzzleCorrect, scoreAnswer, scoringRules } from "@/lib/games/scoring";
import { DEFAULT_GAME_SETTINGS, type GameSettings } from "@/lib/games/settings";
import { applySlideAction, initialSlideState } from "@/lib/games/slide-state";
import { buildSessionSnapshot, type SourceQuestion } from "@/lib/games/snapshot";
import {
  isAcceptingAnswers,
  pendingSystemEvent,
  transition,
  type GameEvent,
  type SessionSnapshot,
} from "@/lib/games/state-machine";

const T0 = new Date("2026-12-21T12:00:00.000Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
const lobby = (count: number): SessionSnapshot => ({
  state: "LOBBY",
  currentIndex: -1,
  questionCount: count,
  questionStartedAt: null,
  questionEndsAt: null,
  phaseEndsAt: null,
  pausedAt: null,
});

function run(types: SlideType[], settings: Partial<GameSettings> = {}) {
  let snapshot = lobby(types.length);
  const s = { ...DEFAULT_GAME_SETTINGS, ...settings };
  const step = (event: GameEvent, now = T0, actor: "HOST" | "SYSTEM" = "HOST") => {
    const result = transition(snapshot, event, actor, {
      now,
      settings: s,
      questionTimeLimitSeconds: () => 20,
      slideType: (i) => types[i] ?? "SINGLE_CHOICE",
    });
    if (result.ok) snapshot = { ...snapshot, ...result.patch };
    return result;
  };
  return { step, now: () => snapshot, settings: s };
}

describe("a presentation with every slide type", () => {
  it("walks through all of them in order", () => {
    const g = run(["TITLE", "SINGLE_CHOICE", "IMAGE", "TRUE_FALSE", "POLL", "VIDEO", "PUZZLE", "LEADERBOARD"]);
    const path: string[] = [];
    g.step({ type: "START", playerCount: 2 });
    for (let i = 0; i < 40 && g.now().state !== "COMPLETED"; i++) {
      path.push(`${g.now().currentIndex}:${g.now().state}`);
      g.step({ type: g.now().state === "QUESTION_ACTIVE" ? "REVEAL" : "NEXT" });
    }
    expect(path).toEqual([
      "0:PRESENTING",
      "1:QUESTION_ACTIVE",
      "1:ANSWER_REVEAL",
      "1:LEADERBOARD",
      "2:PRESENTING",
      "3:QUESTION_ACTIVE",
      "3:ANSWER_REVEAL",
      "3:LEADERBOARD",
      // A poll shows its results and moves on: it changed no score.
      "4:QUESTION_ACTIVE",
      "4:ANSWER_REVEAL",
      "5:PRESENTING",
      "6:QUESTION_ACTIVE",
      // The ranking isn't shown twice in a row.
      "6:ANSWER_REVEAL",
      "7:LEADERBOARD",
    ]);
  });

  it("ends with the ranking even without a leaderboard slide, if anything was scored", () => {
    const g = run(["SINGLE_CHOICE", "IMAGE"]);
    g.step({ type: "START", playerCount: 1 });
    g.step({ type: "REVEAL" });
    g.step({ type: "NEXT" });
    g.step({ type: "NEXT" });
    expect(g.now().state).toBe("PRESENTING");
    g.step({ type: "NEXT" });
    expect(g.now().state).toBe("LEADERBOARD");
    const polls = run(["POLL"]);
    polls.step({ type: "START", playerCount: 1 });
    polls.step({ type: "REVEAL" });
    polls.step({ type: "NEXT" });
    expect(polls.now().state).toBe("COMPLETED");
  });

  it("counts only scored slides for the leaderboard frequency", () => {
    const g = run(["SINGLE_CHOICE", "TITLE", "SINGLE_CHOICE", "TITLE"], { leaderboardFrequency: "EVERY_TWO" });
    g.step({ type: "START", playerCount: 1 });
    g.step({ type: "REVEAL" });
    g.step({ type: "NEXT" });
    expect(g.now()).toMatchObject({ state: "PRESENTING", currentIndex: 1 });
    g.step({ type: "NEXT" });
    g.step({ type: "REVEAL" });
    g.step({ type: "NEXT" });
    expect(g.now()).toMatchObject({ state: "LEADERBOARD", currentIndex: 2 });
  });

  it("goes back only to presentation slides", () => {
    const g = run(["SINGLE_CHOICE", "TITLE", "IMAGE", "SINGLE_CHOICE"]);
    g.step({ type: "START", playerCount: 1 });
    expect(g.step({ type: "PREVIOUS" }).ok).toBe(false);
    g.step({ type: "REVEAL" });
    g.step({ type: "NEXT" });
    g.step({ type: "NEXT" });
    g.step({ type: "NEXT" });
    expect(g.now().currentIndex).toBe(2);
    expect(g.step({ type: "PREVIOUS" }).ok).toBe(true);
    expect(g.now().currentIndex).toBe(1);
    // Before it comes a question that was already played.
    expect(g.step({ type: "PREVIOUS" }).ok).toBe(false);
  });
});

describe("polls", () => {
  it("close and reveal only when the host says so", () => {
    const g = run(["POLL"]);
    g.step({ type: "START", playerCount: 1 });
    expect(pendingSystemEvent(g.now(), g.settings, at(60), "POLL")).toBeNull();
    expect(g.step({ type: "ALL_ANSWERED" }, at(1), "SYSTEM").ok).toBe(false);
    expect(g.step({ type: "DEADLINE" }, at(60), "SYSTEM").ok).toBe(false);
    expect(isAcceptingAnswers(g.now(), at(5))).toBe(true);
    expect(g.step({ type: "CLOSE" }, at(5)).ok).toBe(true);
    expect(g.now().state).toBe("QUESTION_ACTIVE");
    expect(isAcceptingAnswers(g.now(), at(5))).toBe(false);
    expect(g.step({ type: "CLOSE" }, at(6)).ok).toBe(false);
    expect(g.step({ type: "REVEAL" }, at(6)).ok).toBe(true);
  });

  it("keep their own time when the host sets one timer for all questions", () => {
    const g = run(["POLL", "SINGLE_CHOICE"], { timerMode: "GLOBAL", timerSeconds: 60 });
    g.step({ type: "START", playerCount: 1 });
    expect(g.now().questionEndsAt).toEqual(at(20));
  });
});

describe("what the host does on a slide", () => {
  const video = { type: "VIDEO" as const, content: { advanceOnEnd: true } };
  const apply = (slide: Parameters<typeof applySlideAction>[0], state: object, action: Parameters<typeof applySlideAction>[2], now: Date, ranks?: number[]) => {
    const result = applySlideAction(slide, state, action, now, ranks);
    if (!result.ok) throw new Error(result.error);
    return result;
  };

  it("plays, pauses and restarts a video from the right place", () => {
    let { state } = apply(video, initialSlideState(video, T0), "VIDEO_PLAY", T0);
    state = apply(video, state, "VIDEO_PAUSE", at(10)).state;
    expect(state.video).toMatchObject({ status: "paused", positionMs: 10_000 });
    state = apply(video, state, "VIDEO_PLAY", at(30)).state;
    state = apply(video, state, "VIDEO_PAUSE", at(35)).state;
    expect(state.video?.positionMs).toBe(15_000);
    // The end reported while paused is a late message: nothing moves.
    expect(apply(video, state, "VIDEO_ENDED", at(36)).advance).toBeUndefined();
    state = apply(video, state, "VIDEO_RESTART", at(40)).state;
    expect(state.video).toMatchObject({ status: "playing", positionMs: 0 });
    expect(apply(video, state, "VIDEO_ENDED", at(50)).advance).toBe(true);
  });

  it("never lets auto-advance skip a playing video, or run while paused", () => {
    const g = run(["VIDEO", "TITLE", "SINGLE_CHOICE"], { autoAdvance: true, autoAdvanceSeconds: 5 });
    g.step({ type: "START", playerCount: 1 });
    expect(pendingSystemEvent(g.now(), g.settings, at(600), "VIDEO")).toBeNull();
    g.step({ type: "PAUSE" });
    expect(g.step({ type: "NEXT" }).ok).toBe(false);
    g.step({ type: "RESUME" });
    expect(g.now().phaseEndsAt).toBeNull();
    g.step({ type: "NEXT" });
    expect(pendingSystemEvent(g.now(), g.settings, at(6), "TITLE")).toBe("AUTO_ADVANCE");
  });

  it("runs an intro countdown even without auto-advance", () => {
    const title = { type: "TITLE" as const, content: { countdownSeconds: 5 } };
    expect(apply(title, {}, "COUNTDOWN", T0).phaseEndsAt).toEqual(at(5));
    expect(applySlideAction({ type: "TITLE", content: {} }, {}, "COUNTDOWN", T0).ok).toBe(false);
    const counting = { ...lobby(2), state: "PRESENTING" as const, currentIndex: 0, phaseEndsAt: at(5) };
    expect(pendingSystemEvent(counting, DEFAULT_GAME_SETTINGS, at(4), "TITLE")).toBeNull();
    expect(pendingSystemEvent(counting, DEFAULT_GAME_SETTINGS, at(5), "TITLE")).toBe("AUTO_ADVANCE");
  });

  it("reveals the podium place by place, skipping places nobody holds", () => {
    const board = { type: "LEADERBOARD" as const, content: {} };
    const steps = (ranks: number[]) => {
      const seen: number[] = [];
      let state = initialSlideState(board, T0);
      while ((state.podiumStep ?? 0) < 4) seen.push((state = apply(board, state, "PODIUM_NEXT", T0, ranks).state).podiumStep!);
      return seen;
    };
    expect(steps([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    expect(steps([1])).toEqual([3, 4]);
    expect(steps([1, 1, 3])).toEqual([1, 3, 4]);
  });

  it("refuses actions the slide doesn't have", () => {
    expect(applySlideAction({ type: "IMAGE", content: {} }, {}, "VIDEO_PLAY", T0).ok).toBe(false);
    expect(applySlideAction(video, {}, "PODIUM_ALL", T0).ok).toBe(false);
    expect(applySlideAction(undefined, {}, "CAPTION_SHOW", T0).ok).toBe(false);
  });
});

describe("snapshots of slides", () => {
  const source = (type: SlideType, i: number, content?: unknown): SourceQuestion => ({
    id: `s${i}`,
    type,
    prompt: "",
    explanation: null,
    imagePath: null,
    timeLimitSeconds: 20,
    points: 1000,
    content,
    position: i,
    options: ["a", "b", "c"].map((o, p) => ({ id: `${i}-${o}`, text: o, isCorrect: p === 0, position: p })),
  });
  const settings = { ...DEFAULT_GAME_SETTINGS, shuffleQuestions: true, shuffleAnswers: true };

  it("mixes questions but leaves every other slide in place", () => {
    const types: SlideType[] = ["TITLE", "SINGLE_CHOICE", "PUZZLE", "TRUE_FALSE", "IMAGE", "SINGLE_CHOICE", "SINGLE_CHOICE", "LEADERBOARD"];
    const quiz = types.map((t, i) => source(t, i));
    let mixed = false;
    for (let seed = 0; seed < 30; seed++) {
      const out = buildSessionSnapshot(quiz, settings, createSeededRandom(seed)).map((q) => q.sourceQuestionId);
      expect([out[0], out[4], out[7]]).toEqual(["s0", "s4", "s7"]);
      expect([...out.slice(1, 4)].sort()).toEqual(["s1", "s2", "s3"]);
      mixed ||= out[1] !== "s1";
    }
    expect(mixed).toBe(true);
  });

  it("never hands out a solved puzzle, and remembers the right order", () => {
    for (let seed = 0; seed < 60; seed++) {
      const [puzzle] = buildSessionSnapshot([source("PUZZLE", 0)], DEFAULT_GAME_SETTINGS, createSeededRandom(seed));
      expect(puzzle.options.map((o) => o.text).join("")).not.toBe("abc");
      expect([...puzzle.options].sort((a, b) => a.correctPosition! - b.correctPosition!).map((o) => o.text).join("")).toBe("abc");
      expect(puzzle.options.every((o) => !o.isCorrect)).toBe(true);
    }
  });

  it("respects a fixed answer order, and gives unscored slides no points", () => {
    const fixed = source("SINGLE_CHOICE", 0, { speedBonus: true, keepOrder: true });
    for (let seed = 0; seed < 10; seed++)
      expect(buildSessionSnapshot([fixed], settings, createSeededRandom(seed))[0].options.map((o) => o.text)).toEqual(["a", "b", "c"]);
    for (const type of SLIDE_TYPES)
      expect(buildSessionSnapshot([source(type, 0)], settings, createSeededRandom(1))[0].points).toBe(isScored(type) ? 1000 : 0);
  });
});

describe("scoring", () => {
  it("scores a puzzle all or nothing", () => {
    expect(isPuzzleCorrect(["a", "b", "c"], ["a", "b", "c"])).toBe(true);
    expect(isPuzzleCorrect(["a", "c", "b"], ["a", "b", "c"])).toBe(false);
    expect(isPuzzleCorrect(["a", "b"], ["a", "b", "c"])).toBe(false);
    expect(isPuzzleCorrect([], [])).toBe(false);
  });

  it("gives no speed bonus on a slide that turned it off", () => {
    const input = { isCorrect: true, questionPoints: 1000, responseMs: 0, timeLimitMs: 20_000, streakBefore: 0, rules: scoringRules(DEFAULT_GAME_SETTINGS) };
    expect(scoreAnswer(input).points).toBe(1500);
    expect(scoreAnswer({ ...input, speedBonus: false }).points).toBe(1000);
  });
});
