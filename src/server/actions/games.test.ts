import { beforeEach, describe, expect, it, vi } from "vitest";

const FAMILY = "00000000-0000-4000-8000-000000000001";
const ME = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000a2";
const QUIZ = "00000000-0000-4000-8000-0000000000b1";

const m = vi.hoisted(() => {
  const fn = () => vi.fn();
  // Loosely typed on purpose: a fake of the few Prisma calls the code uses.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: Record<string, any> = {
    familyFeature: { findUnique: fn() },
    quiz: { findFirst: fn(), findMany: fn(), create: fn(), update: fn(), findUniqueOrThrow: fn() },
    quizQuestion: { findMany: fn(), deleteMany: fn(), update: fn(), create: fn() },
    quizQuestionOption: { deleteMany: fn(), createMany: fn() },
    quizCategory: { findFirst: fn(), create: fn(), delete: fn(), findMany: fn() },
    activityEvent: { create: fn() },
    auditLog: { create: fn() },
    quizShare: { findMany: fn(), upsert: fn() },
    quizShareMember: { deleteMany: fn(), createMany: fn() },
    familyMember: { findMany: fn() },
  };
  const access = {
    status: "authorized",
    familyId: "00000000-0000-4000-8000-000000000001",
    memberId: "00000000-0000-4000-8000-0000000000a1",
    user: { id: "u1", email: "me@example.com" },
    internalRole: "MEMBER",
    membership: { internalRole: "MEMBER", grants: {} as Record<string, boolean>, membershipActive: true },
  };
  return { db, access, session: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAccessState: m.session }));
vi.mock("@/lib/prisma/client", () => ({ prisma: m.db }));

import { deleteQuiz, duplicateQuiz, saveQuiz, saveQuizSharing } from "@/server/actions/games";
import { DEFAULT_QUIZ_RULES } from "@/lib/games/quiz-permissions";
import { getQuiz, listQuizLibrary } from "@/server/queries/games";

const draft = {
  title: "Family Night",
  category: "FAMILY_KNOWLEDGE",
  language: "fr",
  questions: [
    {
      type: "SINGLE_CHOICE",
      prompt: "Who bakes the best bread?",
      timeLimitSeconds: 20,
      points: 1000,
      options: [
        { text: "Grandma", isCorrect: true },
        { text: "Uncle Joe", isCorrect: false },
      ],
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  m.access.membership.grants = {};
  m.session.mockResolvedValue(m.access);
  m.db.familyFeature.findUnique.mockResolvedValue({ enabled: true });
  m.db.$transaction = vi.fn(async (cb: (tx: unknown) => unknown) => cb(m.db));
  m.db.quiz.create.mockResolvedValue({ id: QUIZ });
  m.db.quiz.update.mockResolvedValue({ id: QUIZ });
  m.db.quizQuestion.findMany.mockResolvedValue([]);
  m.db.quizQuestion.create.mockResolvedValue({ id: "q-new" });
  m.db.quizShare.findMany.mockResolvedValue([]);
  m.db.quizShare.upsert.mockResolvedValue({ id: "share" });
  m.db.familyMember.findMany.mockResolvedValue([]);
});

/** Stored sharing rows for one quiz, as quizShare.findMany returns them. */
function shares(rows: { action: string; scope: string; memberIds?: string[] }[]) {
  return rows.map((r) => ({
    quizId: QUIZ,
    action: r.action,
    scope: r.scope,
    members: (r.memberIds ?? []).map((memberId) => ({ memberId })),
  }));
}

describe("quiz library actions", () => {
  it("creates and publishes a valid quiz, recording family activity once", async () => {
    const result = await saveQuiz(null, draft, "publish");
    expect(result).toEqual({ ok: true, data: { id: QUIZ, status: "PUBLISHED", questionIds: ["q-new"] } });
    expect(m.db.quiz.create.mock.calls[0][0].data).toMatchObject({
      familyId: FAMILY,
      createdByMemberId: ME,
      status: "PUBLISHED",
      language: "fr",
    });
    expect(m.db.quizQuestionOption.createMany).toHaveBeenCalledWith({
      data: [
        { questionId: "q-new", text: "Grandma", isCorrect: true, description: null, imagePath: null, position: 0 },
        { questionId: "q-new", text: "Uncle Joe", isCorrect: false, description: null, imagePath: null, position: 1 },
      ],
    });
    expect(m.db.activityEvent.create).toHaveBeenCalledTimes(1);
  });

  it("saves incomplete drafts but refuses to publish them, with every issue listed", async () => {
    const empty = { ...draft, title: "", questions: [] };
    expect((await saveQuiz(null, empty, "draft")).ok).toBe(true);
    const result = await saveQuiz(null, empty, "publish");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues?.map((i) => i.field)).toEqual(["title", "questions"]);
  });

  it("by default only the owner or a moderator may edit, and only they may delete", async () => {
    m.db.quiz.findFirst.mockResolvedValue({ id: QUIZ, createdByMemberId: OTHER, status: "DRAFT", publishedAt: null, title: "x" });
    expect(await saveQuiz(QUIZ, draft, "save")).toEqual({ ok: false, error: "You can't edit this quiz." });
    expect((await deleteQuiz(QUIZ)).ok).toBe(false);
    m.access.membership.grants = { "games.moderate": true };
    expect((await deleteQuiz(QUIZ)).ok).toBe(true);
    expect(m.db.quiz.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "ARCHIVED" }) }),
    );
    expect(m.db.auditLog.create).toHaveBeenCalled();
  });

  it("lets a member edit someone else's quiz when the owner shared editing with them", async () => {
    m.db.quiz.findFirst.mockResolvedValue({ id: QUIZ, createdByMemberId: OTHER, status: "PUBLISHED", publishedAt: new Date(), title: "x" });
    m.db.quizShare.findMany.mockResolvedValue(shares([{ action: "EDIT", scope: "CUSTOM", memberIds: [ME] }]));
    expect((await saveQuiz(QUIZ, draft, "save")).ok).toBe(true);
    // Sharing editing never shares deleting.
    expect(await deleteQuiz(QUIZ)).toEqual({ ok: false, error: "Only the quiz owner can delete it." });
  });

  it("only the owner (or someone with Manage) can change sharing", async () => {
    const quiz = { id: QUIZ, title: "x", status: "PUBLISHED", createdByMemberId: OTHER, createdBy: { user: { displayName: "Other" } } };
    m.db.quiz.findFirst.mockResolvedValue(quiz);
    const rules = { ...DEFAULT_QUIZ_RULES, HOST: { scope: "OWNER", memberIds: [] } };
    expect(await saveQuizSharing(QUIZ, rules)).toEqual({ ok: false, error: "You can't change who can use this quiz." });
    m.db.quiz.findFirst.mockResolvedValue({ ...quiz, createdByMemberId: ME });
    expect((await saveQuizSharing(QUIZ, rules)).ok).toBe(true);
    expect(m.db.quizShare.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: { quizId: QUIZ, action: "HOST", scope: "OWNER" } }),
    );
  });

  it("rejects custom rules that name people outside the family", async () => {
    m.db.quiz.findFirst.mockResolvedValue({ id: QUIZ, title: "x", status: "PUBLISHED", createdByMemberId: ME, createdBy: null });
    const rules = { ...DEFAULT_QUIZ_RULES, EDIT: { scope: "CUSTOM", memberIds: [OTHER] } };
    expect(await saveQuizSharing(QUIZ, rules)).toEqual({ ok: false, error: "Someone you picked isn't in the family." });
  });

  it("scopes edits to the caller's family", async () => {
    m.db.quiz.findFirst.mockResolvedValue(null);
    expect(await saveQuiz(QUIZ, draft, "save")).toEqual({ ok: false, error: "This quiz could not be found." });
    expect(m.db.quiz.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ familyId: FAMILY, deletedAt: null }) }),
    );
  });

  it("duplicates into a new draft owned by the caller", async () => {
    m.db.quiz.findFirst.mockResolvedValue({
      id: QUIZ, title: "Original", description: null, category: "MUSIC", language: "en",
      coverImagePath: null, accentColor: null, status: "PUBLISHED", createdByMemberId: OTHER,
      questions: [{ type: "TRUE_FALSE", prompt: "P", explanation: null, imagePath: null, timeLimitSeconds: 10, points: 500,
        options: [{ text: "True", isCorrect: true }, { text: "False", isCorrect: false }] }],
    });
    const result = await duplicateQuiz(QUIZ);
    expect(result.ok).toBe(true);
    expect(m.db.quiz.create.mock.calls[0][0].data).toMatchObject({ title: "Original (copy)", status: "DRAFT", createdByMemberId: ME });
    // Once the owner turns copying off, it is refused.
    m.db.quizShare.findMany.mockResolvedValue(shares([{ action: "DUPLICATE", scope: "OWNER" }]));
    expect(await duplicateQuiz(QUIZ)).toEqual({ ok: false, error: "You can't copy this quiz." });
  });

  it("refuses without games.create", async () => {
    m.access.membership.grants = { "games.create": false };
    expect(await saveQuiz(null, draft, "draft")).toEqual({ ok: false, error: "You don't have permission to do this." });
  });
});

describe("quiz queries", () => {
  it("lists what the sharing rules let the caller see", async () => {
    const card = (id: string, status: string, owner: string) => ({
      id, title: id, description: null, category: "MUSIC", language: "en", accentColor: null, coverImagePath: null,
      status, createdByMemberId: owner, updatedAt: new Date(), createdBy: { user: { displayName: "X" } },
      questions: [{ type: "SINGLE_CHOICE", timeLimitSeconds: 20 }], sessions: [],
    });
    m.db.quiz.findMany.mockResolvedValue([
      card("shared", "PUBLISHED", OTHER),
      card("others-draft", "DRAFT", OTHER),
      card("private", "PUBLISHED", OTHER),
      card("mine", "DRAFT", ME),
    ]);
    m.db.quizShare.findMany.mockResolvedValue([
      { quizId: "private", action: "VIEW", scope: "OWNER", members: [] },
      { quizId: "private", action: "PREVIEW", scope: "OWNER", members: [] },
      { quizId: "private", action: "HOST", scope: "OWNER", members: [] },
      { quizId: "private", action: "DUPLICATE", scope: "OWNER", members: [] },
    ]);
    const quizzes = await listQuizLibrary();
    expect(m.db.quiz.findMany.mock.calls[0][0].where).toMatchObject({ familyId: FAMILY, deletedAt: null });
    expect(quizzes.map((q) => q.id)).toEqual(["shared", "mine"]);
    expect(quizzes[0]).toMatchObject({ canEdit: false, canDelete: false, canHost: true, canDuplicate: true, canManage: false });
    expect(quizzes[1]).toMatchObject({ canEdit: true, canDelete: true, canManage: true, canHost: false });
  });

  it("hides correct answers and explanations from people who cannot edit", async () => {
    m.db.quiz.findFirst.mockResolvedValue({
      id: QUIZ, title: "T", description: null, category: "MUSIC", language: "en", coverImagePath: null,
      accentColor: null, status: "PUBLISHED", createdByMemberId: OTHER, updatedAt: new Date(),
      createdBy: { user: { displayName: "Other" } },
      questions: [{ id: "q", type: "SINGLE_CHOICE", prompt: "P", explanation: "secret", imagePath: null,
        timeLimitSeconds: 20, points: 1000, position: 0,
        options: [{ id: "o", text: "A", isCorrect: true, position: 0 }] }],
    });
    const preview = await getQuiz(QUIZ, "preview");
    expect(JSON.stringify(preview)).not.toMatch(/isCorrect|secret/);
    expect(preview.includesAnswers).toBe(false);
    await expect(getQuiz(QUIZ, "edit")).rejects.toThrow("You can't edit this quiz.");
  });

  it("shows the quiz but not its questions when previews aren't shared", async () => {
    m.db.quiz.findFirst.mockResolvedValue({
      id: QUIZ, title: "T", description: null, category: "MUSIC", language: "en", coverImagePath: null,
      accentColor: null, status: "PUBLISHED", createdByMemberId: OTHER, updatedAt: new Date(),
      createdBy: { user: { displayName: "Other" } },
      questions: [{ id: "q", type: "SINGLE_CHOICE", prompt: "P", explanation: null, imagePath: null,
        timeLimitSeconds: 20, points: 1000, position: 0, options: [{ id: "o", text: "A", isCorrect: true, position: 0 }] }],
    });
    m.db.quizShare.findMany.mockResolvedValue(
      shares([{ action: "PREVIEW", scope: "OWNER" }, { action: "DUPLICATE", scope: "OWNER" }]),
    );
    const quiz = await getQuiz(QUIZ, "preview");
    expect(quiz.questions).toEqual([]);
    expect(quiz.questionCount).toBe(1);
    expect(quiz.canPreview).toBe(false);
  });
});

describe("slides in a quiz", () => {
  const FAMILY_FILE = `${m.access.familyId}/quizzes/00000000-0000-4000-8000-000000000009`;
  const video = (path: string) => ({
    ...draft,
    questions: [
      ...draft.questions,
      { type: "VIDEO", prompt: "", explanation: null, imagePath: null, timeLimitSeconds: 20, points: 0, options: [],
        content: { source: { kind: "upload", path }, durationSeconds: null, autoplay: false, hostControlled: true, playerControls: false, advanceOnEnd: false } },
    ],
  });
  it("refuses a video from outside the family's own folder", async () => {
    const other = "00000000-0000-4000-8000-0000000000ff/quizzes/00000000-0000-4000-8000-000000000009.mp4";
    expect(await saveQuiz(null, video(other), "draft")).toEqual({
      ok: false,
      error: "One of the images or videos could not be found. Upload it again.",
    });
    expect((await saveQuiz(null, video(`${FAMILY_FILE}.mp4`), "draft")).ok).toBe(true);
  });
});
