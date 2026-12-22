"use client";

import { useState, type ReactNode } from "react";
import { Check, Rotate3d, RotateCcw, Shuffle, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import {
  AVATAR_CATEGORIES,
  AVATAR_FIELDS,
  DEFAULT_AVATAR,
  FIELD_LABELS,
  randomAvatar,
  sameAvatar,
  withChoice,
  type AvatarConfig,
  type AvatarField,
  type AvatarView,
} from "@/lib/games/avatar";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const COLOR_FIELDS: readonly AvatarField[] = ["skin", "hairColor", "topColor"];
/** Fields whose differences only show on the whole character. */
const FULL_FIELDS: readonly AvatarField[] = ["body", "top"];
const HISTORY_LIMIT = 20;

/**
 * The Quizora character builder: a live preview, category tabs, option
 * tiles drawn with the character itself, Randomize and Undo. Every choice
 * goes through `withChoice`, so the character is always a valid combination
 * (the server checks again on save).
 */
export function AvatarEditor({
  initial,
  submitLabel,
  pending,
  allowSave,
  defaultSave = true,
  onSubmit,
  secondary,
  note,
}: {
  initial: AvatarConfig | null;
  submitLabel: string;
  pending?: boolean;
  /** Offer "Save as my avatar" (never in random-name games). */
  allowSave: boolean;
  defaultSave?: boolean;
  onSubmit: (avatar: AvatarConfig, save: boolean) => void;
  /** A secondary action shown beside the main button (Back, Cancel…). */
  secondary?: ReactNode;
  /** A short line under the preview, e.g. why saving is off. */
  note?: string;
}) {
  const t = useT();
  const [avatar, setAvatar] = useState<AvatarConfig>(initial ?? DEFAULT_AVATAR);
  const [history, setHistory] = useState<AvatarConfig[]>([]);
  const [category, setCategory] = useState<string>(AVATAR_CATEGORIES[0].id);
  const [view, setView] = useState<AvatarView>("front");
  const [save, setSave] = useState(allowSave && defaultSave);

  const change = (next: AvatarConfig) => {
    if (sameAvatar(next, avatar)) return;
    setHistory((h) => [...h.slice(-(HISTORY_LIMIT - 1)), avatar]);
    setAvatar(next);
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory((h) => h.slice(0, -1));
    setAvatar(previous);
  };
  const fields = AVATAR_CATEGORIES.find((c) => c.id === category)?.fields ?? [];

  return (
    <div className="grid w-full gap-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-8">
      {/* Preview */}
      <div className="flex flex-col items-center gap-3 md:sticky md:top-4 md:self-start">
        <div className="relative flex w-full max-w-[220px] justify-center rounded-[28px] bg-[var(--play-teal-soft)] px-4 pt-5 pb-3 sm:max-w-[260px] md:max-w-[320px]">
          <div className="quizora-avatar-idle w-[62%] md:w-[72%]">
            <QuizAvatar avatar={avatar} variant="full" view={view} title={t("Your character")} className="h-auto w-full" />
          </div>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setView(view === "front" ? "turned" : "front")}
          >
            <Rotate3d aria-hidden /> {view === "front" ? t("Side view") : t("Front view")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => change(randomAvatar())}>
            <Shuffle aria-hidden /> {t("Randomize")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={undo} disabled={history.length === 0}>
            <Undo2 aria-hidden /> {t("Undo")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => change(initial ?? DEFAULT_AVATAR)}>
            <RotateCcw aria-hidden /> {t("Reset")}
          </Button>
        </div>
        {note ? <p className="max-w-xs text-center text-[12.5px] text-muted-foreground">{note}</p> : null}
      </div>

      {/* Options */}
      <div className="flex min-w-0 flex-col gap-4">
        <div
          role="tablist"
          aria-label={t("Character parts")}
          className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]"
        >
          {AVATAR_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={category === c.id}
              onClick={() => setCategory(c.id)}
              className={cn(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                category === c.id
                  ? "border-[var(--play-teal)] bg-[var(--play-teal)] text-white dark:text-[var(--play-stage)]"
                  : "border-border bg-card hover:bg-muted",
              )}
            >
              {t(c.label)}
            </button>
          ))}
        </div>

        <div role="tabpanel" className="space-y-5">
          {fields.map((field) => (
            <fieldset key={field} className="space-y-2.5">
              <legend className="mb-2.5 text-[13px] font-semibold text-muted-foreground">{t(FIELD_LABELS[field])}</legend>
              {COLOR_FIELDS.includes(field) ? (
                <div className="flex flex-wrap gap-2.5">
                  {AVATAR_FIELDS[field].map((option) => {
                    const selected = avatar[field] === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        aria-label={t(option.label)}
                        title={t(option.label)}
                        onClick={() => change(withChoice(avatar, field, option.id))}
                        className={cn(
                          "flex size-10 items-center justify-center rounded-full border-2 transition-transform hover:scale-105 sm:size-11",
                          selected ? "border-foreground ring-2 ring-[var(--play-teal)] ring-offset-2 ring-offset-background" : "border-black/10 dark:border-white/15",
                        )}
                        style={{ background: (option as { hex?: string }).hex }}
                      >
                        {selected ? <Check className="size-4 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.6)]" aria-hidden /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 min-[420px]:grid-cols-4 sm:grid-cols-5 md:grid-cols-4 lg:grid-cols-5">
                  {AVATAR_FIELDS[field].map((option) => {
                    const selected = avatar[field] === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => change(withChoice(avatar, field, option.id))}
                        className={cn(
                          "flex flex-col items-center gap-1 rounded-2xl border-2 bg-card p-1.5 pb-2 text-[12px] leading-tight transition-colors",
                          selected ? "border-[var(--play-teal)] bg-[var(--play-teal-soft)]" : "border-transparent bg-muted/60 hover:border-border",
                        )}
                      >
                        {FULL_FIELDS.includes(field) ? (
                          <QuizAvatar avatar={withChoice(avatar, field, option.id)} variant="full" className="h-[84px] w-auto" />
                        ) : (
                          <QuizAvatar avatar={withChoice(avatar, field, option.id)} variant="bust" className="h-auto w-full max-w-[72px]" />
                        )}
                        <span className="line-clamp-2 text-center">{t(option.label)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </fieldset>
          ))}
        </div>

        <div className="mt-1 flex flex-col gap-3 border-t border-border pt-4">
          {allowSave ? (
            <label className="flex items-center justify-between gap-4 text-[13.5px]">
              <span>{t("Save as my avatar for future games")}</span>
              <Switch checked={save} onCheckedChange={setSave} />
            </label>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {secondary}
            <Button
              type="button"
              size="lg"
              loading={pending}
              className="bg-[var(--play-coral)] text-white hover:bg-[var(--play-coral)]/90 dark:text-[var(--play-stage)]"
              onClick={() => onSubmit(avatar, allowSave && save)}
            >
              {submitLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
