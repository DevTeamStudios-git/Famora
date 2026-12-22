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
  createVideoUpload: vi.fn(),
  confirmQuizVideo: vi.fn(),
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

describe("slides", () => {
  const open = async (add?: string) => {
    const user = userEvent.setup();
    render(<QuizEditor quizId={null} initial={quiz({ title: "Night" })} initialStatus="DRAFT" categories={categories} />);
    if (add) {
      await user.click(screen.getByRole("button", { name: "Add a slide" }));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: new RegExp(`^${add}`) }));
    }
    return user;
  };
  const saved = async (user: ReturnType<typeof userEvent.setup>) => {
    saveQuiz.mockResolvedValue({ ok: true, data: { id: "q", status: "DRAFT", questionIds: [] } });
    await user.click(screen.getByRole("button", { name: /save draft/i }));
    return saveQuiz.mock.calls[0][1].questions;
  };

  it("offers every type, and says which ones are scored", async () => {
    const user = await open();
    await user.click(screen.getByRole("button", { name: "Add a slide" }));
    const dialog = screen.getByRole("dialog");
    for (const name of ["Single choice", "Multiple select", "True or false", "Puzzle", "Poll", "Title", "Image", "Video", "Final leaderboard"])
      expect(within(dialog).getByRole("button", { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    expect(within(dialog).getAllByText("Scored")).toHaveLength(4);
  });

  it("shows only what the slide type has", async () => {
    await open("Poll");
    expect(screen.queryByRole("radiogroup", { name: "Points" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /is correct/ })).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Anonymous" })).toBeChecked();
    expect(screen.getByRole("radiogroup", { name: "Time limit" })).toBeInTheDocument();
  });

  it("keeps a title slide free of answers, timers and points", async () => {
    const user = await open("Title");
    for (const name of ["Time limit", "Points", "Question type"]) expect(screen.queryByRole("radiogroup", { name })).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Geography adventure" }));
    await user.type(screen.getByLabelText("Subtitle"), "Round one");
    const slides = await saved(user);
    expect(slides[1]).toMatchObject({ type: "TITLE", points: 0, options: [], content: { template: "atlas", background: "teal", subtitle: "Round one" } });
  });

  it("reorders a puzzle with its arrows", async () => {
    const user = await open("Puzzle");
    await user.type(screen.getByRole("textbox", { name: "Item 1" }), "Venus");
    await user.type(screen.getByRole("textbox", { name: "Item 2" }), "Mercury");
    await user.click(screen.getByRole("button", { name: "Move Item 2 up" }));
    const slides = await saved(user);
    expect(slides[1].options.map((o: { text: string }) => o.text).slice(0, 2)).toEqual(["Mercury", "Venus"]);
  });

  it("takes a video link, and explains a bad one", async () => {
    const user = await open("Video");
    await user.type(screen.getByLabelText("Video link"), "https://example.com/video");
    await user.click(screen.getByRole("button", { name: "Use link" }));
    expect(screen.getByRole("alert")).toHaveTextContent("That isn't a YouTube or Vimeo video link.");
    await user.clear(screen.getByLabelText("Video link"));
    await user.type(screen.getByLabelText("Video link"), "https://youtu.be/dQw4w9WgXcQ{Enter}");
    const slides = await saved(user);
    expect(slides[1].content.source).toEqual({ kind: "youtube", videoId: "dQw4w9WgXcQ" });
  });

  it("keeps the final leaderboard last and allows only one", async () => {
    const user = await open("Final leaderboard");
    await user.click(screen.getByRole("button", { name: "Add a slide" }));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: /^Final leaderboard/ })).toBeDisabled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Image/ }));
    const slides = await saved(user);
    expect(slides.map((s: { type: string }) => s.type)).toEqual(["SINGLE_CHOICE", "IMAGE", "LEADERBOARD"]);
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
