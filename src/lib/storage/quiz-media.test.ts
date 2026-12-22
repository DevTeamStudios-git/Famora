import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  list: vi.fn(),
  remove: vi.fn(),
  quizzes: vi.fn(),
  questions: vi.fn(),
  played: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => ({ storage: { from: () => ({ list: m.list, remove: m.remove }) } }),
}));
vi.mock("@/lib/prisma/client", () => ({
  prisma: {
    quiz: { findMany: m.quizzes },
    quizQuestion: { findMany: m.questions },
    quizSessionQuestion: { findMany: m.played },
  },
}));

import { removeUnusedQuizMedia } from "@/lib/storage/quiz-media";

const FAMILY = "00000000-0000-4000-8000-000000000001";
const name = (n: number, ext = "png") => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}.${ext}`;
const path = (n: number, ext?: string) => `${FAMILY}/quizzes/${name(n, ext)}`;
const OLD = "2020-01-01T00:00:00Z";
const file = (fileName: string, created_at: string | null = OLD) => ({ name: fileName, created_at });

beforeEach(() => {
  vi.resetAllMocks();
  m.remove.mockResolvedValue({ error: null });
  for (const query of [m.quizzes, m.questions, m.played]) query.mockResolvedValue([]);
});

describe("removeUnusedQuizMedia", () => {
  it("keeps everything a quiz or a played game still uses", async () => {
    m.list.mockResolvedValue({
      data: [file(name(1)), file(name(2)), file(name(3)), file(name(4, "mp4")), file(name(5)), file(name(6)), file(name(7, "webm"))],
      error: null,
    });
    m.quizzes.mockResolvedValue([{ coverImagePath: path(1) }]);
    m.questions.mockResolvedValue([
      { imagePath: path(2), content: null, options: [{ imagePath: path(3) }] },
      { imagePath: null, content: { source: { kind: "upload", path: path(4, "mp4") } }, options: [] },
    ]);
    m.played.mockResolvedValue([{ imagePath: path(5), content: {}, options: [{ imagePath: null }] }]);
    expect(await removeUnusedQuizMedia(FAMILY)).toBe(2);
    expect(m.remove).toHaveBeenCalledExactlyOnceWith([path(6), path(7, "webm")]);
  });

  it("leaves recent uploads and unfamiliar files alone", async () => {
    m.list.mockResolvedValue({
      data: [file(name(1), new Date().toISOString()), file(name(2), null), file("notes.txt")],
      error: null,
    });
    expect(await removeUnusedQuizMedia(FAMILY)).toBe(0);
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("reads every page before deleting", async () => {
    m.list
      .mockResolvedValueOnce({ data: Array.from({ length: 1000 }, (_, i) => file(name(i))), error: null })
      .mockResolvedValueOnce({ data: [file(name(1000))], error: null });
    expect(await removeUnusedQuizMedia(FAMILY)).toBe(1001);
    expect(m.list.mock.calls.map((call) => call[1].offset)).toEqual([0, 1000]);
    expect(m.remove).toHaveBeenCalledTimes(11);
  });

  it("deletes nothing when the files or their uses can't be read", async () => {
    m.list.mockResolvedValueOnce({ data: null, error: new Error("storage down") });
    await expect(removeUnusedQuizMedia(FAMILY)).rejects.toThrow("storage down");
    m.list.mockResolvedValue({ data: [file(name(1))], error: null });
    m.played.mockRejectedValue(new Error("database down"));
    await expect(removeUnusedQuizMedia(FAMILY)).rejects.toThrow("database down");
    expect(m.remove).not.toHaveBeenCalled();
  });
});
