import { notFound } from "next/navigation";

import { QuizEditor } from "@/components/games/editor/quiz-editor";
import { editorCategories, loadEditorQuiz } from "@/components/games/editor/load";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { GameError } from "@/server/games/access";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Edit quiz · Playroom") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditQuizPage({ params }: { params: Promise<{ quizId: string }> }) {
  const { quizId } = await params;
  if (!UUID.test(quizId)) notFound();
  let loaded;
  try {
    loaded = await loadEditorQuiz(quizId);
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const categories = await editorCategories();
  // Keep a custom category that was since deleted selectable for this quiz.
  if (!categories.some((c) => c.key === loaded.editor.meta.category))
    categories.push({ key: loaded.editor.meta.category, label: loaded.quiz.categoryLabel });
  return (
    <QuizEditor
      key={loaded.quiz.id}
      quizId={loaded.quiz.id}
      initial={loaded.editor}
      initialStatus={loaded.quiz.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT"}
      categories={categories}
      canManage={loaded.quiz.canManage}
    />
  );
}
