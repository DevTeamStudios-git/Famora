import "server-only";

import { ACCENT_COLORS, QUIZ_LANGUAGE_CODES, type AccentColor, type QuizLanguage } from "@/lib/games/constants";
import { getQuiz, listQuizCategories, signQuizImages } from "@/server/queries/games";
import { readContent, type SlideType } from "@/lib/games/builder/slides";
import { newKey, newQuestion, type EditorQuiz } from "@/components/games/editor/model";

export async function editorCategories() {
  const categories = await listQuizCategories();
  return [
    ...categories.builtIn.map((c) => ({ key: c.key, label: c.label })),
    ...categories.custom.map((c) => ({ key: c.name, label: c.name })),
  ];
}

export function blankQuiz(category = "FAMILY_KNOWLEDGE"): EditorQuiz {
  const first = newQuestion("SINGLE_CHOICE", "en");
  return {
    meta: {
      title: "",
      description: "",
      category,
      language: "en",
      accentColor: null,
      coverImagePath: null,
      coverImageUrl: null,
    },
    questions: [first],
  };
}

function uploadedVideo(slide: { type: SlideType; content: unknown }): string | null {
  const source = slide.type === "VIDEO" ? readContent("VIDEO", slide.content).source : null;
  return source?.kind === "upload" ? source.path : null;
}

/** Loads a quiz (creator / moderator only) into the editor's model. */
export async function loadEditorQuiz(quizId: string) {
  const quiz = await getQuiz(quizId, "edit");
  const images = await signQuizImages([quiz.coverImagePath, ...quiz.questions.flatMap((q) => [q.imagePath, uploadedVideo(q), ...q.options.map((o) => o.imagePath)])]);
  const language = (QUIZ_LANGUAGE_CODES as readonly string[]).includes(quiz.language) ? (quiz.language as QuizLanguage) : "en";
  const editor: EditorQuiz = {
    meta: {
      title: quiz.title,
      description: quiz.description ?? "",
      category: quiz.category,
      language,
      accentColor: (ACCENT_COLORS as readonly string[]).includes(quiz.accentColor ?? "") ? (quiz.accentColor as AccentColor) : null,
      coverImagePath: quiz.coverImagePath,
      coverImageUrl: quiz.coverImagePath ? (images[quiz.coverImagePath] ?? null) : null,
    },
    questions: quiz.questions.map((q) => ({
      key: newKey(),
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      description: q.description ?? "",
      content: q.content,
      videoUrl: images[uploadedVideo(q) ?? ""] ?? null,
      explanation: q.explanation ?? "",
      imagePath: q.imagePath,
      imageUrl: q.imagePath ? (images[q.imagePath] ?? null) : null,
      timeLimitSeconds: q.timeLimitSeconds,
      points: q.points,
      options: q.options.map((o) => ({
        key: newKey(),
        text: o.text,
        isCorrect: o.isCorrect ?? false,
        description: o.description ?? "",
        imagePath: o.imagePath,
        imageUrl: o.imagePath ? (images[o.imagePath] ?? null) : null,
      })),
    })),
  };
  return { quiz, editor };
}
