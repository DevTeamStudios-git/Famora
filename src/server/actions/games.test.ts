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

import { deleteQuiz, duplicateQuiz, saveQuiz } from "@/server/actions/games";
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
});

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
        { questionId: "q-new", text: "Grandma", isCorrect: true, position: 0 },
        { questionId: "q-new", text: "Uncle Joe", isCorrect: false, position: 1 },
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

  it("only the creator or a moderator may edit or delete", async () => {
    m.db.quiz.findFirst.mockResolvedValue({ id: QUIZ, createdByMemberId: OTHER, status: "DRAFT", publishedAt: null, title: "x" });
    expect(await saveQuiz(QUIZ, draft, "save")).toEqual({ ok: false, error: "You can only change your own quizzes." });
    expect((await deleteQuiz(QUIZ)).ok).toBe(false);
    m.access.membership.grants = { "games.moderate": true };
    expect((await deleteQuiz(QUIZ)).ok).toBe(true);
    expect(m.db.quiz.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "ARCHIVED" }) }),
    );
    expect(m.db.auditLog.create).toHaveBeenCalled();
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
      coverImagePath: null, accentColor: null,
      questions: [{ type: "TRUE_FALSE", prompt: "P", explanation: null, imagePath: null, timeLimitSeconds: 10, points: 500,
        options: [{ text: "True", isCorrect: true }, { text: "False", isCorrect: false }] }],
    });
    const result = await duplicateQuiz(QUIZ);
    expect(result.ok).toBe(true);
    expect(m.db.quiz.create.mock.calls[0][0].data).toMatchObject({ title: "Original (copy)", status: "DRAFT", createdByMemberId: ME });
  });

  it("refuses without games.create", async () => {
    m.access.membership.grants = { "games.create": false };
    expect(await saveQuiz(null, draft, "draft")).toEqual({ ok: false, error: "You don't have permission to do this." });
  });
});

describe("quiz queries", () => {
  it("lists published quizzes plus the caller's own drafts", async () => {
    m.db.quiz.findMany.mockResolvedValue([]);
    await listQuizLibrary();
    expect(m.db.quiz.findMany.mock.calls[0][0].where).toMatchObject({
      familyId: FAMILY,
      deletedAt: null,
      OR: [{ status: "PUBLISHED" }, { createdByMemberId: ME }],
    });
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
    await expect(getQuiz(QUIZ, "edit")).rejects.toThrow("You can only edit your own quizzes.");
  });
});
