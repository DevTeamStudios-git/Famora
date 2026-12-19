// Quiz ownership and sharing rules (pure, shared by server and UI).
//
// The member who creates a quiz is its owner. For every action the owner
// picks who else may do it: everyone in the family, only the owner, or a
// custom list of members. A member's role permission is always the ceiling:
// a quiz rule never grants more than the role allows. Games moderators
// (Family Chief, Hidden Admin, co-chiefs by default) keep override access.

import type { PermissionKey } from "@/lib/authorization/permissions";

export const QUIZ_ACTIONS = ["VIEW", "PREVIEW", "HOST", "DUPLICATE", "EDIT", "MANAGE"] as const;
export type QuizAction = (typeof QUIZ_ACTIONS)[number];

export const QUIZ_SCOPES = ["EVERYONE", "OWNER", "CUSTOM"] as const;
export type QuizScope = (typeof QUIZ_SCOPES)[number];

export type QuizRule = { scope: QuizScope; memberIds: string[] };
export type QuizRules = Record<QuizAction, QuizRule>;

export const DEFAULT_QUIZ_RULES: QuizRules = {
  VIEW: { scope: "EVERYONE", memberIds: [] },
  PREVIEW: { scope: "EVERYONE", memberIds: [] },
  HOST: { scope: "EVERYONE", memberIds: [] },
  DUPLICATE: { scope: "EVERYONE", memberIds: [] },
  EDIT: { scope: "OWNER", memberIds: [] },
  MANAGE: { scope: "OWNER", memberIds: [] },
};

export const QUIZ_ACTION_LABELS: Record<QuizAction, { label: string; hint: string }> = {
  VIEW: { label: "See it", hint: "Find it in the library and open its page." },
  PREVIEW: { label: "Preview questions", hint: "Read the questions, without the answers." },
  HOST: { label: "Host games", hint: "Start live games with this quiz." },
  DUPLICATE: { label: "Make a copy", hint: "Copy it into their own quizzes, answers included." },
  EDIT: { label: "Edit", hint: "Change questions, answers and details." },
  MANAGE: { label: "Manage sharing", hint: "Change who can do what." },
};

/** The role permission each action needs, whatever the quiz says. */
export const QUIZ_ACTION_CEILING: Record<QuizAction, PermissionKey> = {
  VIEW: "games.read",
  PREVIEW: "games.read",
  HOST: "games.host",
  DUPLICATE: "games.create",
  EDIT: "games.create",
  MANAGE: "games.create",
};

/** Granting an action also grants what it needs to be usable. */
const IMPLIED_BY: Record<QuizAction, QuizAction[]> = {
  VIEW: ["PREVIEW", "HOST", "DUPLICATE", "EDIT", "MANAGE"],
  PREVIEW: ["DUPLICATE", "EDIT"],
  HOST: [],
  DUPLICATE: [],
  EDIT: [],
  MANAGE: [],
};

/** Rows from the database (missing actions fall back to the default rule). */
export function resolveQuizRules(
  rows: readonly { action: QuizAction; scope: QuizScope; memberIds: readonly string[] }[] = [],
): QuizRules {
  const rules: QuizRules = { ...DEFAULT_QUIZ_RULES };
  for (const row of rows) rules[row.action] = { scope: row.scope, memberIds: [...row.memberIds] };
  return rules;
}

export type QuizViewer = {
  memberId: string;
  isModerator: boolean;
  hasRole: (permission: PermissionKey) => boolean;
};

export type QuizSubject = {
  ownerMemberId: string | null;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  rules: QuizRules;
};

function ruleAllows(rule: QuizRule, memberId: string) {
  return rule.scope === "EVERYONE" || (rule.scope === "CUSTOM" && rule.memberIds.includes(memberId));
}

export function quizCan(viewer: QuizViewer, quiz: QuizSubject, action: QuizAction): boolean {
  if (!viewer.hasRole(QUIZ_ACTION_CEILING[action])) return false;
  // Only published quizzes can be hosted, by anyone.
  if (action === "HOST" && quiz.status !== "PUBLISHED") return false;
  if (viewer.isModerator) return true;
  if (quiz.ownerMemberId !== null && quiz.ownerMemberId === viewer.memberId) return true;
  if (quiz.status === "ARCHIVED") return false;
  const granted = (a: QuizAction) => ruleAllows(quiz.rules[a], viewer.memberId);
  const direct = granted(action) || IMPLIED_BY[action].some(granted);
  if (!direct) return false;
  // Drafts are work in progress: only people who may edit or manage them see them.
  if (quiz.status === "DRAFT" && action !== "EDIT" && action !== "MANAGE")
    return granted("EDIT") || granted("MANAGE");
  return true;
}

/** Every action at once, for UI flags. */
export function quizAbilities(viewer: QuizViewer, quiz: QuizSubject): Record<QuizAction, boolean> {
  return Object.fromEntries(QUIZ_ACTIONS.map((a) => [a, quizCan(viewer, quiz, a)])) as Record<
    QuizAction,
    boolean
  >;
}
