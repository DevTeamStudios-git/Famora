// Player-eye preview of one question: what a participant's phone shows.
// Used by the builder and the quiz details page. Correct answers are only
// marked when `showCorrect` is set (people who may edit the quiz).
"use client";

import { Check, Clock3, ListChecks } from "lucide-react";

import { readContent, takesAnswers, type SlideType } from "@/lib/games/builder/slides";
import { OPTION_LABELS } from "@/lib/games/constants";
import { SlideMini, slideLabel } from "@/components/games/editor/slide-meta";
import { OPTION_ACCENTS } from "@/components/games/editor/model";
import { cn } from "@/lib/utils";
import { PinMap } from "@/components/games/live/slides/pin-map";
import { useT } from "@/lib/i18n/client";

export type PreviewQuestion = {
  type: SlideType;
  prompt: string;
  description?: string | null;
  content?: unknown;
  imageUrl?: string | null;
  timeLimitSeconds: number;
  points: number;
  options: { text: string; isCorrect?: boolean }[];
};

/** Slides players don't answer: what they are, and their words or picture. */
function SlideCard({ question, index, total, className }: { question: PreviewQuestion; index: number; total: number; className?: string }) {
  const t = useT();
  return (
    <div className={cn("mx-auto flex w-full max-w-[360px] flex-col gap-3 rounded-[28px] border border-border bg-background p-4", className)}>
      <p className="text-[12px] font-medium text-muted-foreground">
        {t("Slide {number} of {total}", { number: index + 1, total })} · {slideLabel(question.type, t)}
      </p>
      {question.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed Storage URL
        <img src={question.imageUrl} alt="" className="aspect-video w-full rounded-2xl object-cover" />
      ) : (
        <SlideMini type={question.type} className="aspect-video w-full rounded-2xl bg-muted" />
      )}
      {question.prompt ? <p className="text-center text-[17px] font-semibold leading-snug">{question.prompt}</p> : null}
      {question.description ? <p className="text-center text-[13.5px] text-muted-foreground">{question.description}</p> : null}
    </div>
  );
}

export function QuestionPreview(props: Parameters<typeof AnswerPreview>[0]) {
  return takesAnswers(props.question.type) ? <AnswerPreview {...props} /> : <SlideCard {...props} />;
}

function AnswerPreview({
  question,
  index,
  total,
  showCorrect = false,
  className,
}: {
  question: PreviewQuestion;
  index: number;
  total: number;
  showCorrect?: boolean;
  className?: string;
}) {
  const t = useT();
  const multi = question.type === "MULTIPLE_SELECT" || (question.type === "POLL" && readContent("POLL", question.content).multiple);
  // Only whoever may see answers gets a puzzle in its right order.
  const ordered = question.type === "PUZZLE" && showCorrect;
  const map = question.type === "MAP_PIN";
  const pinned = map && showCorrect ? readContent("MAP_PIN", question.content) : null;
  const spot = pinned?.target ? { target: pinned.target, radius: pinned.radius } : null;
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-[360px] flex-col gap-4 rounded-[28px] border border-border bg-background p-4 shadow-[0_18px_40px_-24px_rgb(0_0_0/0.45)]",
        className,
      )}
      aria-label={t("Player preview of question {number}", { number: index + 1 })}
    >
      <div className="flex items-center justify-between text-[12px] text-muted-foreground">
        <span className="font-medium tabular-nums">
          {question.type === "POLL" || question.type === "PUZZLE" ? `${slideLabel(question.type, t)} · ` : ""}
          {t("Slide {number} of {total}", { number: index + 1, total: Math.max(total, index + 1) })}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 tabular-nums">
          <Clock3 className="size-3.5" aria-hidden /> {t("{seconds}s", { seconds: question.timeLimitSeconds })}</span>
      </div>
      {question.imageUrl && !map ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed Storage URL
        <img src={question.imageUrl} alt="" className="aspect-video w-full rounded-2xl object-cover" />
      ) : null}
      <p className={cn("text-center text-[18px] font-semibold leading-snug", !question.prompt && "text-muted-foreground")}>
        {question.prompt || t("Your question appears here")}
      </p>
      {map && question.imageUrl ? (
        <PinMap
          src={question.imageUrl}
          label={question.prompt}
          className="max-h-[300px]"
          circle={spot ? { target: spot.target, radius: spot.radius } : undefined}
          markers={spot ? [{ ...spot.target, kind: "target", label: t("Right spot") }] : []}
        />
      ) : null}
      {map ? <p className="text-center text-[13px] text-muted-foreground">{t("Tap the picture to place your pin.")}</p> : null}
      {multi ? (
        <p className="mx-auto inline-flex items-center gap-1.5 rounded-full bg-[var(--play-blue-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--play-blue)]">
          <ListChecks className="size-3.5" aria-hidden /> {" "}{t("Select all that apply")}</p>
      ) : null}
      <ul className="grid gap-2">
        {question.options.map((option, i) => {
          const correct = showCorrect && option.isCorrect;
          return (
            <li
              key={i}
              data-accent={OPTION_ACCENTS[i]}
              className={cn(
                "flex min-h-12 items-center gap-3 rounded-2xl border-2 bg-[var(--pa-soft)] px-3 py-2",
                correct ? "border-[var(--pa)]" : "border-transparent",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center bg-[var(--pa)] text-[13px] font-semibold text-white dark:text-[#141c29]",
                  multi ? "rounded-md" : "rounded-full",
                )}
                aria-hidden
              >
                {ordered ? i + 1 : OPTION_LABELS[i]}
              </span>
              <span className={cn("flex-1 text-[14.5px] font-medium", !option.text && "text-muted-foreground")}>
                {option.text || t("Answer {label}", { label: OPTION_LABELS[i] })}
              </span>
              {correct ? (
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--pa)]">
                  <Check className="size-4" aria-hidden /> {" "}{t("Correct")}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {multi ? (
        <span className="rounded-xl bg-primary py-2.5 text-center text-[14px] font-medium text-primary-foreground opacity-80" aria-hidden>
          {t("Submit answers")}</span>
      ) : null}
    </div>
  );
}
