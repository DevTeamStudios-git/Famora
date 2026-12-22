import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock3, Globe2, ListOrdered, Pencil, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatDuration } from "@/components/games/format";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { HostGameButton, QuizMenu } from "@/components/games/quiz-actions";
import { QuestionPreview } from "@/components/games/question-preview";
import { QuizCover, quizAccent } from "@/components/games/visuals";
import { QUIZ_LANGUAGES } from "@/lib/games/constants";
import { GameError } from "@/server/games/access";
import { getQuiz, signQuizImages, type QuizDetail } from "@/server/queries/games";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Quiz · Playroom") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function QuizDetailsPage({ params }: { params: Promise<{ quizId: string }> }) {
  const t = await getT();
  const { quizId } = await params;
  if (!UUID.test(quizId)) notFound();
  let quiz: QuizDetail;
  try {
    quiz = await getQuiz(quizId, "preview");
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const images = await signQuizImages([quiz.coverImagePath, ...quiz.questions.map((q) => q.imagePath)]);
  const accent = quizAccent(quiz.category, quiz.accentColor);
  const language = QUIZ_LANGUAGES.find((l) => l.code === quiz.language)?.nativeLabel ?? quiz.language;

  return (
    <div className="space-y-8">
      <Link href="/games/library" className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {" "}{t("Quiz library")}</Link>

      <section data-accent={accent} className="play-tab overflow-hidden rounded-3xl border border-border bg-card">
        <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <QuizCover
            category={quiz.category}
            accent={accent}
            imageUrl={quiz.coverImagePath ? images[quiz.coverImagePath] : null}
            iconSize="lg"
            className="aspect-[16/9] md:aspect-auto md:min-h-[240px]"
          />
          <div className="flex flex-col gap-4 p-5 sm:p-7">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-[var(--pa)]">{t(quiz.categoryLabel)}</span>
                  {quiz.status === "DRAFT" ? <Badge variant="warning">{t("Draft")}</Badge> : null}
                </div>
                <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.01em]">{quiz.title}</h1>
              </div>
              <QuizMenu
                quizId={quiz.id}
                title={quiz.title}
                canEdit={quiz.canEdit}
                canDelete={quiz.canDelete}
                canDuplicate={quiz.canDuplicate}
                canManage={quiz.canManage}
                afterDeleteHref="/games/library"
              />
            </div>
            {quiz.description ? <p className="text-[14.5px] text-muted-foreground">{quiz.description}</p> : null}
            <dl className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <ListOrdered className="size-4" aria-hidden />
                <dt className="sr-only">{t("Questions")}</dt>
                <dd>
                  {quiz.questionCount === 1
                    ? t("{count} question", { count: quiz.questionCount })
                    : t("{count} questions", { count: quiz.questionCount })}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock3 className="size-4" aria-hidden />
                <dt className="sr-only">{t("Estimated duration")}</dt>
                <dd>{formatDuration(quiz.estimatedSeconds, t)}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <Globe2 className="size-4" aria-hidden />
                <dt className="sr-only">{t("Language")}</dt>
                <dd>{language}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <UserRound className="size-4" aria-hidden />
                <dt className="sr-only">{t("Created by")}</dt>
                <dd>{quiz.isMine ? t("You own this quiz") : t("Owned by {name}", { name: quiz.creatorName })}</dd>
              </div>
            </dl>
            <div className="mt-auto flex flex-wrap gap-2 pt-2">
              {quiz.canHost ? <HostGameButton quizId={quiz.id} /> : null}
              {quiz.canEdit ? (
                <Link
                  href={`/games/${quiz.id}/edit`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-card px-3.5 text-sm font-medium hover:bg-muted"
                >
                  <Pencil className="size-4" aria-hidden /> {" "}{t("Edit quiz")}</Link>
              ) : null}
            </div>
            {quiz.status === "DRAFT" ? (
              <p className="text-[13px] text-muted-foreground">
                {quiz.isMine
                  ? t("Drafts are visible only to you and anyone you let edit it. Publish it to host a game.")
                  : t("This draft was shared with you for editing. Publish it to host a game.")}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="questions-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="questions-heading" className="text-[17px] font-semibold">
            {quiz.slideCount === quiz.questionCount ? t("Questions") : t("Slides")}</h2>
          <p className="text-[13px] text-muted-foreground">
            {quiz.includesAnswers ? t("Correct answers are marked. Only people who can edit this quiz see them.") : t("Answers stay hidden until you play.")}
          </p>
        </div>
        {quiz.questions.length ? (
          <ol className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {quiz.questions.map((question, index) => (
              <li key={question.id} className="space-y-2">
                <QuestionPreview
                  question={{ ...question, imageUrl: question.imagePath ? images[question.imagePath] : null }}
                  index={index}
                  total={quiz.questions.length}
                  showCorrect={quiz.includesAnswers}
                  className="max-w-none shadow-none"
                />
                {question.explanation ? (
                  <p className="px-2 text-[12.5px] text-muted-foreground">
                    <span className="font-medium text-foreground">{t("Explanation:")}</span>
                    {question.explanation}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="rounded-2xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">
            {quiz.canPreview
              ? t("This quiz has no questions yet.")
              : t("{name} keeps the questions private until you play.", {
                  name: quiz.creatorName,
                })}
          </p>
        )}
      </section>
    </div>
  );
}
