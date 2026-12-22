import { describe, expect, it } from "vitest";

import {
  addOption,
  blankQuiz,
  changeType,
  duplicateQuestion,
  markCorrect,
  moveItem,
  newQuestion,
  publishIssues,
  quizAccent,
  removeOption,
  toDraft,
} from "./index";

describe("quiz builder model (shared with Android)", () => {
  it("keeps exactly one correct answer for single choice", () => {
    const question = newQuestion("SINGLE_CHOICE", "en");
    const b = question.options[1].key;
    const marked = markCorrect(question, b);
    expect(marked.options.map((o) => o.isCorrect)).toEqual([false, true, false, false]);
    // Removing the correct answer hands the mark to the first one left.
    const removed = removeOption(marked, b);
    expect(removed.options.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(removed.options[0].isCorrect).toBe(true);
  });

  it("toggles answers for multiple select", () => {
    const question = newQuestion("MULTIPLE_SELECT", "en");
    const [a, b] = question.options.map((o) => o.key);
    const twice = markCorrect(markCorrect(question, a), b);
    expect(twice.options.filter((o) => o.isCorrect)).toHaveLength(2);
    expect(markCorrect(twice, a).options[0].isCorrect).toBe(false);
  });

  it("converts between types without losing what still fits", () => {
    const question = { ...newQuestion("MULTIPLE_SELECT", "fr"), prompt: "Q" };
    const tf = changeType(question, "TRUE_FALSE", "fr");
    expect(tf.options.map((o) => o.text)).toEqual(["Vrai", "Faux"]);
    expect(tf.prompt).toBe("Q");
    const back = changeType(tf, "SINGLE_CHOICE", "fr");
    expect(back.options).toHaveLength(4);
    expect(back.options.filter((o) => o.isCorrect)).toHaveLength(1);
  });

  it("moves, duplicates and adds without sharing keys", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, -5)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 4, 0)).toEqual(["a", "b"]);
    const question = { ...newQuestion("SINGLE_CHOICE", "en"), id: "x" };
    const copy = duplicateQuestion(question);
    expect(copy.id).toBeUndefined();
    expect(copy.key).not.toBe(question.key);
    expect(copy.options.map((o) => o.key)).not.toEqual(question.options.map((o) => o.key));
    expect(addOption(question).options).toHaveLength(5);
  });

  it("falls back to the category's colour", () => {
    expect(quizAccent("SCIENCE", null)).toBe("blue");
    expect(quizAccent("SCIENCE", "green")).toBe("green");
    expect(quizAccent("SCIENCE", "nope")).toBe("blue");
    expect(quizAccent("Cousins")).toBe(quizAccent("Cousins"));
  });

  it("turns the model into a trimmed draft the server accepts", () => {
    const quiz = blankQuiz();
    quiz.meta.title = "  Space night ";
    quiz.questions[0] = {
      ...quiz.questions[0],
      prompt: " Closest planet? ",
      options: quiz.questions[0].options.map((o, i) => ({ ...o, text: ["Mercury", "Venus", "Mars", "Earth"][i] })),
    };
    const draft = toDraft(quiz);
    expect(draft.title).toBe("Space night");
    expect(draft.description).toBeNull();
    expect(draft.questions[0]).toMatchObject({ prompt: "Closest planet?", explanation: null });
    expect(publishIssues(draft)).toEqual([]);
    expect(publishIssues({ ...draft, title: "" }).map((i) => i.field)).toEqual(["title"]);
  });
});
