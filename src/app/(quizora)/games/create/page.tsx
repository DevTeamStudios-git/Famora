import { QuizEditor } from "@/components/games/editor/quiz-editor";
import { blankQuiz, editorCategories } from "@/components/games/editor/load";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { BUILT_IN_CATEGORY_KEYS } from "@/lib/games/constants";
import { GameError, requireGameAccess } from "@/server/games/access";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Create quiz · Playroom") };
}

export default async function CreateQuizPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  try {
    await requireGameAccess("games.create");
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const { category } = await searchParams;
  const categories = await editorCategories();
  const start = category && categories.some((c) => c.key === category) ? category : BUILT_IN_CATEGORY_KEYS[0];
  return <QuizEditor quizId={null} initial={blankQuiz(start)} initialStatus="DRAFT" categories={categories} />;
}
