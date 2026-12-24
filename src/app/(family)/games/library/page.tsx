import Link from "next/link";
import { Suspense } from "react";
import { PenLine } from "lucide-react";

import { PageHeader } from "@/components/core/page-header";
import { LibraryFilters } from "@/components/games/library-filters";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { QuizCard } from "@/components/games/quiz-card";
import { categoryLabel } from "@/lib/games/constants";
import { hasPermission } from "@/lib/authorization/authorization";
import { GameError, requireGameAccess } from "@/server/games/access";
import { listQuizCategories, listQuizLibrary, signQuizImages } from "@/server/queries/games";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Quiz library · Playroom") };
}

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; ready?: string }>;
}) {
  const t = await getT();
  let access;
  try {
    access = await requireGameAccess("games.read");
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const { q, category, ready } = await searchParams;
  const [all, categories] = await Promise.all([
    listQuizLibrary({ search: q, category }),
    listQuizCategories(),
  ]);
  const hostMode = ready === "1";
  const quizzes = hostMode ? all.filter((quiz) => quiz.canHost) : all;
  const images = await signQuizImages(quizzes.map((quiz) => quiz.coverImagePath));
  const canCreate = hasPermission(access.membership, "games.create");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={<Link href="/games/quizora" className="hover:text-foreground">{t("Quizora")}</Link>}
        title={hostMode ? t("Choose a quiz to host") : t("Family quiz library")}
        description={
          hostMode
            ? t("Published quizzes are ready to play. Hosting opens a waiting room with a joining code.")
            : t("Every quiz your family has published, plus your own drafts.")
        }
        actions={
          canCreate ? (
            <Link href="/games/create" target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
              <PenLine className="size-4" aria-hidden /> {" "}{t("Create quiz")}</Link>
          ) : null
        }
      />
      <Suspense>
        <LibraryFilters
          canCreate={canCreate}
          categories={[
            ...categories.builtIn.map((c) => ({ key: c.key, label: c.label })),
            ...categories.custom.map((c) => ({ key: c.name, label: c.name, customId: c.id, canDelete: c.canDelete })),
          ]}
        />
      </Suspense>
      {quizzes.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {quizzes.map((quiz) => (
            <QuizCard key={quiz.id} quiz={quiz} imageUrl={quiz.coverImagePath ? images[quiz.coverImagePath] : null} />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center">
          <p className="text-[15px] font-medium">
            {q || category ? t("No quizzes match") : hostMode ? t("No published quizzes yet") : t("No quizzes yet")}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {q || category
              ? category && q
                ? t("Nothing found in {category} for “{query}”. Try another search.", {
                    category: t(categoryLabel(category)),
                    query: q,
                  })
                : category
                  ? t("Nothing found in {category}. Try another search.", {
                      category: t(categoryLabel(category)),
                    })
                  : t("Nothing found for “{query}”. Try another search.", {
                      query: q ?? "",
                    })
              : t("Publish a quiz to make it playable for everyone.")}
          </p>
        </div>
      )}
    </div>
  );
}
