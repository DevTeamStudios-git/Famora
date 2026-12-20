import { describe, expect, it } from "vitest";

import { DEFAULT_GAME_SETTINGS } from "@/lib/games/settings";
import {
  buildResultsView,
  buildSessionView,
  type LoadedParticipant,
  type LoadedQuestion,
  type LoadedSession,
  type Viewer,
} from "@/server/games/views";

const now = new Date("2026-12-18T12:00:30.000Z");
const HOST = "host-member";
const ALICE = "alice-member";
const BOB = "bob-member";

const participant = (id: string, memberId: string, patch: Partial<LoadedParticipant> = {}): LoadedParticipant => ({
  id,
  memberId,
  displayNameSnapshot: memberId === ALICE ? "Alice Real" : "Bob Real",
  avatarPathSnapshot: `avatars/${memberId}.png`,
  gameName: memberId === ALICE ? "Curious Panda" : "Cosmic Fox",
  avatarToken: "star-teal",
  avatarConfig: null,
  score: 0,
  correctCount: 0,
  incorrectCount: 0,
  answeredCount: 0,
  streak: 0,
  maxStreak: 0,
  totalResponseMs: 0,
  rank: null,
  previousRank: null,
  status: "ACTIVE",
  lastSeenAt: new Date(now.getTime() - 1000),
  ...patch,
});

const session = (patch: Partial<LoadedSession> = {}): LoadedSession => ({
  id: "s1",
  lobbyLocked: false,
  code: "7KQ9MP",
  quizId: "q1",
  quizTitle: "The Great Family Quiz",
  state: "QUESTION_ACTIVE",
  stateVersion: 3,
  currentIndex: 0,
  questionCount: 2,
  settings: DEFAULT_GAME_SETTINGS,
  hostMemberId: HOST,
  hostName: "Host Person",
  hostLastSeenAt: new Date(now.getTime() - 2000),
  questionStartedAt: new Date(now.getTime() - 10_000),
  questionEndsAt: new Date(now.getTime() + 10_000),
  phaseEndsAt: null,
  pausedAt: null,
  completedAt: null,
  participants: [
    participant("pa", ALICE, { score: 1400, correctCount: 1, totalResponseMs: 3000, rank: 1 }),
    participant("pb", BOB, { score: 0, rank: 2 }),
  ],
  ...patch,
});

const question = (patch: Partial<LoadedQuestion> = {}): LoadedQuestion => ({
  id: "sq0",
  position: 0,
  type: "SINGLE_CHOICE",
  prompt: "Which planet has the most moons?",
  explanation: "Saturn leads the count.",
  imagePath: null,
  timeLimitSeconds: 20,
  points: 1000,
  revealedAt: null,
  options: [
    { id: "o1", text: "Jupiter", isCorrect: false, position: 0 },
    { id: "o2", text: "Saturn", isCorrect: true, position: 1 },
  ],
  answers: [{ participantId: "pa", isCorrect: true, points: 1400, responseMs: 3000, selections: [{ optionId: "o2" }] }],
  ...patch,
});

const viewer = (memberId: string, patch: Partial<Viewer> = {}): Viewer => ({
  memberId,
  canModerate: false,
  canHost: true,
  ...patch,
});

describe("session views", () => {
  it("never includes the answer key while a question is running", () => {
    for (const who of [ALICE, BOB, HOST]) {
      const view = buildSessionView(session(), question(), viewer(who), now)!;
      const json = JSON.stringify(view);
      expect(view.reveal).toBeNull();
      expect(json).not.toContain("isCorrect");
      expect(json).not.toContain("correctOptionIds");
      expect(json).not.toContain("Saturn leads"); // explanation
      expect(view.question?.options.map((o) => o.label)).toEqual(["A", "B"]);
    }
  });

  it("does not expose other players' scores before the leaderboard", () => {
    const view = buildSessionView(session(), question(), viewer(BOB), now)!;
    expect(view.standings).toBeNull();
    expect(JSON.stringify(view)).not.toContain("1400");
    if (view.role === "PARTICIPANT") {
      expect(view.me.score).toBe(0);
      expect(view.me.rank).toBeNull();
    }
  });

  it("shows my locked answer but not whether it is correct before reveal", () => {
    const view = buildSessionView(session(), question(), viewer(ALICE), now)!;
    expect(view.role).toBe("PARTICIPANT");
    if (view.role === "PARTICIPANT") {
      expect(view.me.submittedOptionIds).toEqual(["o2"]);
      expect(view.me.lastResult).toBeNull();
    }
  });

  it("reveals answers, explanation and my result in ANSWER_REVEAL", () => {
    const view = buildSessionView(
      session({ state: "ANSWER_REVEAL" }),
      question({ revealedAt: now }),
      viewer(BOB),
      now,
    )!;
    expect(view.reveal?.correctOptionIds).toEqual(["o2"]);
    expect(view.reveal?.explanation).toBe("Saturn leads the count.");
    expect(view.reveal?.distribution).toEqual({ o1: 0, o2: 1 });
    if (view.role === "PARTICIPANT") expect(view.me.lastResult).toEqual({ status: "UNANSWERED", points: 0 });
    const noExplanation = buildSessionView(
      session({ state: "ANSWER_REVEAL", settings: { ...DEFAULT_GAME_SETTINGS, showExplanations: false } }),
      question({ revealedAt: now }),
      viewer(BOB),
      now,
    )!;
    expect(noExplanation.reveal?.explanation).toBeNull();
  });

  it("shows standings on the leaderboard with ranks and changes", () => {
    const view = buildSessionView(
      session({
        state: "LEADERBOARD",
        participants: [
          participant("pa", ALICE, { score: 1400, correctCount: 1, rank: 2, previousRank: 1 }),
          participant("pb", BOB, { score: 1500, correctCount: 1, rank: 1, previousRank: 2 }),
        ],
      }),
      question({ revealedAt: now }),
      viewer(ALICE),
      now,
    )!;
    expect(view.standings?.map((s) => [s.name, s.rank, s.change])).toEqual([
      ["Bob Real", 1, 1],
      ["Alice Real", 2, -1],
    ]);
    if (view.role === "PARTICIPANT") expect(view.me.rank).toBe(2);
  });

  it("hides real identities behind randomized names except from the host", () => {
    const random = session({ settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" }, state: "LOBBY", currentIndex: -1 });
    const asBob = buildSessionView(random, null, viewer(BOB), now)!;
    const json = JSON.stringify(asBob);
    expect(asBob.players.map((p) => p.name)).toEqual(["Curious Panda", "Cosmic Fox"]);
    expect(json).not.toContain("Alice Real");
    expect(json).not.toContain("avatars/");
    if (asBob.role === "PARTICIPANT") expect(asBob.me.name).toBe("Cosmic Fox");

    const asHost = buildSessionView(random, null, viewer(HOST), now)!;
    expect(asHost.role).toBe("HOST");
    if (asHost.role === "HOST")
      expect(asHost.identities).toContainEqual({ participantId: "pa", memberName: "Alice Real", gameName: "Curious Panda" });
  });

  it("uses Famora display names and avatars when randomized names are off", () => {
    const view = buildSessionView(session({ state: "LOBBY", currentIndex: -1 }), null, viewer(BOB), now)!;
    expect(view.players.map((p) => [p.name, p.avatarPath])).toEqual([
      ["Alice Real", "avatars/alice-member.png"],
      ["Bob Real", "avatars/bob-member.png"],
    ]);
  });

  it("refuses outsiders, gives moderators a host view and never mentions roles", () => {
    expect(buildSessionView(session(), question(), viewer("stranger"), now)).toBeNull();
    const mod = buildSessionView(session(), question(), viewer("stranger", { canModerate: true }), now)!;
    expect(mod.role).toBe("HOST");
    if (mod.role === "HOST") expect(mod.isHost).toBe(false);
    for (const v of [mod, buildSessionView(session(), question(), viewer(ALICE), now)!]) {
      const json = JSON.stringify(v);
      expect(json).not.toMatch(/internalRole|HIDDEN_ADMIN|displayRole/);
    }
  });

  it("derives disconnected players and host takeover availability", () => {
    const stale = session({
      hostLastSeenAt: new Date(now.getTime() - 4 * 60_000),
      participants: [
        participant("pa", ALICE),
        participant("pb", BOB, { lastSeenAt: new Date(now.getTime() - 60_000) }),
      ],
    });
    const view = buildSessionView(stale, question(), viewer(ALICE), now)!;
    expect(view.players.find((p) => p.participantId === "pb")?.status).toBe("DISCONNECTED");
    if (view.role === "PARTICIPANT") expect(view.canTakeOverHost).toBe(true);
    const fresh = buildSessionView(session(), question(), viewer(ALICE), now)!;
    if (fresh.role === "PARTICIPANT") expect(fresh.canTakeOverHost).toBe(false);
  });

  it("builds final results with personal statistics and ties", () => {
    const results = buildResultsView(
      session({
        state: "COMPLETED",
        completedAt: now,
        participants: [
          participant("pa", ALICE, { score: 2000, correctCount: 2, answeredCount: 2, maxStreak: 2, totalResponseMs: 8000 }),
          participant("pb", BOB, { score: 2000, correctCount: 2, answeredCount: 2, maxStreak: 2, totalResponseMs: 8000 }),
        ],
      }) as LoadedSession & { state: "COMPLETED" },
      [question({ revealedAt: now }), question({ id: "sq1", position: 1, revealedAt: now, answers: [] })],
      viewer(ALICE),
      now,
    );
    expect(results.winners.sort()).toEqual(["Alice Real", "Bob Real"]);
    expect(results.me?.stats).toEqual({
      score: 2000,
      correct: 2,
      incorrect: 0,
      unanswered: 0,
      accuracy: 100,
      averageResponseMs: 4000,
      bestStreak: 2,
    });
    expect(results.questions[0].correctAnswers).toEqual(["Saturn"]);
    expect(results.questions[0].myAnswer).toEqual({ optionTexts: ["Saturn"], status: "CORRECT", points: 1400 });
  });
});
