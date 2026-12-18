import { describe, expect, it } from "vitest";
import { ANSWER_GRACE_MS } from "@/lib/games/constants";
import { DEFAULT_GAME_SETTINGS, type GameSettings } from "@/lib/games/settings";
import {
  isAcceptingAnswers,
  leaderboardDue,
  pendingSystemEvent,
  responseMs,
  transition,
  type GameEvent,
  type SessionSnapshot,
} from "@/lib/games/state-machine";

const t0 = new Date("2026-12-18T12:00:00.000Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

const lobby = (questionCount = 3): SessionSnapshot => ({
  state: "LOBBY",
  currentIndex: -1,
  questionCount,
  questionStartedAt: null,
  questionEndsAt: null,
  phaseEndsAt: null,
  pausedAt: null,
});

const ctx = (now: Date, patch: Partial<GameSettings> = {}) => ({
  now,
  settings: { ...DEFAULT_GAME_SETTINGS, ...patch },
  questionTimeLimitSeconds: () => 20,
});

function run(snapshot: SessionSnapshot, event: GameEvent, now: Date, patch: Partial<GameSettings> = {}) {
  const result = transition(snapshot, event, ["DEADLINE", "AUTO_ADVANCE", "ALL_ANSWERED"].includes(event.type) ? "SYSTEM" : "HOST", ctx(now, patch));
  if (!result.ok) throw new Error(result.error);
  return { ...snapshot, ...result.patch, result };
}

describe("game state machine", () => {
  it("runs a full game: LOBBY → Q → REVEAL → LEADERBOARD → … → COMPLETED", () => {
    let s = run(lobby(2), { type: "START", playerCount: 2 }, t0);
    expect(s.state).toBe("QUESTION_ACTIVE");
    expect(s.currentIndex).toBe(0);
    expect(s.questionEndsAt).toEqual(at(20_000));
    expect(s.result.event).toBe("GAME_STARTED");
    expect(s.result.startedIndex).toBe(0);

    s = run(s, { type: "REVEAL" }, at(5000));
    expect(s.state).toBe("ANSWER_REVEAL");
    expect(s.result.revealIndex).toBe(0);
    expect(s.questionEndsAt).toEqual(at(5000)); // early reveal closes answers

    s = run(s, { type: "NEXT" }, at(8000));
    expect(s.state).toBe("LEADERBOARD");

    s = run(s, { type: "NEXT" }, at(9000));
    expect(s.state).toBe("QUESTION_ACTIVE");
    expect(s.currentIndex).toBe(1);
    expect(s.result.event).toBe("QUESTION_STARTED");

    s = run(s, { type: "DEADLINE" }, at(9000 + 20_000 + ANSWER_GRACE_MS));
    expect(s.state).toBe("ANSWER_REVEAL");
    s = run(s, { type: "NEXT" }, at(40_000));
    expect(s.state).toBe("LEADERBOARD");
    s = run(s, { type: "NEXT" }, at(41_000));
    expect(s.state).toBe("COMPLETED");
    expect(s.result.event).toBe("GAME_COMPLETED");
    expect(s.result.patch.completedAt).toEqual(at(41_000));
  });

  it("rejects invalid transitions", () => {
    const s = lobby();
    for (const event of [{ type: "REVEAL" }, { type: "NEXT" }, { type: "PAUSE" }, { type: "END" }] as GameEvent[])
      expect(transition(s, event, "HOST", ctx(t0)).ok).toBe(false);
    const active = run(s, { type: "START", playerCount: 1 }, t0);
    expect(transition(active, { type: "START", playerCount: 1 }, "HOST", ctx(t0)).ok).toBe(false);
    expect(transition(active, { type: "NEXT" }, "HOST", ctx(t0)).ok).toBe(false);
  });

  it("only lets the host (or a moderator) drive gameplay", () => {
    const result = transition(lobby(), { type: "START", playerCount: 3 }, "SYSTEM", ctx(t0));
    expect(result.ok).toBe(false);
    expect(transition(lobby(), { type: "START", playerCount: 3 }, "MODERATOR", ctx(t0)).ok).toBe(true);
  });

  it("enforces the minimum player count and non-empty quizzes", () => {
    expect(transition(lobby(), { type: "START", playerCount: 1 }, "HOST", ctx(t0, { minPlayers: 2 })).ok).toBe(false);
    expect(transition(lobby(0), { type: "START", playerCount: 5 }, "HOST", ctx(t0)).ok).toBe(false);
  });

  it("does not reveal on DEADLINE before the deadline plus grace", () => {
    const s = run(lobby(), { type: "START", playerCount: 1 }, t0);
    expect(transition(s, { type: "DEADLINE" }, "SYSTEM", ctx(at(20_000))).ok).toBe(false);
    expect(transition(s, { type: "DEADLINE" }, "SYSTEM", ctx(at(20_000 + ANSWER_GRACE_MS))).ok).toBe(true);
  });

  it("waits for the host with manual reveal", () => {
    const s = run(lobby(), { type: "START", playerCount: 1 }, t0, { revealMode: "MANUAL" });
    const late = at(60_000);
    expect(pendingSystemEvent(s, { ...DEFAULT_GAME_SETTINGS, revealMode: "MANUAL" }, late)).toBeNull();
    expect(transition(s, { type: "DEADLINE" }, "SYSTEM", ctx(late, { revealMode: "MANUAL" })).ok).toBe(false);
    expect(isAcceptingAnswers(s, late)).toBe(false);
    expect(transition(s, { type: "REVEAL" }, "HOST", ctx(late, { revealMode: "MANUAL" })).ok).toBe(true);
  });

  it("skips leaderboards according to frequency but always shows the final one", () => {
    expect([0, 1, 2, 3].map((i) => leaderboardDue(i, 4, "EVERY"))).toEqual([true, true, true, true]);
    expect([0, 1, 2, 3, 4].map((i) => leaderboardDue(i, 5, "EVERY_TWO"))).toEqual([false, true, false, true, true]);
    expect([0, 1, 2].map((i) => leaderboardDue(i, 3, "END"))).toEqual([false, false, true]);

    const settings = { leaderboardFrequency: "END" as const };
    let s = run(lobby(2), { type: "START", playerCount: 1 }, t0, settings);
    s = run(s, { type: "REVEAL" }, at(1000), settings);
    s = run(s, { type: "NEXT" }, at(2000), settings);
    expect(s.state).toBe("QUESTION_ACTIVE");
    expect(s.currentIndex).toBe(1);
    s = run(s, { type: "REVEAL" }, at(3000), settings);
    s = run(s, { type: "NEXT" }, at(4000), settings);
    expect(s.state).toBe("LEADERBOARD");
  });

  it("auto-advances after the results phase when enabled", () => {
    const settings = { autoAdvance: true, autoAdvanceSeconds: 5 };
    let s = run(lobby(), { type: "START", playerCount: 1 }, t0, settings);
    s = run(s, { type: "REVEAL" }, at(1000), settings);
    expect(s.phaseEndsAt).toEqual(at(6000));
    const merged = { ...DEFAULT_GAME_SETTINGS, ...settings };
    expect(pendingSystemEvent(s, merged, at(5999))).toBeNull();
    expect(pendingSystemEvent(s, merged, at(6000))).toBe("AUTO_ADVANCE");
    expect(transition(s, { type: "AUTO_ADVANCE" }, "SYSTEM", ctx(at(5000), settings)).ok).toBe(false);
    s = run(s, { type: "AUTO_ADVANCE" }, at(6000), settings);
    expect(s.state).toBe("LEADERBOARD");
  });

  it("pauses only between questions and blocks advancing while paused", () => {
    let s = run(lobby(), { type: "START", playerCount: 1 }, t0);
    expect(transition(s, { type: "PAUSE" }, "HOST", ctx(t0)).ok).toBe(false);
    s = run(s, { type: "REVEAL" }, at(1000));
    expect(transition(s, { type: "PAUSE" }, "HOST", ctx(at(1000), { allowPause: false })).ok).toBe(false);
    s = run(s, { type: "PAUSE" }, at(1500));
    expect(s.pausedAt).toEqual(at(1500));
    expect(transition(s, { type: "NEXT" }, "HOST", ctx(at(2000))).ok).toBe(false);
    expect(pendingSystemEvent(s, { ...DEFAULT_GAME_SETTINGS, autoAdvance: true }, at(99_000))).toBeNull();
    s = run(s, { type: "RESUME" }, at(2000));
    expect(s.pausedAt).toBeNull();
    expect(run(s, { type: "NEXT" }, at(2500)).state).toBe("LEADERBOARD");
  });

  it("ends early as COMPLETED and cancels from any active state", () => {
    const s = run(lobby(), { type: "START", playerCount: 1 }, t0);
    expect(run(s, { type: "END" }, at(1)).state).toBe("COMPLETED");
    expect(run(lobby(), { type: "CANCEL" }, t0).state).toBe("CANCELLED");
    const done = run(s, { type: "CANCEL" }, at(1));
    expect(transition(done, { type: "CANCEL" }, "HOST", ctx(t0)).ok).toBe(false);
    expect(transition(done, { type: "DEADLINE" }, "SYSTEM", ctx(t0)).ok).toBe(false);
  });

  it("accepts answers only inside the window and measures response time on the server clock", () => {
    const s = run(lobby(), { type: "START", playerCount: 1 }, t0);
    expect(isAcceptingAnswers(s, at(-1))).toBe(false);
    expect(isAcceptingAnswers(s, at(0))).toBe(true);
    expect(isAcceptingAnswers(s, at(20_000 + ANSWER_GRACE_MS))).toBe(true);
    expect(isAcceptingAnswers(s, at(20_000 + ANSWER_GRACE_MS + 1))).toBe(false);
    expect(responseMs(s, at(7500))).toBe(7500);
    expect(responseMs(s, at(-500))).toBe(0);
    expect(responseMs(s, at(20_900))).toBe(20_000); // inside grace: clamped to the limit
  });

  it("reveals early when everyone answered, only in automatic reveal mode", () => {
    const s = run(lobby(), { type: "START", playerCount: 2 }, t0);
    expect(run(s, { type: "ALL_ANSWERED" }, at(3000)).state).toBe("ANSWER_REVEAL");
    const manual = run(lobby(), { type: "START", playerCount: 2 }, t0, { revealMode: "MANUAL" });
    expect(transition(manual, { type: "ALL_ANSWERED" }, "SYSTEM", ctx(at(3000), { revealMode: "MANUAL" })).ok).toBe(false);
  });

  it("uses the global timer when configured", () => {
    const s = run(lobby(), { type: "START", playerCount: 1 }, t0, { timerMode: "GLOBAL", timerSeconds: 45 });
    expect(s.questionEndsAt).toEqual(at(45_000));
  });
});
