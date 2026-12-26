import { beforeEach, describe, expect, it, vi } from "vitest";

// Engine + security tests with an in-memory fake of the Prisma calls the game
// server uses. The fake honours family scoping in `where` clauses so that
// cross-family access is genuinely exercised.

const FAMILY = "00000000-0000-4000-8000-000000000001";
const OTHER_FAMILY = "00000000-0000-4000-8000-0000000000ff";
const HOST = "00000000-0000-4000-8000-0000000000a1";
const ALICE = "00000000-0000-4000-8000-0000000000a2";
const BOB = "00000000-0000-4000-8000-0000000000a3";
const SESSION = "00000000-0000-4000-8000-0000000000b1";
const SQ = "00000000-0000-4000-8000-0000000000c1";
const OPT_A = "00000000-0000-4000-8000-0000000000d1";
const OPT_B = "00000000-0000-4000-8000-0000000000d2";

const m = vi.hoisted(() => {
  const state = {
    now: new Date("2026-12-18T12:00:05.000Z"),
    session: null as Record<string, unknown> | null,
    question: null as Record<string, unknown> | null,
    feature: true,
  };
  const fn = () => vi.fn();
  // Loosely typed on purpose: a fake of the few Prisma calls the code uses.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: Record<string, any> = {
    familyFeature: { findUnique: fn() },
    familyMember: { findFirst: fn(), findMany: fn() },
    quiz: { findFirst: fn() },
    quizSession: { findFirst: fn(), updateMany: fn(), update: fn(), create: fn() },
    quizSessionQuestion: { findUnique: fn(), findMany: fn(), update: fn(), deleteMany: fn(), create: fn() },
    quizParticipant: { create: fn(), update: fn(), updateMany: fn() },
    quizAnswer: { create: fn(), updateMany: fn(), deleteMany: fn() },
    activityEvent: { create: fn() },
    auditLog: { create: fn() },
    notification: { create: fn() },
    userNotificationPreference: { findFirst: fn() },
    gameBlock: { upsert: fn(), findMany: fn() },
    playerAvatar: { findUnique: fn(), upsert: fn() },
  };
  const access = {
    status: "authorized",
    familyId: "00000000-0000-4000-8000-000000000001",
    memberId: "",
    user: { id: "user-1", email: "x@example.com" },
    internalRole: "MEMBER",
    membership: { internalRole: "MEMBER", grants: {} as Record<string, boolean>, membershipActive: true },
  };
  return { state, db, access, session: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;/login" });
  },
}));
vi.mock("@/lib/auth/session", () => ({ getAccessState: m.session }));
vi.mock("@/lib/prisma/client", () => ({ prisma: m.db }));

import {
  checkGameCode,
  hostGameAction,
  hostSlideAction,
  joinGameSession,
  removeGamePlayer,
  renameInGame,
  restoreGamePlayer,
  setLobbyLock,
  updateMyGameAvatar,
  rerollGameNamesAction,
  submitGameAnswer,
  syncGameSession,
  updateGameSettings,
} from "@/server/actions/game-session";
import { DEFAULT_GAME_SETTINGS } from "@/lib/games/settings";
import { DEFAULT_AVATAR, isValidAvatar, type AvatarConfig } from "@/lib/games/avatar";

const PA = "00000000-0000-4000-8000-0000000000c1";
const participantRow = (id: string, memberId: string, patch: Record<string, unknown> = {}) => ({
  id,
  memberId,
  displayNameSnapshot: id,
  avatarPathSnapshot: null,
  gameName: null,
  avatarToken: "star-teal",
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
  lastSeenAt: new Date("2026-12-18T12:00:04.000Z"),
  ...patch,
});

function seed(patch: Record<string, unknown> = {}) {
  m.state.session = {
    id: SESSION,
    familyId: FAMILY,
    code: "7KQ9MP",
    quizId: "quiz-1",
    quizTitle: "Quiz",
    state: "QUESTION_ACTIVE",
    stateVersion: 4,
    currentIndex: 0,
    questionCount: 2,
    settings: DEFAULT_GAME_SETTINGS,
    hostMemberId: HOST,
    host: { user: { displayName: "Host" } },
    hostLastSeenAt: new Date("2026-12-18T12:00:04.000Z"),
    questionStartedAt: new Date("2026-12-18T12:00:00.000Z"),
    questionEndsAt: new Date("2026-12-18T12:00:20.000Z"),
    phaseEndsAt: null,
    pausedAt: null,
    completedAt: null,
    lobbyLocked: false,
    lobbyLockedAt: null,
    participants: [participantRow("pa", ALICE), participantRow("pb", BOB)],
    ...patch,
  };
  m.state.question = {
    id: SQ,
    position: 0,
    type: "SINGLE_CHOICE",
    prompt: "Q?",
    explanation: null,
    imagePath: null,
    timeLimitSeconds: 20,
    points: 1000,
    revealedAt: null,
    options: [
      { id: OPT_A, text: "A", isCorrect: false, position: 0 },
      { id: OPT_B, text: "B", isCorrect: true, position: 1 },
    ],
    answers: [],
  };
}

function as(memberId: string, grants: Record<string, boolean> = {}) {
  m.access.memberId = memberId;
  m.access.membership.grants = grants;
}

beforeEach(() => {
  vi.clearAllMocks();
  seed();
  m.state.feature = true;
  as(ALICE);
  m.session.mockImplementation(async () => m.access);
  const db = m.db;
  db.familyFeature.findUnique.mockImplementation(async () => ({ enabled: m.state.feature }));
  db.$transaction = vi.fn(async (cb: (tx: unknown) => unknown) => cb(db));
  db.$queryRaw = vi.fn(async (strings: TemplateStringsArray) =>
    strings.join("?").includes("clock_timestamp") ? [{ now: m.state.now }] : [],
  );
  db.$executeRaw = vi.fn(async () => 1);
  db.quizSession.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
    const s = m.state.session!;
    if (where.familyId !== s.familyId) return null;
    if (where.id && where.id !== s.id) return null;
    if (where.code && where.code !== s.code) return null;
    return s;
  });
  db.quizSession.updateMany.mockImplementation(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    const s = m.state.session!;
    if (where.stateVersion !== s.stateVersion || (where.state && where.state !== s.state)) return { count: 0 };
    Object.assign(s, { ...data, stateVersion: (s.stateVersion as number) + 1 });
    return { count: 1 };
  });
  db.quizSessionQuestion.findUnique.mockImplementation(async () => m.state.question);
  db.quizSessionQuestion.findMany.mockResolvedValue([{ position: 0, timeLimitSeconds: 20 }, { position: 1, timeLimitSeconds: 20 }]);
  db.familyMember.findFirst.mockResolvedValue({ user: { displayName: "Alice", avatarUrl: null } });
  db.familyMember.findMany.mockResolvedValue([]);
  db.playerAvatar.findUnique.mockResolvedValue(null);
});

describe("access and family isolation", () => {
  it("rejects everything when the games feature is disabled", async () => {
    m.state.feature = false;
    const result = await joinGameSession({ code: "7KQ9MP" });
    expect(result).toEqual({ ok: false, error: "Famora Play is turned off for your family." });
  });

  it("rejects members without the games permission", async () => {
    as(ALICE, { "games.play": false });
    const result = await submitGameAnswer({ sessionId: SESSION, sessionQuestionId: SQ, optionIds: [OPT_B] });
    expect(result.ok).toBe(false);
    expect(m.db.quizAnswer.create).not.toHaveBeenCalled();
  });

  it("cannot join another family's game by its code", async () => {
    m.state.session!.familyId = OTHER_FAMILY;
    const result = await joinGameSession({ code: "7kq-9mp" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/No open game uses that code in your family/);
    expect(m.db.quizSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ code: "7KQ9MP", familyId: FAMILY }) }),
    );
    expect(m.db.quizParticipant.create).not.toHaveBeenCalled();
  });

  it("cannot read another family's session", async () => {
    m.state.session!.familyId = OTHER_FAMILY;
    const result = await syncGameSession({ sessionId: SESSION });
    expect(result).toEqual({ ok: false, error: "This game could not be found." });
  });

  it("limits repeated failed code guesses", async () => {
    as("00000000-0000-4000-8000-0000000000e9");
    for (let i = 0; i < 10; i++) await joinGameSession({ code: "ZZZZZZ" });
    const result = await joinGameSession({ code: "ZZZZZZ" });
    expect(result).toEqual({ ok: false, error: "Too many attempts. Wait a few minutes and try again." });
  });

  it("rejects malformed codes before any lookup", async () => {
    const result = await joinGameSession({ code: "0O1IL" });
    expect(result.ok).toBe(false);
    expect(m.db.quizSession.findFirst).not.toHaveBeenCalled();
  });
});

describe("joining", () => {
  it("joins a lobby with the authenticated identity and a unique random name", async () => {
    seed({
      state: "LOBBY",
      currentIndex: -1,
      settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" },
      participants: [participantRow("pb", BOB, { gameName: "Cosmic Fox" })],
    });
    const result = await joinGameSession({ code: "7KQ9MP", displayName: "I am the host" });
    expect(result).toEqual({ ok: true, data: { sessionId: SESSION, role: "PARTICIPANT", reconnected: false } });
    const data = m.db.quizParticipant.create.mock.calls[0][0].data;
    expect(data.memberId).toBe(ALICE);
    expect(data.displayNameSnapshot).toBe("Alice");
    expect(data.gameName).toMatch(/^\w+ \w+$/);
    expect(data.gameName).not.toBe("Cosmic Fox");
    expect(m.db.$executeRaw).toHaveBeenCalled();
  });

  it("restores an existing participant instead of creating a duplicate", async () => {
    seed({ participants: [participantRow("pa", ALICE, { lastSeenAt: new Date("2026-12-18T11:00:00.000Z") })] });
    const result = await joinGameSession({ code: "7KQ9MP" });
    expect(result).toEqual({ ok: true, data: { sessionId: SESSION, role: "PARTICIPANT", reconnected: true } });
    expect(m.db.quizParticipant.create).not.toHaveBeenCalled();
  });

  it("enforces the maximum player count and closes late joining", async () => {
    seed({ state: "LOBBY", currentIndex: -1, settings: { ...DEFAULT_GAME_SETTINGS, maxPlayers: 2 } });
    as("00000000-0000-4000-8000-0000000000a4");
    expect(await joinGameSession({ code: "7KQ9MP" })).toEqual({ ok: false, error: "This game is full.", reason: "FULL" });
    seed({ state: "QUESTION_ACTIVE" });
    expect(await joinGameSession({ code: "7KQ9MP" })).toEqual({
      ok: false,
      error: "This game has already started.",
      reason: "STARTED",
    });
  });

  it("sends the host to the host screen", async () => {
    as(HOST);
    const result = await joinGameSession({ code: "7KQ9MP" });
    expect(result).toEqual({ ok: true, data: { sessionId: SESSION, role: "HOST", reconnected: true } });
  });
});

describe("choosing a name", () => {
  const lobby = (patch: Record<string, unknown> = {}) =>
    seed({ state: "LOBBY", currentIndex: -1, participants: [participantRow("pb", BOB, { gameName: "Captain" })], ...patch });
  const FAMILY_NAMES = [[ALICE, "Alice"], [BOB, "Bob"], [HOST, "Grandma"]].map(([id, displayName]) => ({ id, user: { displayName } }));
  beforeEach(() => m.db.familyMember.findMany.mockResolvedValue(FAMILY_NAMES));

  it("joins under a cleaned-up name of their own", async () => {
    lobby();
    expect(await joinGameSession({ code: "7KQ9MP", name: "  Night \u200b  Owl " })).toMatchObject({ ok: true });
    expect(m.db.quizParticipant.create.mock.calls[0][0].data).toMatchObject({ gameName: "Night Owl", displayNameSnapshot: "Alice" });
  });

  it.each([
    ["captain", /already uses/],
    ["GRANDMA", /already uses/],
    ["x", /2 to 20/],
    ["a".repeat(21), /2 to 20/],
    ["!!!", /letter or number/],
  ])("refuses %s", async (name, message) => {
    lobby();
    const result = await joinGameSession({ code: "7KQ9MP", name });
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toMatch(message);
    expect(m.db.quizParticipant.create).not.toHaveBeenCalled();
  });

  it("does not disguise someone who types their own name", async () => {
    lobby();
    await joinGameSession({ code: "7KQ9MP", name: "alice" });
    expect(m.db.quizParticipant.create.mock.calls[0][0].data.gameName).toBeNull();
  });

  it("ignores the wish when the host turned on random names", async () => {
    lobby({ settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" } });
    await joinGameSession({ code: "7KQ9MP", name: "Night Owl" });
    expect(m.db.quizParticipant.create.mock.calls[0][0].data.gameName).not.toBe("Night Owl");
  });

  it("changes in the lobby only, and not with random names", async () => {
    const players = [participantRow("pa", ALICE)];
    lobby({ participants: players });
    expect(await renameInGame({ sessionId: SESSION, name: "Night Owl" })).toMatchObject({ ok: true });
    expect(m.db.quizParticipant.update).toHaveBeenCalledWith({ where: { id: "pa" }, data: { gameName: "Night Owl" } });
    m.db.quizParticipant.update.mockClear();
    lobby({ participants: players, settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" } });
    expect(await renameInGame({ sessionId: SESSION, name: "Night Owl" })).toMatchObject({ ok: false });
    seed();
    expect(await renameInGame({ sessionId: SESSION, name: "Night Owl" })).toMatchObject({ ok: false });
    expect(m.db.quizParticipant.update).not.toHaveBeenCalled();
  });
});

describe("taking players out", () => {
  it("is for the host alone", async () => {
    as(BOB);
    expect(await removeGamePlayer({ sessionId: SESSION, participantId: PA })).toMatchObject({ ok: false });
    as(BOB, { "games.moderate": true, "games.host": true });
    expect(await removeGamePlayer({ sessionId: SESSION, participantId: PA })).toMatchObject({ ok: false });
    expect(m.db.quizParticipant.update).not.toHaveBeenCalled();
  });

  it("works during play, and blocks only when asked", async () => {
    seed({ participants: [participantRow(PA, ALICE), participantRow("pb", BOB)] });
    as(HOST);
    expect(await removeGamePlayer({ sessionId: SESSION, participantId: PA })).toMatchObject({ ok: true });
    expect(m.db.quizParticipant.update).toHaveBeenCalledWith({
      where: { id: PA },
      data: expect.objectContaining({ status: "LEFT", removedAt: m.state.now }),
    });
    expect(m.db.gameBlock.upsert).not.toHaveBeenCalled();
    await removeGamePlayer({ sessionId: SESSION, participantId: PA, block: true });
    expect(m.db.gameBlock.upsert.mock.calls[0][0].create).toEqual({ hostMemberId: HOST, memberId: ALICE });
  });

  it("keeps them out until the host lets them back in", async () => {
    seed({ participants: [participantRow(PA, ALICE, { status: "LEFT", removedAt: new Date() })] });
    expect(await joinGameSession({ code: "7KQ9MP" })).toMatchObject({ ok: false, reason: "REMOVED" });
    expect(await checkGameCode({ code: "7KQ9MP" })).toEqual({ ok: true, data: { status: "removed", game: null } });
    expect(await syncGameSession({ sessionId: SESSION })).toMatchObject({ ok: false, reason: "REMOVED" });
    as(HOST);
    expect(await restoreGamePlayer({ sessionId: SESSION, participantId: PA })).toMatchObject({ ok: true });
    expect(m.db.quizParticipant.updateMany).toHaveBeenCalledWith({ where: { id: PA, sessionId: SESSION }, data: { removedAt: null } });
  });

  it("keeps a blocked player out of the host's games", async () => {
    seed({ state: "LOBBY", currentIndex: -1, participants: [], host: { user: { displayName: "Host" }, blockedPlayers: [{ memberId: ALICE }] } });
    expect(await joinGameSession({ code: "7KQ9MP" })).toMatchObject({ ok: false, reason: "BLOCKED" });
    expect(await checkGameCode({ code: "7KQ9MP" })).toEqual({ ok: true, data: { status: "blocked", game: null } });
    expect(m.db.quizParticipant.create).not.toHaveBeenCalled();
  });
});

describe("host controls", () => {
  it("only the host can drive the game", async () => {
    const result = await hostGameAction({ sessionId: SESSION, action: "REVEAL" });
    expect(result).toEqual({ ok: false, error: "Only the host can control this game." });
    expect(m.db.quizSession.updateMany).not.toHaveBeenCalled();
  });

  it("a moderator may end or cancel but not run the game", async () => {
    as(ALICE, { "games.moderate": true });
    seed({ participants: [participantRow("pb", BOB)] });
    expect((await hostGameAction({ sessionId: SESSION, action: "NEXT" })).ok).toBe(false);
    const ended = await hostGameAction({ sessionId: SESSION, action: "END" });
    expect(ended.ok).toBe(true);
    expect(m.state.session!.state).toBe("COMPLETED");
    expect(m.db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "games.session.end" }) }),
    );
  });

  it("rejects stale clicks using the state version", async () => {
    as(HOST);
    const result = await hostGameAction({ sessionId: SESSION, action: "REVEAL", expectedVersion: 3 });
    expect(result.ok).toBe(false);
    expect(m.db.quizSession.updateMany).not.toHaveBeenCalled();
  });

  it("reveal scores the question on the server and publishes a payload-light event", async () => {
    as(HOST);
    m.state.question!.answers = [
      { participantId: "pa", isCorrect: true, points: 1300, responseMs: 5000, selections: [{ optionId: OPT_B }] },
    ];
    const result = await hostGameAction({ sessionId: SESSION, action: "REVEAL" });
    expect(result.ok).toBe(true);
    expect(m.state.session!.state).toBe("ANSWER_REVEAL");
    type Update = { where: { id: string }; data: Record<string, unknown> };
    const updates = (m.db.quizParticipant.update.mock.calls as [Update][]).map((c) => c[0]);
    expect(updates.find((u) => u.where.id === "pa")!.data).toMatchObject({ score: 1300, correctCount: 1, streak: 1, rank: 1 });
    expect(updates.find((u) => u.where.id === "pb")!.data).toMatchObject({ score: 0, streak: 0, rank: 2 });
    const [, ...values] = m.db.$executeRaw.mock.calls.at(-1)!;
    expect(values).toEqual([SESSION, "QUESTION_REVEALED", 5]);
  });

  it("locks gameplay settings once started but allows safe ones between questions", async () => {
    as(HOST);
    seed({ state: "ANSWER_REVEAL" });
    expect((await updateGameSettings({ sessionId: SESSION, settings: { scoringMode: "CLASSIC" } })).ok).toBe(false);
    expect((await updateGameSettings({ sessionId: SESSION, settings: { leaderboardFrequency: "END" } })).ok).toBe(true);
    seed({ state: "QUESTION_ACTIVE" });
    expect((await updateGameSettings({ sessionId: SESSION, settings: { leaderboardFrequency: "END" } })).ok).toBe(false);
    expect((await updateGameSettings({ sessionId: SESSION, settings: { sound: false } })).ok).toBe(true);
  });

  it("participants cannot change settings or re-roll names", async () => {
    seed({ state: "LOBBY", currentIndex: -1 });
    expect((await updateGameSettings({ sessionId: SESSION, settings: { sound: false } })).ok).toBe(false);
    expect((await rerollGameNamesAction({ sessionId: SESSION })).ok).toBe(false);
  });

  it("re-roll works only in the lobby with randomized names", async () => {
    as(HOST);
    seed({ state: "LOBBY", currentIndex: -1, settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" } });
    expect((await rerollGameNamesAction({ sessionId: SESSION })).ok).toBe(true);
    expect(m.db.quizParticipant.updateMany).toHaveBeenCalledWith({ where: { sessionId: SESSION }, data: { gameName: null } });
    seed({ state: "QUESTION_ACTIVE", settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" } });
    expect(await rerollGameNamesAction({ sessionId: SESSION })).toEqual({
      ok: false,
      error: "Names are locked once the game starts.",
    });
  });
});

describe("answers", () => {
  const submit = (patch: Record<string, unknown> = {}) =>
    submitGameAnswer({ sessionId: SESSION, sessionQuestionId: SQ, optionIds: [OPT_B], ...patch });

  it("scores on the server and ignores forged scores, timestamps and correctness", async () => {
    const result = await submit({ points: 999_999, isCorrect: false, responseMs: 0, submittedAt: "2000-01-01" });
    expect(result.ok).toBe(true);
    const data = m.db.quizAnswer.create.mock.calls[0][0].data;
    // 5 s into a 20 s question → 1000 + 500 × 0.75
    expect(data).toMatchObject({ isCorrect: true, points: 1375, responseMs: 5000, submittedAt: m.state.now });
  });

  it("rejects non-participants", async () => {
    as("00000000-0000-4000-8000-0000000000a9");
    expect(await submit()).toEqual({ ok: false, error: "Join this game with its code first." });
  });

  it("rejects late answers after the deadline plus grace", async () => {
    m.state.now = new Date("2026-12-18T12:00:21.500Z");
    expect(await submit()).toEqual({ ok: false, error: "Time's up. Your answer arrived too late." });
    m.state.now = new Date("2026-12-18T12:00:05.000Z");
  });

  it("rejects duplicate answers, including a concurrent duplicate caught by the database", async () => {
    m.state.question!.answers = [{ participantId: "pa", isCorrect: true, points: 1, responseMs: 1, selections: [] }];
    expect(await submit()).toEqual({ ok: false, error: "You already answered this question." });
    m.state.question!.answers = [];
    m.db.quizAnswer.create.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    expect(await submit()).toEqual({ ok: false, error: "You already answered this question." });
  });

  it("rejects options from another question and multiple picks on single choice", async () => {
    expect((await submit({ optionIds: ["00000000-0000-4000-8000-0000000000d9"] })).ok).toBe(false);
    expect(await submit({ optionIds: [OPT_A, OPT_B] })).toEqual({ ok: false, error: "Choose one answer." });
  });

  it("rejects answers for a question that is not the current one", async () => {
    expect((await submit({ sessionQuestionId: "00000000-0000-4000-8000-0000000000c9" })).ok).toBe(false);
    seed({ state: "ANSWER_REVEAL" });
    expect(await submit()).toEqual({ ok: false, error: "This question is closed." });
  });

  it("reveals automatically once every connected player has answered", async () => {
    m.state.question!.answers = [{ participantId: "pb", isCorrect: false, points: 0, responseMs: 1000, selections: [{ optionId: OPT_A }] }];
    expect((await submit()).ok).toBe(true);
    expect(m.state.session!.state).toBe("ANSWER_REVEAL");
  });
});

describe("sync", () => {
  it("reconciles an expired deadline idempotently without a background worker", async () => {
    m.state.now = new Date("2026-12-18T12:00:30.000Z");
    const first = await syncGameSession({ sessionId: SESSION });
    expect(first.ok).toBe(true);
    expect(m.state.session!.state).toBe("ANSWER_REVEAL");
    const version = m.state.session!.stateVersion;
    await syncGameSession({ sessionId: SESSION });
    expect(m.state.session!.stateVersion).toBe(version);
    m.state.now = new Date("2026-12-18T12:00:05.000Z");
  });

  it("does not reveal early while the question is running", async () => {
    await syncGameSession({ sessionId: SESSION });
    expect(m.state.session!.state).toBe("QUESTION_ACTIVE");
  });
});

// ---------------------------------------------------------------------------
// Prompt 7: custom avatars and the lobby lock
// ---------------------------------------------------------------------------

const CAROL = "00000000-0000-4000-8000-0000000000a5";
const PIRATE: AvatarConfig = { ...DEFAULT_AVATAR, hair: "long", hairColor: "ginger", top: "jacket", accessory: "glasses" };
const SAVED: AvatarConfig = { ...DEFAULT_AVATAR, body: "buddy", skin: "mint", hair: "none" };
const lobby = (patch: Record<string, unknown> = {}) =>
  seed({ state: "LOBBY", currentIndex: -1, questionStartedAt: null, questionEndsAt: null, ...patch });
const created = () => m.db.quizParticipant.create.mock.calls[0]?.[0].data;

describe("joining with a custom avatar", () => {
  it("stores the chosen character as the session snapshot", async () => {
    lobby();
    as(CAROL);
    const result = await joinGameSession({ code: "7KQ9MP", avatar: PIRATE });
    expect(result.ok).toBe(true);
    expect(created().avatarConfig).toEqual(PIRATE);
    expect(m.db.playerAvatar.upsert).not.toHaveBeenCalled();
  });

  it("saves it for next time only when asked", async () => {
    lobby();
    as(CAROL);
    await joinGameSession({ code: "7KQ9MP", avatar: PIRATE, saveAvatar: true });
    expect(m.db.playerAvatar.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { memberId: CAROL }, create: { memberId: CAROL, config: PIRATE } }),
    );
  });

  it("uses my saved avatar in family-name games when I don't pick one", async () => {
    lobby();
    as(CAROL);
    m.db.playerAvatar.findUnique.mockResolvedValue({ config: SAVED });
    await joinGameSession({ code: "7KQ9MP" });
    expect(created().avatarConfig).toEqual(SAVED);
  });

  it("never uses the saved avatar in random-name games", async () => {
    lobby({ settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" } });
    as(CAROL);
    m.db.playerAvatar.findUnique.mockResolvedValue({ config: SAVED });
    await joinGameSession({ code: "7KQ9MP" });
    expect(m.db.playerAvatar.findUnique).not.toHaveBeenCalled();
    expect(isValidAvatar(created().avatarConfig)).toBe(true);
  });

  it("gives no custom character when the host turned avatars off", async () => {
    lobby({ settings: { ...DEFAULT_GAME_SETTINGS, avatarsEnabled: false } });
    as(CAROL);
    await joinGameSession({ code: "7KQ9MP", avatar: PIRATE });
    expect(created().avatarConfig).toBeUndefined();
  });

  it("rejects unknown cosmetics and clashing combinations before touching the game", async () => {
    lobby();
    as(CAROL);
    for (const avatar of [
      { ...DEFAULT_AVATAR, hair: "mohawk" },
      { ...DEFAULT_AVATAR, hair: "afro", headwear: "cap" },
      { ...DEFAULT_AVATAR, imageUrl: "https://evil.example/x.png" },
    ]) {
      const result = await joinGameSession({ code: "7KQ9MP", avatar });
      expect(result.ok).toBe(false);
    }
    expect(m.db.quizParticipant.create).not.toHaveBeenCalled();
  });
});

describe("changing my character in the lobby", () => {
  it("updates only my own participant row", async () => {
    lobby();
    const result = await updateMyGameAvatar({ sessionId: SESSION, avatar: PIRATE });
    expect(result.ok).toBe(true);
    expect(m.db.quizParticipant.update).toHaveBeenCalledTimes(1);
    expect(m.db.quizParticipant.update).toHaveBeenCalledWith({ where: { id: "pa" }, data: { avatarConfig: PIRATE } });
  });

  it("is frozen once the game has started", async () => {
    const result = await updateMyGameAvatar({ sessionId: SESSION, avatar: PIRATE });
    expect(result).toEqual({ ok: false, error: "Characters are locked once the game starts." });
    expect(m.db.quizParticipant.update).not.toHaveBeenCalled();
  });

  it("needs me to be in the game", async () => {
    lobby();
    as(CAROL);
    expect((await updateMyGameAvatar({ sessionId: SESSION, avatar: PIRATE })).ok).toBe(false);
    expect(m.db.quizParticipant.update).not.toHaveBeenCalled();
  });
});

describe("lobby lock", () => {
  it("only the host or a games moderator may lock", async () => {
    lobby();
    const refused = await setLobbyLock({ sessionId: SESSION, locked: true });
    expect(refused).toEqual({ ok: false, error: "Only the host can lock or unlock the lobby." });
    expect(m.state.session!.lobbyLocked).toBe(false);

    as(HOST, { "games.host": true });
    expect((await setLobbyLock({ sessionId: SESSION, locked: true })).ok).toBe(true);
    expect(m.state.session!.lobbyLocked).toBe(true);
    expect(m.state.session!.stateVersion).toBe(5);
    expect(m.db.$executeRaw).toHaveBeenCalled();

    as(ALICE, { "games.moderate": true });
    expect((await setLobbyLock({ sessionId: SESSION, locked: false })).ok).toBe(true);
    expect(m.state.session!.lobbyLocked).toBe(false);
    expect(m.db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "games.session.unlock" }) }),
    );
  });

  it("is a no-op when repeated, so a retry after a dropped connection is safe", async () => {
    lobby({ lobbyLocked: true });
    as(HOST, { "games.host": true });
    expect((await setLobbyLock({ sessionId: SESSION, locked: true })).ok).toBe(true);
    expect(m.db.quizSession.updateMany).not.toHaveBeenCalled();
  });

  it("can't be changed once the game has ended", async () => {
    seed({ state: "COMPLETED", lobbyLocked: true });
    as(HOST, { "games.host": true });
    expect(await setLobbyLock({ sessionId: SESSION, locked: false })).toEqual({
      ok: false,
      error: "This game has already finished.",
    });
  });

  it("keeps new players out but lets players who were already in come back", async () => {
    lobby({
      lobbyLocked: true,
      participants: [
        participantRow("pa", ALICE, { lastSeenAt: new Date("2026-12-18T11:00:00.000Z") }),
        participantRow("pb", BOB, { status: "LEFT" }),
      ],
    });
    as(CAROL);
    expect(await joinGameSession({ code: "7KQ9MP", avatar: PIRATE })).toEqual({
      ok: false,
      error: "Sorry, this game is no longer accepting players.",
      reason: "LOCKED",
    });
    expect(m.db.quizParticipant.create).not.toHaveBeenCalled();

    as(ALICE);
    expect(await joinGameSession({ code: "7KQ9MP" })).toEqual({
      ok: true,
      data: { sessionId: SESSION, role: "PARTICIPANT", reconnected: true },
    });
    as(BOB);
    expect((await joinGameSession({ code: "7KQ9MP" })).ok).toBe(true);
    expect(m.db.quizParticipant.create).not.toHaveBeenCalled();
  });

  it("still enforces the player limit after unlocking", async () => {
    lobby({ settings: { ...DEFAULT_GAME_SETTINGS, maxPlayers: 2 } });
    as(CAROL);
    expect(await joinGameSession({ code: "7KQ9MP" })).toEqual({ ok: false, error: "This game is full.", reason: "FULL" });
  });

  it("locks automatically as the game starts, unless the host turned that off", async () => {
    const quiz = {
      id: "quiz-1",
      questions: [
        {
          id: "q1",
          type: "SINGLE_CHOICE",
          prompt: "Q?",
          explanation: null,
          imagePath: null,
          timeLimitSeconds: 20,
          points: 1000,
          position: 0,
          options: [
            { id: OPT_A, text: "A", isCorrect: false, position: 0 },
            { id: OPT_B, text: "B", isCorrect: true, position: 1 },
          ],
        },
      ],
    };
    m.db.quiz.findFirst.mockResolvedValue(quiz);
    as(HOST, { "games.host": true });

    lobby();
    expect((await hostGameAction({ sessionId: SESSION, action: "START" })).ok).toBe(true);
    expect(m.state.session!).toMatchObject({ state: "QUESTION_ACTIVE", lobbyLocked: true });

    lobby({ settings: { ...DEFAULT_GAME_SETTINGS, autoLockOnStart: false } });
    expect((await hostGameAction({ sessionId: SESSION, action: "START" })).ok).toBe(true);
    expect(m.state.session!).toMatchObject({ state: "QUESTION_ACTIVE", lobbyLocked: false });
  });
});

describe("checking a code before joining", () => {
  it("describes an open game, and nothing about a locked one", async () => {
    lobby();
    as(CAROL);
    const open = await checkGameCode({ code: "7kq 9mp" });
    expect(open).toMatchObject({ ok: true, data: { status: "open", game: { sessionId: SESSION, playerCount: 2 } } });

    lobby({ lobbyLocked: true });
    expect(await checkGameCode({ code: "7KQ9MP" })).toEqual({ ok: true, data: { status: "locked", game: null } });
    expect(m.db.quizParticipant.create).not.toHaveBeenCalled();
  });

  it("tells a player who is already in to go straight back", async () => {
    lobby({ lobbyLocked: true });
    expect(await checkGameCode({ code: "7KQ9MP" })).toMatchObject({ ok: true, data: { status: "joined" } });
  });

  it("does not offer saved avatars in random-name games", async () => {
    lobby({ settings: { ...DEFAULT_GAME_SETTINGS, nameMode: "RANDOM" } });
    as(CAROL);
    expect(await checkGameCode({ code: "7KQ9MP" })).toMatchObject({
      ok: true,
      data: { game: { nameMode: "RANDOM", savedAvatarAllowed: false } },
    });
  });

  it("reports started, finished and unknown games", async () => {
    as(CAROL);
    expect(await checkGameCode({ code: "7KQ9MP" })).toEqual({ ok: true, data: { status: "started", game: null } });
    seed({ state: "CANCELLED" });
    expect(await checkGameCode({ code: "7KQ9MP" })).toEqual({ ok: true, data: { status: "finished", game: null } });
    expect(await checkGameCode({ code: "ZZZZZZ" })).toEqual({ ok: true, data: { status: "not_found", game: null } });
  });
});

describe("slides", () => {
  /** Puts a slide of this type on screen. */
  const show = (type: string, patch: Record<string, unknown> = {}, session: Record<string, unknown> = {}) => {
    seed({ questions: [{ type, content: patch.content ?? null, timeLimitSeconds: 20 }], questionCount: 1, ...session });
    Object.assign(m.state.question!, { type, ...patch });
    m.db.quizSessionQuestion.findMany.mockResolvedValue([{ position: 0, type, content: patch.content ?? null, timeLimitSeconds: 20 }]);
    m.db.quizSession.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      const s = m.state.session!;
      Object.assign(s, { ...data, stateVersion: (s.stateVersion as number) + 1 });
      return s;
    });
  };
  const plain = [
    { id: OPT_A, text: "A", isCorrect: false, position: 0 },
    { id: OPT_B, text: "B", isCorrect: false, position: 1 },
  ];
  const answer = (optionIds: string[]) => submitGameAnswer({ sessionId: SESSION, sessionQuestionId: SQ, optionIds });
  const mine = [{ participantId: "pa", isCorrect: null, points: 0, responseMs: 1, selections: [{ optionId: OPT_A }] }];

  it("stores a vote without a right answer or points, and doesn't reveal by itself", async () => {
    show("POLL", { options: plain, answers: [{ ...mine[0], participantId: "pb" }] });
    expect((await answer([OPT_B])).ok).toBe(true);
    const { data } = m.db.quizAnswer.create.mock.calls[0][0];
    expect(data).toMatchObject({ isCorrect: null, points: 0 });
    // Everyone voted, but only the host shows a poll's results.
    expect(m.state.session!.state).toBe("QUESTION_ACTIVE");
  });

  it("replaces a changed vote, unless the poll locks votes", async () => {
    show("POLL", { options: plain, answers: mine });
    expect((await answer([OPT_B])).ok).toBe(true);
    expect(m.db.quizAnswer.deleteMany).toHaveBeenCalledWith({ where: { sessionQuestionId: SQ, participantId: "pa" } });
    m.db.quizAnswer.create.mockClear();
    show("POLL", { options: plain, answers: mine, content: { allowChange: false } });
    expect(await answer([OPT_B])).toEqual({ ok: false, error: "You already answered this question." });
    expect(m.db.quizAnswer.create).not.toHaveBeenCalled();
  });

  it("allows several choices only when the poll does", async () => {
    show("POLL", { options: plain });
    expect(await answer([OPT_A, OPT_B])).toEqual({ ok: false, error: "Choose one answer." });
    show("POLL", { options: plain, content: { multiple: true } });
    expect((await answer([OPT_A, OPT_B])).ok).toBe(true);
  });

  it("closes a poll for good when the host says so, and leaves scores alone at the reveal", async () => {
    show("POLL", { options: plain, answers: mine });
    as(HOST, { "games.host": true });
    expect((await hostGameAction({ sessionId: SESSION, action: "CLOSE" })).ok).toBe(true);
    as(BOB);
    expect(await answer([OPT_A])).toEqual({ ok: false, error: "Time's up. Your answer arrived too late." });
    as(HOST, { "games.host": true });
    expect((await hostGameAction({ sessionId: SESSION, action: "REVEAL" })).ok).toBe(true);
    expect(m.db.quizSessionQuestion.update).toHaveBeenCalled();
    expect(m.db.quizParticipant.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ score: expect.anything() }) }));
  });

  const pieces = [
    { ...plain[0], correctPosition: 1 },
    { ...plain[1], correctPosition: 0 },
  ];
  it("scores a puzzle on the server and keeps the order given", async () => {
    show("PUZZLE", { options: pieces, content: { speedBonus: false } });
    expect((await answer([OPT_B, OPT_A])).ok).toBe(true);
    expect(m.db.quizAnswer.create.mock.calls[0][0].data).toMatchObject({
      isCorrect: true,
      points: 1000,
      selections: { create: [{ optionId: OPT_B, position: 0 }, { optionId: OPT_A, position: 1 }] },
    });
    show("PUZZLE", { options: pieces });
    expect((await answer([OPT_A, OPT_B])).ok).toBe(true);
    expect(m.db.quizAnswer.create.mock.calls[1][0].data).toMatchObject({ isCorrect: false, points: 0 });
  });

  it("wants every puzzle piece, once", async () => {
    show("PUZZLE", { options: pieces });
    expect(await answer([OPT_A])).toEqual({ ok: false, error: "Put every item in order first." });
    expect((await answer([OPT_A, OPT_A])).ok).toBe(false);
    expect(m.db.quizAnswer.create).not.toHaveBeenCalled();
  });

  const presenting = { state: "PRESENTING", questionEndsAt: null };
  it("lets only the host drive a video, and only the slide on screen", async () => {
    show("VIDEO", { options: [] }, presenting);
    expect(await hostSlideAction({ sessionId: SESSION, slideId: SQ, action: "VIDEO_PLAY" })).toEqual({
      ok: false,
      error: "Only the host can control this game.",
    });
    as(HOST, { "games.host": true });
    const played = await hostSlideAction({ sessionId: SESSION, slideId: SQ, action: "VIDEO_PLAY" });
    expect(played).toMatchObject({ ok: true, data: { state: "PRESENTING", slideState: { video: { status: "playing" } } } });
    expect((await hostSlideAction({ sessionId: SESSION, slideId: OPT_A, action: "VIDEO_PAUSE" })).ok).toBe(false);
  });

  it("pauses the video together with the game", async () => {
    show("VIDEO", { options: [] }, { ...presenting, slideState: { video: { status: "playing", positionMs: 0, at: "2026-12-18T12:00:00.000Z" } } });
    as(HOST, { "games.host": true });
    const paused = await hostGameAction({ sessionId: SESSION, action: "PAUSE" });
    expect(paused).toMatchObject({ ok: true, data: { slideState: { video: { status: "paused", positionMs: 5000 } } } });
    expect(await hostSlideAction({ sessionId: SESSION, slideId: SQ, action: "VIDEO_PLAY" })).toEqual({ ok: false, error: "Resume the game first." });
  });

  it("refuses answers to a slide that asks nothing", async () => {
    show("IMAGE", { options: [] }, presenting);
    expect((await answer([OPT_A])).ok).toBe(false);
    expect(m.db.quizAnswer.create).not.toHaveBeenCalled();
  });
});

describe("map pin answers", () => {
  const content = { speedBonus: false, target: { x: 0.5, y: 0.5 }, radius: 0.08, aspect: 2 };
  const show = () => {
    seed({ questions: [{ type: "MAP_PIN", content, timeLimitSeconds: 20 }], questionCount: 1 });
    Object.assign(m.state.question!, { type: "MAP_PIN", content, options: [], answers: [] });
  };
  const drop = (pin: unknown) => submitGameAnswer({ sessionId: SESSION, sessionQuestionId: SQ, pin });
  const stored = () => m.db.quizAnswer.create.mock.calls.at(-1)![0].data;

  it("scores by distance on the server", async () => {
    show();
    expect((await drop({ x: 0.5, y: 0.5 })).ok).toBe(true);
    expect(stored()).toMatchObject({ isCorrect: true, points: 1000, pinX: 0.5, pinY: 0.5 });
    show();
    // At the edge of the circle: half the points.
    expect((await drop({ x: 0.58, y: 0.5 })).ok).toBe(true);
    expect(stored()).toMatchObject({ isCorrect: true, points: 500 });
    show();
    expect((await drop({ x: 0.7, y: 0.5 })).ok).toBe(true);
    expect(stored()).toMatchObject({ isCorrect: false, points: 0 });
  });

  it("wants a pin, not an option", async () => {
    show();
    m.db.quizAnswer.create.mockClear();
    expect(await submitGameAnswer({ sessionId: SESSION, sessionQuestionId: SQ, optionIds: [OPT_A] })).toEqual({
      ok: false,
      error: "Tap the picture to place your pin.",
    });
    expect((await drop({ x: 3, y: 0 })).ok).toBe(false);
    expect(m.db.quizAnswer.create).not.toHaveBeenCalled();
  });
});
