import { describe, expect, it } from "vitest";

import type { PermissionKey } from "@/lib/authorization/permissions";
import {
  DEFAULT_QUIZ_RULES,
  quizAbilities,
  quizCan,
  resolveQuizRules,
  type QuizRules,
  type QuizSubject,
  type QuizViewer,
} from "@/lib/games/quiz-permissions";

const OWNER = "owner";
const ME = "me";

const allRoles = () => true;
function viewer(overrides: Partial<QuizViewer> = {}): QuizViewer {
  return { memberId: ME, isModerator: false, hasRole: allRoles, ...overrides };
}
function quiz(rules: Partial<QuizRules> = {}, status: QuizSubject["status"] = "PUBLISHED"): QuizSubject {
  return { ownerMemberId: OWNER, status, rules: { ...DEFAULT_QUIZ_RULES, ...rules } };
}

describe("quizCan", () => {
  it("defaults: everyone can see, preview, host and copy; only the owner edits and manages", () => {
    expect(quizAbilities(viewer(), quiz())).toEqual({
      VIEW: true,
      PREVIEW: true,
      HOST: true,
      DUPLICATE: true,
      EDIT: false,
      MANAGE: false,
    });
    expect(Object.values(quizAbilities(viewer({ memberId: OWNER }), quiz())).every(Boolean)).toBe(true);
  });

  it("honours Only me and Custom rules", () => {
    const custom = quiz({
      HOST: { scope: "OWNER", memberIds: [] },
      EDIT: { scope: "CUSTOM", memberIds: [ME] },
    });
    expect(quizCan(viewer(), custom, "HOST")).toBe(false);
    expect(quizCan(viewer(), custom, "EDIT")).toBe(true);
    expect(quizCan(viewer({ memberId: "someone-else" }), custom, "EDIT")).toBe(false);
  });

  it("grants what an action needs: editing implies seeing and previewing", () => {
    const editorOnly = quiz({
      VIEW: { scope: "OWNER", memberIds: [] },
      PREVIEW: { scope: "OWNER", memberIds: [] },
      HOST: { scope: "OWNER", memberIds: [] },
      DUPLICATE: { scope: "OWNER", memberIds: [] },
      EDIT: { scope: "CUSTOM", memberIds: [ME] },
    });
    expect(quizCan(viewer(), editorOnly, "VIEW")).toBe(true);
    expect(quizCan(viewer(), editorOnly, "PREVIEW")).toBe(true);
    expect(quizCan(viewer(), editorOnly, "HOST")).toBe(false);
    // Hosting alone shows the quiz, but not its questions.
    const hostOnly = quiz({
      VIEW: { scope: "OWNER", memberIds: [] },
      PREVIEW: { scope: "OWNER", memberIds: [] },
      DUPLICATE: { scope: "OWNER", memberIds: [] },
    });
    expect(quizCan(viewer(), hostOnly, "VIEW")).toBe(true);
    expect(quizCan(viewer(), hostOnly, "PREVIEW")).toBe(false);
  });

  it("the role permission is a ceiling the quiz can't lift", () => {
    const noHostRole = viewer({ hasRole: (p: PermissionKey) => p !== "games.host" });
    expect(quizCan(noHostRole, quiz(), "HOST")).toBe(false);
    expect(quizCan({ ...noHostRole, memberId: OWNER }, quiz(), "HOST")).toBe(false);
    const readOnly = viewer({ hasRole: (p: PermissionKey) => p === "games.read" });
    expect(quizCan(readOnly, quiz({ EDIT: { scope: "EVERYONE", memberIds: [] } }), "EDIT")).toBe(false);
  });

  it("moderators keep override access", () => {
    const locked = quiz({ VIEW: { scope: "OWNER", memberIds: [] }, EDIT: { scope: "OWNER", memberIds: [] } }, "DRAFT");
    expect(quizCan(viewer({ isModerator: true }), locked, "EDIT")).toBe(true);
    expect(quizCan(viewer({ isModerator: true }), locked, "VIEW")).toBe(true);
  });

  it("drafts stay hidden from people who can't edit them, and nobody hosts a draft", () => {
    expect(quizCan(viewer(), quiz({}, "DRAFT"), "VIEW")).toBe(false);
    expect(quizCan(viewer(), quiz({ EDIT: { scope: "CUSTOM", memberIds: [ME] } }, "DRAFT"), "VIEW")).toBe(true);
    expect(quizCan(viewer({ memberId: OWNER }), quiz({}, "DRAFT"), "HOST")).toBe(false);
    expect(quizCan(viewer({ isModerator: true }), quiz({}, "DRAFT"), "HOST")).toBe(false);
  });

  it("a quiz whose owner left is managed by moderators only", () => {
    const orphan: QuizSubject = { ownerMemberId: null, status: "PUBLISHED", rules: DEFAULT_QUIZ_RULES };
    expect(quizCan(viewer(), orphan, "MANAGE")).toBe(false);
    expect(quizCan(viewer({ isModerator: true }), orphan, "MANAGE")).toBe(true);
  });
});

describe("resolveQuizRules", () => {
  it("fills missing actions with defaults", () => {
    const rules = resolveQuizRules([{ action: "HOST", scope: "CUSTOM", memberIds: [ME] }]);
    expect(rules.HOST).toEqual({ scope: "CUSTOM", memberIds: [ME] });
    expect(rules.VIEW).toEqual(DEFAULT_QUIZ_RULES.VIEW);
    expect(rules.EDIT).toEqual(DEFAULT_QUIZ_RULES.EDIT);
  });
});
