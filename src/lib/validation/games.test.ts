import { describe, expect, it } from "vitest";
import {
  publishIssues,
  questionIssues,
  quizDraftSchema,
  quizPublishSchema,
  submitAnswerSchema,
  type QuizDraft,
} from "@/lib/validation/games";

const opt = (text: string, isCorrect = false) => ({ text, isCorrect, description: null, imagePath: null });

const valid: QuizDraft = {
  title: "The Great Family Quiz",
  description: null,
  category: "FAMILY_KNOWLEDGE",
  language: "en",
  coverImagePath: null,
  accentColor: null,
  questions: [
    {
      type: "SINGLE_CHOICE",
      prompt: "Which planet has the most moons?",
      description: null,
      content: { speedBonus: true, keepOrder: false },
      explanation: "Saturn has the most confirmed moons.",
      imagePath: null,
      timeLimitSeconds: 20,
      points: 1000,
      options: [opt("Jupiter"), opt("Saturn", true), opt("Neptune"), opt("Uranus")],
    },
    {
      type: "TRUE_FALSE",
      prompt: "The sun is a star.",
      description: null,
      content: { speedBonus: true, keepOrder: false },
      explanation: null,
      imagePath: null,
      timeLimitSeconds: 10,
      points: 500,
      options: [opt("True", true), opt("False")],
    },
    {
      type: "MULTIPLE_SELECT",
      prompt: "Which are fruits?",
      description: null,
      content: { speedBonus: true, keepOrder: false },
      explanation: null,
      imagePath: null,
      timeLimitSeconds: 30,
      points: 1000,
      options: [opt("Apple", true), opt("Carrot"), opt("Mango", true)],
    },
  ],
};

describe("quiz validation", () => {
  it("accepts a valid quiz for publishing", () => {
    expect(publishIssues(valid)).toEqual([]);
    expect(quizPublishSchema.safeParse(valid).success).toBe(true);
  });

  it("allows incomplete drafts but blocks publishing them", () => {
    const draft = { ...valid, title: "", questions: [] };
    expect(quizDraftSchema.safeParse(draft).success).toBe(true);
    expect(publishIssues(draft).map((i) => i.message)).toEqual([
      "Give the quiz a title.",
      "Add at least one question.",
    ]);
    expect(quizPublishSchema.safeParse(draft).success).toBe(false);
  });

  it("requires exactly one correct answer for single choice and true/false", () => {
    const none = { ...valid.questions[0], options: valid.questions[0].options.map((o) => ({ ...o, isCorrect: false })) };
    const two = { ...valid.questions[0], options: [opt("A", true), opt("B", true)] };
    expect(questionIssues(none, 0).map((i) => i.field)).toContain("correct");
    expect(questionIssues(two, 0)[0].message).toBe("Slide 1 needs exactly one correct answer.");
    const tf = { ...valid.questions[1], options: [opt("True"), opt("False")] };
    expect(questionIssues(tf).map((i) => i.field)).toEqual(["correct"]);
  });

  it("requires at least one correct answer for multiple select", () => {
    const q = { ...valid.questions[2], options: [opt("A"), opt("B")] };
    expect(questionIssues(q)[0].field).toBe("correct");
  });

  it("enforces answer counts, empty and duplicate answers, and prompts", () => {
    expect(questionIssues({ ...valid.questions[0], options: [opt("Only", true)] })[0].message).toMatch(/at least 2/);
    expect(questionIssues({ ...valid.questions[1], options: [opt("True", true), opt("False"), opt("Maybe")] })[0].message).toMatch(/exactly two/);
    expect(questionIssues({ ...valid.questions[0], options: [opt("Yes", true), opt("  ")] }).map((i) => i.message)).toContain("This question has an empty answer.");
    expect(questionIssues({ ...valid.questions[0], options: [opt("Yes", true), opt("yes ")] }).map((i) => i.message)).toContain("This question has two identical answers.");
    expect(questionIssues({ ...valid.questions[0], prompt: "  " })[0].field).toBe("prompt");
    expect(quizDraftSchema.safeParse({ ...valid, questions: [{ ...valid.questions[0], options: Array(7).fill(opt("x")) }] }).success).toBe(false);
  });

  it("respects the family multiple-select setting", () => {
    expect(publishIssues(valid, { allowMultipleSelect: false }).map((i) => i.questionIndex)).toEqual([2]);
  });

  it("validates timer and points ranges and file references", () => {
    const with_ = (patch: object) => quizDraftSchema.safeParse({ ...valid, questions: [{ ...valid.questions[0], ...patch }] }).success;
    expect(with_({ timeLimitSeconds: 4 })).toBe(false);
    expect(with_({ timeLimitSeconds: 121 })).toBe(false);
    expect(with_({ timeLimitSeconds: 90 })).toBe(true);
    expect(with_({ points: 2001 })).toBe(false);
    expect(with_({ points: -1 })).toBe(false);
    expect(with_({ imagePath: "../../secret" })).toBe(false);
    expect(with_({ imagePath: "families/abc/quiz/image.png" })).toBe(true);
  });

  it("strips client-supplied scores, timestamps and correctness from answers", () => {
    const parsed = submitAnswerSchema.parse({
      sessionId: "6f1c4a8e-1d2b-4c3a-9e8f-0a1b2c3d4e5f",
      sessionQuestionId: "7f1c4a8e-1d2b-4c3a-9e8f-0a1b2c3d4e5f",
      optionIds: ["8f1c4a8e-1d2b-4c3a-9e8f-0a1b2c3d4e5f"],
      points: 99999,
      isCorrect: true,
      submittedAt: "2000-01-01T00:00:00Z",
      responseMs: 0,
    });
    expect(Object.keys(parsed).sort()).toEqual(["optionIds", "sessionId", "sessionQuestionId"]);
    expect(submitAnswerSchema.safeParse({ ...parsed, optionIds: [] }).success).toBe(false);
    expect(submitAnswerSchema.safeParse({ ...parsed, optionIds: [parsed.optionIds[0], parsed.optionIds[0]] }).success).toBe(false);
  });
});

describe("a map pin answer", () => {
  const ids = { sessionId: "6f1c4a8e-1d2b-4c3a-9e8f-0a1b2c3d4e5f", sessionQuestionId: "7f1c4a8e-1d2b-4c3a-9e8f-0a1b2c3d4e5f" };
  const option = "8f1c4a8e-1d2b-4c3a-9e8f-0a1b2c3d4e5f";

  it("is a point on the picture or a choice of answers, never both", () => {
    const ok = (patch: Record<string, unknown>) => submitAnswerSchema.safeParse({ ...ids, ...patch }).success;
    expect(ok({ pin: { x: 0, y: 1 } })).toBe(true);
    expect(ok({ pin: { x: 2, y: 0.5 } })).toBe(false);
    expect(ok({ pin: { x: "0.5", y: 0.5 } })).toBe(false);
    expect(ok({ pin: { x: 0.5, y: 0.5 }, optionIds: [option] })).toBe(false);
    expect(ok({})).toBe(false);
  });
});
