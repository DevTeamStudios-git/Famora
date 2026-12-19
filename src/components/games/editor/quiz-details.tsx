"use client";

import { useId } from "react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ACCENT_COLORS, QUIZ_LANGUAGES, type AccentColor, type QuizLanguage } from "@/lib/games/constants";
import { translateIssue, type PublishIssue } from "@/lib/validation/games";
import { cn } from "@/lib/utils";
import { FieldLabel, ImageField, Segmented } from "@/components/games/editor/fields";
import type { EditorMeta } from "@/components/games/editor/model";
import { QuizCover, quizAccent } from "@/components/games/visuals";
import { useT } from "@/lib/i18n/client";

export function QuizDetails({
  meta,
  categories,
  issues,
  onChange,
}: {
  meta: EditorMeta;
  categories: { key: string; label: string }[];
  issues: PublishIssue[];
  onChange: (meta: EditorMeta) => void;
}) {
  const t = useT();
  const titleId = useId();
  const descriptionId = useId();
  const categoryId = useId();
  const titleIssue = issues.find((i) => i.field === "title");
  const accent = quizAccent(meta.category, meta.accentColor);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="space-y-5">
        <div className="space-y-2">
          <FieldLabel htmlFor={titleId} hint={`${meta.title.length}/120`}>
            {t("Title")}</FieldLabel>
          <Input
            id={titleId}
            value={meta.title}
            maxLength={120}
            placeholder={t("The Great Family Quiz")}
            onChange={(event) => onChange({ ...meta, title: event.target.value })}
            aria-invalid={!!titleIssue}
            className="h-11 text-[16px] font-medium"
          />
          {titleIssue ? <p className="text-[12.5px] text-warning">{translateIssue(titleIssue, t)}</p> : null}
        </div>
        <div className="space-y-2">
          <FieldLabel htmlFor={descriptionId} hint={t("Optional")}>
            {t("Description")}</FieldLabel>
          <Textarea
            id={descriptionId}
            value={meta.description}
            maxLength={600}
            rows={3}
            placeholder={t("How well do you really know each other?")}
            onChange={(event) => onChange({ ...meta, description: event.target.value })}
            className="resize-none"
          />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <FieldLabel htmlFor={categoryId}>{t("Category")}</FieldLabel>
            <select
              id={categoryId}
              value={meta.category}
              onChange={(event) => onChange({ ...meta, category: event.target.value })}
              className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {t(c.label)}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <FieldLabel hint={t("Content is never translated")}>{t("Quiz language")}</FieldLabel>
            <Segmented
              label={t("Quiz language")}
              size="sm"
              value={meta.language}
              onChange={(language: QuizLanguage) => onChange({ ...meta, language })}
              options={QUIZ_LANGUAGES.map((l) => ({ value: l.code, label: l.nativeLabel }))}
            />
          </div>
        </div>
        <div className="space-y-2">
          <FieldLabel hint={t("Defaults to the category colour")}>{t("Accent colour")}</FieldLabel>
          <div role="radiogroup" aria-label={t("Accent colour")} className="flex flex-wrap gap-2">
            {[null, ...ACCENT_COLORS].map((color) => {
              const checked = meta.accentColor === color;
              return (
                <button
                  key={color ?? "auto"}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-label={color ? t("{color} accent", { color: t(color) }) : t("Category colour")}
                  data-accent={color ?? quizAccent(meta.category, null)}
                  onClick={() => onChange({ ...meta, accentColor: color as AccentColor | null })}
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full border-2 bg-[var(--pa-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    checked ? "border-foreground" : "border-transparent",
                  )}
                >
                  <span className={cn("size-4 rounded-full bg-[var(--pa)]", !color && "ring-2 ring-[var(--pa)] ring-offset-2 ring-offset-[var(--pa-soft)] bg-transparent")} />
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="space-y-4">
        <div className="space-y-2">
          <FieldLabel>{t("Card preview")}</FieldLabel>
          <QuizCover
            category={meta.category}
            accent={accent}
            imageUrl={meta.coverImageUrl}
            className="aspect-[16/8] rounded-xl border border-border"
          />
        </div>
        <ImageField
          label={t("Cover image")}
          imageUrl={meta.coverImageUrl}
          aspect="aspect-[16/8]"
          onChange={(image) => onChange({ ...meta, coverImagePath: image?.path ?? null, coverImageUrl: image?.url ?? null })}
        />
      </div>
    </div>
  );
}
