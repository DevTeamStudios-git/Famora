import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const saveQuiz = vi.fn();
const replace = vi.fn();
const push = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push, refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/server/actions/games", () => ({
  saveQuiz: (...args: unknown[]) => saveQuiz(...args),
  uploadQuizImage: vi.fn(),
}));

import { QuizEditor } from "@/components/games/editor/quiz-editor";
import { changeType, newQuestion, toDraft, type EditorQuiz } from "@/components/games/editor/model";

const categories = [{ key: "FAMILY_KNOWLEDGE", label: "Family knowledge" }];

function quiz(overrides: Partial<EditorQuiz["meta"]> = {}): EditorQuiz {
  const q = newQuestion("SINGLE_CHOICE", "en");
  return {
    meta: {
      title: "",
      description: "",
      category: "FAMILY_KNOWLEDGE",
      language: "en",
      accentColor: null,
      coverImagePath: null,
      coverImageUrl: null,
      ...overrides,
    },
    questions: [q],
  };
}

beforeEach(() => {
  saveQuiz.mockReset();
  replace.mockReset();
});

describe("QuizEditor", () => {
  it("lists publish issues instead of publishing an incomplete quiz", async () => {
    const user = userEvent.setup();
    render(<QuizEditor quizId={null} initial={quiz()} initialStatus="DRAFT" categories={categories} />);
    await user.click(screen.getByRole("button", { name: /^publish$/i }));
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Give the quiz a title.")).toBeInTheDocument();
    expect(within(alert).getByText("Question 1 needs question text.")).toBeInTheDocument();
    expect(saveQuiz).not.toHaveBeenCalled();
  });

  it("flags the question in the navigator and clears issues as they are fixed", async () => {
    const user = userEvent.setup();
    render(<QuizEditor quizId={null} initial={quiz({ title: "Our trip" })} initialStatus="DRAFT" categories={categories} />);
    expect(screen.getAllByLabelText("Needs attention")).toHaveLength(1);
    await user.type(screen.getByLabelText(/^question 1/i), "Where did we camp?");
    for (const [i, text] of ["Lake", "Forest", "Beach", "Hills"].entries())
      await user.type(screen.getByLabelText(`Answer ${"ABCD"[i]}`), text);
    expect(screen.queryByLabelText("Needs attention")).not.toBeInTheDocument();
  });

  it("saves a draft without requiring a complete quiz", async () => {
    saveQuiz.mockResolvedValue({ ok: true, data: { id: "11111111-1111-4111-8111-111111111111", status: "DRAFT", questionIds: ["q1"] } });
    const user = userEvent.setup();
    render(<QuizEditor quizId={null} initial={quiz()} initialStatus="DRAFT" categories={categories} />);
    await user.click(screen.getByRole("button", { name: /save draft/i }));
    expect(saveQuiz).toHaveBeenCalledWith(null, expect.objectContaining({ title: "" }), "draft");
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/games/11111111-1111-4111-8111-111111111111/edit", { scroll: false }));
  });

  it("marks exactly one correct answer for single choice", async () => {
    const user = userEvent.setup();
    render(<QuizEditor quizId={null} initial={quiz()} initialStatus="DRAFT" categories={categories} />);
    await user.click(screen.getByRole("radio", { name: "Answer C is correct" }));
    const checked = screen.getAllByRole("radio", { checked: true, name: /is correct/ });
    expect(checked.map((el) => el.getAttribute("aria-label"))).toEqual(["Answer C is correct"]);
  });
});

describe("editor model", () => {
  it("keeps the correct answer when switching to true/false and back", () => {
    const q = { ...newQuestion("SINGLE_CHOICE", "fr"), options: newQuestion("SINGLE_CHOICE", "fr").options.map((o, i) => ({ ...o, isCorrect: i === 1 })) };
    const tf = changeType(q, "TRUE_FALSE", "fr");
    expect(tf.options.map((o) => [o.text, o.isCorrect])).toEqual([["Vrai", false], ["Faux", true]]);
    const multi = changeType(tf, "MULTIPLE_SELECT", "fr");
    expect(multi.options).toHaveLength(4);
  });

  it("trims text and keeps saved ids in the draft", () => {
    const q = { ...newQuestion("TRUE_FALSE", "en"), id: "abc", prompt: "  Sky is blue?  " };
    const draft = toDraft({ ...quiz({ title: "  Facts " }), questions: [q] });
    expect(draft.title).toBe("Facts");
    expect(draft.questions[0]).toMatchObject({ id: "abc", prompt: "Sky is blue?", explanation: null });
  });
});
