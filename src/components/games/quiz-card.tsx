import Link from "next/link";
import { CalendarClock, Clock3, ListOrdered, Repeat2, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { HostGameButton, QuizMenu } from "@/components/games/quiz-actions";
import { QuizCover, quizAccent } from "@/components/games/visuals";
import { formatDuration, formatRelativeDay } from "@/components/games/format";
import type { QuizCard as QuizCardData } from "@/server/queries/games";
import { getT } from "@/lib/i18n/server";

export async function QuizCard({ quiz, imageUrl }: { quiz: QuizCardData; imageUrl?: string | null }) {
  const t = await getT();
  const accent = quizAccent(quiz.category, quiz.accentColor);
  return (
    <article
      data-accent={accent}
      className="play-tab group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-colors hover:border-[var(--pa)]"
    >
      <Link href={`/games/${quiz.id}`} className="block focus-visible:outline-none" tabIndex={-1} aria-hidden>
        <QuizCover category={quiz.category} accent={accent} imageUrl={imageUrl} className="aspect-[16/8]" />
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-medium text-[var(--pa)]">{t(quiz.categoryLabel)}</span>
              {quiz.status === "DRAFT" ? <Badge variant="warning">{t("Draft")}</Badge> : null}
            </div>
            <h3 className="truncate text-[15px] font-semibold leading-snug">
              <Link href={`/games/${quiz.id}`} className="hover:underline focus-visible:underline focus-visible:outline-none">
                {quiz.title}
              </Link>
            </h3>
          </div>
          <QuizMenu
            quizId={quiz.id}
            title={quiz.title}
            canEdit={quiz.canEdit}
            canDelete={quiz.canDelete}
            canDuplicate={quiz.canDuplicate}
            canManage={quiz.canManage}
          />
        </div>
        {quiz.description ? (
          <p className="line-clamp-2 text-[13px] text-muted-foreground">{quiz.description}</p>
        ) : null}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12.5px] text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <ListOrdered className="size-3.5" aria-hidden />
            <dt className="sr-only">{t("Questions")}</dt>
            <dd>
              {quiz.questionCount === 1
                ? t("{count} question", { count: quiz.questionCount })
                : t("{count} questions", { count: quiz.questionCount })}
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <Clock3 className="size-3.5" aria-hidden />
            <dt className="sr-only">{t("Estimated duration")}</dt>
            <dd>{formatDuration(quiz.estimatedSeconds, t)}</dd>
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <UserRound className="size-3.5 shrink-0" aria-hidden />
            <dt className="sr-only">{t("Creator")}</dt>
            <dd className="truncate">{quiz.isMine ? t("You") : quiz.creatorName}</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <Repeat2 className="size-3.5" aria-hidden />
            <dt className="sr-only">{t("Games played")}</dt>
            <dd>
              {quiz.completedSessions === 1
                ? t("{count} game", { count: quiz.completedSessions })
                : t("{count} games", { count: quiz.completedSessions })}
            </dd>
          </div>
          <div className="col-span-2 flex items-center gap-1.5">
            <CalendarClock className="size-3.5" aria-hidden />
            <dt className="sr-only">{t("Last played")}</dt>
            <dd>{quiz.lastPlayedAt ? t("Played {day}", { day: formatRelativeDay(quiz.lastPlayedAt, new Date(), t) }) : t("Not played yet")}</dd>
          </div>
        </dl>
        <div className="mt-auto flex items-center gap-2 pt-1">
          {quiz.canHost ? (
            <HostGameButton quizId={quiz.id} size="sm" className="flex-1">
              {t("Host")}</HostGameButton>
          ) : quiz.canEdit ? (
            <Link
              href={`/games/${quiz.id}/edit`}
              target="_blank"
              rel="noopener"
              className="inline-flex h-8 flex-1 items-center justify-center rounded-md border border-input bg-card px-3 text-[13px] font-medium hover:bg-muted"
            >
              {t("Continue editing")}</Link>
          ) : null}
          <Link
            href={`/games/${quiz.id}`}
            className="inline-flex h-8 items-center justify-center rounded-md px-3 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {t("Preview")}</Link>
        </div>
      </div>
    </article>
  );
}
