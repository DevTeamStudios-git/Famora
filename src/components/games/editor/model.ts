// Client-side model for the quiz builder, shared with the Android builder
// (src/lib/games/builder/model.ts). Mirrors QuizDraft (the Zod schema the
// server validates) plus stable local keys and preview image URLs.

import { ACCENT_COLORS, type AccentColor } from "@/lib/games/constants";

export {
  addOption,
  blankQuiz,
  changeType,
  duplicateQuestion,
  leaderboardLast,
  markCorrect,
  moveItem,
  newKey,
  newQuestion,
  removeOption,
  toDraft,
  trueFalseOptions,
  type EditorMeta,
  type EditorOption,
  type EditorQuestion,
  type EditorQuiz,
} from "@/lib/games/builder/model";

/** Answer accents in letter order: A coral, B teal, C amber, D blue, E violet, F green. */
export const OPTION_ACCENTS: readonly AccentColor[] = ACCENT_COLORS;
