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
  gameName: null,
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
    const random = session({
      settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" },
      state: "LOBBY",
      currentIndex: -1,
      participants: [participant("pa", ALICE, { gameName: "Curious Panda" }), participant("pb", BOB, { gameName: "Cosmic Fox" })],
    });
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

  it("hides who is behind a chosen name from everyone but the host, during and after the game", () => {
    const participants = [
      participant("pa", ALICE, { gameName: "Captain", score: 500, answeredCount: 1 }),
      participant("pb", BOB, { answeredCount: 1 }),
    ];
    const playing = session({ participants });
    const asBob = buildSessionView(playing, null, viewer(BOB), now)!;
    expect(asBob.players.map((p) => [p.name, p.avatarPath])).toEqual([["Captain", null], ["Bob Real", "avatars/bob-member.png"]]);
    expect(JSON.stringify(asBob)).not.toMatch(/Alice Real|alice-member/);
    const asHost = buildSessionView(playing, null, viewer(HOST), now)!;
    if (asHost.role === "HOST") expect(asHost.identities[0]).toMatchObject({ participantId: "pa", memberName: "Alice Real" });

    const over = { ...session({ participants, completedAt: now }), state: "COMPLETED" as const };
    const results = (who: string) => buildResultsView(over, [], viewer(who), now);
    expect(JSON.stringify(results(BOB))).not.toMatch(/Alice Real|alice-member/);
    expect(results(BOB).identities).toBeNull();
    expect(results(HOST).identities).toContainEqual({ participantId: "pa", memberName: "Alice Real" });
  });

  it("leaves out players the host took out, and tells only the host", () => {
    const out = session({
      state: "LEADERBOARD",
      participants: [
        participant("pa", ALICE, { score: 900, answeredCount: 1, status: "LEFT", removedAt: now }),
        participant("pb", BOB, { score: 100, answeredCount: 1 }),
      ],
    });
    expect(buildSessionView(out, null, viewer(ALICE), now)).toBeNull();
    const asBob = buildSessionView(out, null, viewer(BOB), now)!;
    expect(asBob.standings?.map((row) => [row.name, row.rank])).toEqual([["Bob Real", 1]]);
    expect(JSON.stringify(asBob)).not.toContain("Alice Real");
    const asHost = buildSessionView(out, null, viewer(HOST), now)!;
    if (asHost.role === "HOST") expect(asHost.removed).toEqual([{ participantId: "pa", memberName: "Alice Real" }]);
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

describe("what each viewer sees of a slide", () => {
  const host: Viewer = { memberId: HOST, canModerate: false, canHost: true };
  const alice: Viewer = { memberId: ALICE, canModerate: false, canHost: false };
  const option = (id: string, position: number, correctPosition: number | null = null) => ({
    id,
    text: id.toUpperCase(),
    isCorrect: false,
    position,
    correctPosition,
  });
  const vote = (participantId: string, optionId: string) => ({ participantId, isCorrect: null, points: 0, responseMs: 1, selections: [{ optionId }] });

  it("never hints at a puzzle's order before the reveal", () => {
    const puzzle = question({ type: "PUZZLE", options: [option("c", 0, 2), option("a", 1, 0), option("b", 2, 1)] });
    for (const viewer of [host, alice]) {
      const text = JSON.stringify(buildSessionView(session({ slides: [{ type: "PUZZLE" }] }), puzzle, viewer, now));
      expect(text).not.toContain("correctPosition");
      expect(text).not.toContain("isCorrect");
    }
    const shown = buildSessionView(session({ state: "ANSWER_REVEAL" }), { ...puzzle, revealedAt: now }, alice, now)!;
    expect(shown.reveal!.correctOptionIds).toEqual(["a", "b", "c"]);
  });

  it("shows my puzzle in the order I put it", () => {
    const puzzle = question({
      type: "PUZZLE",
      options: [option("a", 0, 0), option("b", 1, 1)],
      answers: [{ participantId: "pa", isCorrect: false, points: 0, responseMs: 1, selections: [{ optionId: "a", position: 1 }, { optionId: "b", position: 0 }] }],
    });
    const view = buildSessionView(session(), puzzle, alice, now)!;
    expect(view.role === "PARTICIPANT" && view.me.submittedOptionIds).toEqual(["b", "a"]);
  });

  it("keeps an anonymous poll anonymous, and a named one between the host and the voters", () => {
    const poll = (anonymous: boolean) =>
      question({ type: "POLL", content: { anonymous }, revealedAt: now, options: [option("a", 0), option("b", 1)], answers: [vote("pa", "a"), vote("pb", "a")] });
    const at = session({
      state: "ANSWER_REVEAL",
      settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" },
      participants: [participant("pa", ALICE, { gameName: "Curious Panda" }), participant("pb", BOB, { gameName: "Cosmic Fox" })],
    });
    expect(buildSessionView(at, poll(true), host, now)!.reveal).toMatchObject({ voters: null, distribution: { a: 2, b: 0 } });
    expect(buildSessionView(at, poll(false), alice, now)!.reveal!.voters).toBeNull();
    // Even the host's screen shows game names in a random-name game.
    expect(buildSessionView(at, poll(false), host, now)!.reveal!.voters).toEqual({ a: ["Curious Panda", "Cosmic Fox"], b: [] });
    const mine = buildSessionView(at, poll(true), alice, now)!;
    expect(mine.role === "PARTICIPANT" && mine.me.lastResult).toEqual({ status: "VOTED", points: 0 });
  });

  it("shows live votes to the host only, and only when the poll allows it", () => {
    const poll = (liveResults: boolean) => question({ type: "POLL", content: { liveResults }, options: [option("a", 0)], answers: [vote("pa", "a")] });
    const seen = buildSessionView(session(), poll(true), host, now)!;
    expect(seen.role === "HOST" && seen.liveVotes).toEqual({ a: 1 });
    const hidden = buildSessionView(session(), poll(false), host, now)!;
    expect(hidden.role === "HOST" && hidden.liveVotes).toBeNull();
    expect(JSON.stringify(buildSessionView(session(), poll(true), alice, now))).not.toContain("liveVotes");
  });

  it("holds back podium places until the host reveals them", () => {
    const board = question({ type: "LEADERBOARD", options: [] });
    const at = (podiumStep: number) => session({ state: "LEADERBOARD", slideState: { podiumStep }, slides: [{ type: "LEADERBOARD" }] });
    for (const viewer of [host, alice]) {
      expect(buildSessionView(at(0), board, viewer, now)!.standings).toEqual([]);
      expect(buildSessionView(at(2), board, viewer, now)!.standings!.map((r) => r.rank)).toEqual([2]);
      expect(buildSessionView(at(4), board, viewer, now)!.standings!.map((r) => r.rank)).toEqual([1, 2]);
    }
    const early = buildSessionView(at(2), board, alice, now)!;
    expect(early.role === "PARTICIPANT" && early.me.rank).toBeNull();
  });

  it("numbers questions apart from slides", () => {
    const slides = [{ type: "TITLE" as const }, { type: "SINGLE_CHOICE" as const }, { type: "POLL" as const }, { type: "PUZZLE" as const }];
    const base = { slides, questionCount: 4 };
    const second = buildSessionView(session({ ...base, currentIndex: 3 }), question({ position: 3, type: "PUZZLE" }), alice, now)!;
    expect(second).toMatchObject({ questionCount: 2, slideCount: 4, question: { index: 3, total: 4, number: 2 } });
    const title = buildSessionView(session({ ...base, state: "PRESENTING" }), question({ type: "TITLE" }), alice, now)!;
    expect(title.question).toMatchObject({ index: 0, number: null });
  });

  it("lists polls apart from scored questions in the results", () => {
    const done = { ...session({ state: "COMPLETED", completedAt: now }), state: "COMPLETED" as const };
    const results = buildResultsView(
      done,
      [
        question({ revealedAt: now }),
        question({ id: "p", position: 1, type: "POLL", revealedAt: now, options: [option("a", 0), option("b", 1)], answers: [vote("pa", "b")] }),
        question({ id: "i", position: 2, type: "IMAGE", options: [] }),
      ],
      alice,
      now,
    );
    expect(results.questionCount).toBe(1);
    expect(results.questions).toHaveLength(1);
    expect(results.polls).toEqual([{ index: 1, prompt: "Which planet has the most moons?", answeredCount: 1, options: [{ text: "A", votes: 0 }, { text: "B", votes: 1 }] }]);
  });
});

describe("a map pin slide", () => {
  const host: Viewer = { memberId: HOST, canModerate: false, canHost: true };
  const alice: Viewer = { memberId: ALICE, canModerate: false, canHost: false };
  const target = { x: 0.123, y: 0.456 };
  const map = (patch: Partial<LoadedQuestion> = {}) =>
    question({
      type: "MAP_PIN",
      content: { speedBonus: false, target, radius: 0.08, aspect: 1.5 },
      options: [],
      answers: [
        { participantId: "pa", isCorrect: true, points: 1000, responseMs: 1, selections: [], pinX: 0.13, pinY: 0.46 },
        { participantId: "pb", isCorrect: false, points: 0, responseMs: 1, selections: [], pinX: 0.9, pinY: 0.9 },
      ],
      ...patch,
    });

  it("sends the right spot and other pins to nobody before the reveal", () => {
    for (const viewer of [host, alice]) {
      const text = JSON.stringify(buildSessionView(session(), map(), viewer, now));
      expect(text).not.toContain("0.123");
      expect(text).not.toContain("0.9");
    }
    const mine = buildSessionView(session(), map(), alice, now)!;
    expect(mine.role === "PARTICIPANT" && mine.me.submittedPin).toEqual({ x: 0.13, y: 0.46 });
  });

  it("shows the spot and everyone's unnamed pins at the reveal", () => {
    const view = buildSessionView(session({ state: "ANSWER_REVEAL" }), map({ revealedAt: now }), alice, now)!;
    expect(view.reveal!.pin).toEqual({
      target,
      radius: 0.08,
      aspect: 1.5,
      pins: [
        { x: 0.13, y: 0.46, inside: true, isYou: true },
        { x: 0.9, y: 0.9, inside: false, isYou: false },
      ],
    });
  });
});
