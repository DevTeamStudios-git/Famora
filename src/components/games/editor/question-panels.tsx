"use client";

import { useId } from "react";
import { Check, Copy, Plus, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_OPTIONS,
  MAX_POINTS,
  MAX_TIME_LIMIT_SECONDS,
  MIN_TIME_LIMIT_SECONDS,
  OPTION_LABELS,
  TIMER_PRESETS,
  type QuestionType,
} from "@/lib/games/constants";
import { translateIssue, type PublishIssue } from "@/lib/validation/games";
import { cn } from "@/lib/utils";
import { FieldLabel, ImageField, NumberField, Segmented } from "@/components/games/editor/fields";
import { OPTION_ACCENTS, newKey, type EditorQuestion } from "@/components/games/editor/model";
import { SLIDE_ICONS, slideLabel } from "@/components/games/editor/slide-meta";
import { SlideOptions, TextField } from "@/components/games/editor/slide-panels";
import { CONTENT_LIMITS, SLIDE_TYPES, isScored, takesAnswers, type SlideType } from "@/lib/games/builder/slides";
import { useT } from "@/lib/i18n/client";

/** Center pane: question text and answers. */
export function QuestionContent({
  question,
  index,
  issues,
  onChange,
}: {
  question: EditorQuestion;
  index: number;
  issues: PublishIssue[];
  onChange: (next: EditorQuestion) => void;
}) {
  const t = useT();
  const promptId = useId();
  const multi = question.type === "MULTIPLE_SELECT";
  const fixed = question.type === "TRUE_FALSE";
  const setOption = (i: number, patch: Partial<EditorQuestion["options"][number]>) =>
    onChange({ ...question, options: question.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  const markCorrect = (i: number) =>
    onChange({
      ...question,
      options: question.options.map((o, j) =>
        multi ? (j === i ? { ...o, isCorrect: !o.isCorrect } : o) : { ...o, isCorrect: j === i },
      ),
    });
  const issueFor = (field: PublishIssue["field"]) => issues.find((i) => i.field === field);

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <FieldLabel htmlFor={promptId} hint={`${question.prompt.length}/500`}>
          {t("Question {number}", { number: index + 1 })}
        </FieldLabel>
        <Textarea
          id={promptId}
          value={question.prompt}
          maxLength={500}
          rows={3}
          placeholder={t("Which place would we visit for a perfect weekend?")}
          onChange={(event) => onChange({ ...question, prompt: event.target.value })}
          aria-invalid={!!issueFor("prompt")}
          className="resize-none text-[16px] font-medium"
        />
        {issueFor("prompt") ? (
          <p className="text-[12.5px] text-warning">{translateIssue(issueFor("prompt")!, t)}</p>
        ) : null}
      </div>

      <TextField
        label={t("Description")}
        hint={t("Optional")}
        value={question.description}
        max={CONTENT_LIMITS.description}
        onChange={(description) => onChange({ ...question, description })}
      />

      <fieldset className="space-y-2">
        <legend className="flex w-full items-baseline justify-between gap-2 text-[13px] font-medium">
          <span>{t("Answers")}</span>
          <span className="text-[12px] font-normal text-muted-foreground">
            {multi ? t("Mark every correct answer") : t("Mark the one correct answer")}
          </span>
        </legend>
        <ul className="space-y-2">
          {question.options.map((option, i) => (
            <li
              key={option.key}
              data-accent={OPTION_ACCENTS[i]}
              className={cn(
                "flex items-center gap-2 rounded-xl border-2 bg-[var(--pa-soft)] p-1.5 pl-2",
                option.isCorrect ? "border-[var(--pa)]" : "border-transparent",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center bg-[var(--pa)] text-[13px] font-semibold text-white dark:text-[#141c29]",
                  multi ? "rounded-md" : "rounded-full",
                )}
                aria-hidden
              >
                {OPTION_LABELS[i]}
              </span>
              <Input
                value={option.text}
                maxLength={200}
                readOnly={fixed}
                placeholder={t("Answer {label}", { label: OPTION_LABELS[i] })}
                aria-label={t("Answer {label}", { label: OPTION_LABELS[i] })}
                onChange={(event) => setOption(i, { text: event.target.value })}
                className="h-10 flex-1 border-transparent bg-card text-[14px]"
              />
              <button
                type="button"
                role={multi ? "checkbox" : "radio"}
                aria-checked={option.isCorrect}
                aria-label={t("Answer {label} is correct", { label: OPTION_LABELS[i] })}
                onClick={() => markCorrect(i)}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium transition-colors",
                  option.isCorrect
                    ? "bg-[var(--pa)] text-white dark:text-[#141c29]"
                    : "bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <Check className="size-4" aria-hidden />
                <span className="max-sm:sr-only">{option.isCorrect ? t("Correct") : t("Mark correct")}</span>
              </button>
              {!fixed && question.options.length > 2 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="iconSm"
                  aria-label={t("Remove answer {label}", { label: OPTION_LABELS[i] })}
                  onClick={() => onChange({ ...question, options: question.options.filter((_, j) => j !== i) })}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {!fixed && question.options.length < MAX_OPTIONS ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              onChange({ ...question, options: [...question.options, { key: newKey(), text: "", isCorrect: false }] })
            }
          >
            <Plus aria-hidden /> {" "}{t("Add answer")}</Button>
        ) : null}
        {issueFor("options") || issueFor("correct") ? (
          <ul className="space-y-0.5 text-[12.5px] text-warning">
            {issues
              .filter((i) => i.field === "options" || i.field === "correct")
              .map((i) => (
                <li key={i.messageKey ?? i.message}>{translateIssue(i, t)}</li>
              ))}
          </ul>
        ) : null}
      </fieldset>
    </div>
  );
}

const POINT_PRESETS = [0, 500, 1000, 2000];

/** Right pane: type, timer, points, image and explanation. */
export function QuestionSettings({
  question,
  onChange,
  onTypeChange,
  onDuplicate,
  onDelete,
  canDelete,
  allowMultipleSelect,
}: {
  question: EditorQuestion;
  onChange: (next: EditorQuestion) => void;
  onTypeChange: (type: SlideType) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  canDelete: boolean;
  allowMultipleSelect: boolean;
}) {
  const t = useT();
  const explanationId = useId();
  const customTimer = !(TIMER_PRESETS as readonly number[]).includes(question.timeLimitSeconds);
  const customPoints = !POINT_PRESETS.includes(question.points);
  return (
    <div className="space-y-6">
      {takesAnswers(question.type) ? (
        <div className="space-y-2">
          <FieldLabel>{t("Question type")}</FieldLabel>
          <Segmented
            label={t("Question type")}
            value={question.type}
            onChange={onTypeChange}
            size="sm"
            options={SLIDE_TYPES.filter((type) => takesAnswers(type) && (allowMultipleSelect || type !== "MULTIPLE_SELECT" || question.type === type)).map((type) => {
              const Icon = SLIDE_ICONS[type];
              return { value: type, label: <><Icon className="size-3.5" aria-hidden /> {slideLabel(type, t)}</> };
            })}
          />
        </div>
      ) : null}

      <SlideOptions question={question} onChange={onChange} />

      {takesAnswers(question.type) ? (
      <div className="space-y-2">
        <FieldLabel hint={`${MIN_TIME_LIMIT_SECONDS}–${MAX_TIME_LIMIT_SECONDS} s`}>{t("Time limit")}</FieldLabel>
        <Segmented
          label={t("Time limit")}
          size="sm"
          value={customTimer ? null : question.timeLimitSeconds}
          onChange={(value) => onChange({ ...question, timeLimitSeconds: value })}
          options={TIMER_PRESETS.map((s) => ({ value: s, label: `${s}s` }))}
        />
        <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          {t("Custom")}{" "}<NumberField
            min={MIN_TIME_LIMIT_SECONDS}
            max={MAX_TIME_LIMIT_SECONDS}
            value={question.timeLimitSeconds}
            onCommit={(timeLimitSeconds) => onChange({ ...question, timeLimitSeconds })}
            className={cn("h-8 w-20", customTimer && "border-primary")}
            aria-label={t("Custom time limit in seconds")}
          />
          {t("seconds")}</label>
      </div>

      ) : null}

      {isScored(question.type) ? (
      <div className="space-y-2">
        <FieldLabel hint={`0–${MAX_POINTS}`}>{t("Points")}</FieldLabel>
        <Segmented
          label={t("Points")}
          size="sm"
          value={customPoints ? null : question.points}
          onChange={(value) => onChange({ ...question, points: value })}
          options={POINT_PRESETS.map((p) => ({ value: p, label: p === 0 ? t("No points") : p.toLocaleString() }))}
        />
        <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          {t("Custom")}{" "}<NumberField
            min={0}
            max={MAX_POINTS}
            step={50}
            value={question.points}
            onCommit={(points) => onChange({ ...question, points })}
            className={cn("h-8 w-24", customPoints && "border-primary")}
            aria-label={t("Custom points")}
          />
        </label>
      </div>

      ) : null}

      {takesAnswers(question.type) && question.type !== "MAP_PIN" ? (
      <ImageField
        label={t("Question image")}
        imageUrl={question.imageUrl}
        onChange={(image) => onChange({ ...question, imagePath: image?.path ?? null, imageUrl: image?.url ?? null })}
      />

      ) : null}

      {isScored(question.type) ? (
      <div className="space-y-2">
        <FieldLabel htmlFor={explanationId} hint={t("Shown after the reveal")}>
          {t("Explanation")}</FieldLabel>
        <Textarea
          id={explanationId}
          value={question.explanation}
          maxLength={1000}
          rows={3}
          placeholder={t("Saturn has the most confirmed moons.")}
          onChange={(event) => onChange({ ...question, explanation: event.target.value })}
          className="resize-none"
        />
      </div>

      ) : null}

      <div className="flex gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" size="sm" onClick={onDuplicate} disabled={question.type === "LEADERBOARD"}>
          <Copy aria-hidden /> {" "}{t("Duplicate")}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDelete} disabled={!canDelete} className="text-destructive hover:text-destructive">
          <Trash2 aria-hidden /> {" "}{t("Delete")}</Button>
      </div>
    </div>
  );
}
