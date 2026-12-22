"use client";

import { useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ImagePlus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { uploadQuizImage } from "@/server/actions/games";
import { useT } from "@/lib/i18n/client";

/** Accessible single-choice segmented control (role="radiogroup"). */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className,
  size = "md",
}: {
  label: string;
  value: T | null;
  options: { value: T; label: React.ReactNode; title?: string }[];
  onChange: (value: T) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = options.findIndex((o) => o.value === value);
  const move = (delta: number) => {
    const next = (Math.max(0, index) + delta + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex flex-wrap gap-1.5", className)}
      onKeyDown={(event) => {
        const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (delta) {
          event.preventDefault();
          move(delta);
        }
      }}
    >
      {options.map((option, i) => {
        const checked = option.value === value;
        return (
          <button
            key={String(option.value)}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            title={option.title}
            tabIndex={checked || (index < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              size === "sm" ? "h-8 px-2.5 text-[12.5px]" : "h-9 px-3 text-[13px]",
              checked
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function FieldLabel({ htmlFor, children, hint }: { htmlFor?: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <label htmlFor={htmlFor} className="text-[13px] font-medium">
        {children}
      </label>
      {hint ? <span className="text-[12px] text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** Upload / replace / remove an image stored in the family's quiz folder. */
export function ImageField({
  label,
  imageUrl,
  onChange,
  aspect = "aspect-video",
  fit = "cover",
}: {
  label: string;
  imageUrl: string | null;
  onChange: (value: { path: string; url: string } | null) => void;
  aspect?: string;
  /** "contain" shows the whole picture. */
  fit?: "cover" | "contain";
}) {
  const t = useT();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const upload = (file: File) =>
    start(async () => {
      const form = new FormData();
      form.set("file", file);
      const result = await uploadQuizImage(form);
      if (!result.ok) return void toast.error(t(result.error));
      onChange(result.data);
    });
  return (
    <div className="space-y-2">
      <FieldLabel htmlFor={id} hint={t("Optional · up to 4 MB")}>
        {label}
      </FieldLabel>
      <input
        id={id}
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload(file);
          event.target.value = "";
        }}
      />
      {imageUrl ? (
        <div className="space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- signed Storage URL */}
          <img src={imageUrl} alt="" className={cn("w-full rounded-xl border border-border bg-muted", fit === "contain" ? "object-contain" : "object-cover", aspect)} />
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" loading={pending} onClick={() => input.current?.click()}>
              {t("Replace")}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
              <Trash2 aria-hidden /> {" "}{t("Remove")}</Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={pending}
          className={cn(
            "flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-input bg-muted/40 text-[13px] text-muted-foreground transition-colors hover:bg-muted disabled:opacity-60",
            aspect,
          )}
        >
          <ImagePlus className="size-5" aria-hidden />
          {pending ? t("Uploading…") : t("Add an image")}
        </button>
      )}
    </div>
  );
}

/** Number input that only commits (clamped) on blur or Enter, so typing is never fought. */
export function NumberField({
  value,
  min,
  max,
  step,
  onCommit,
  className,
  ...props
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (value: number) => void;
  className?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "min" | "max" | "step">) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  const commit = () => {
    const parsed = Math.round(Number(draft));
    const next = Number.isFinite(parsed) && draft.trim() !== "" ? Math.min(max, Math.max(min, parsed)) : value;
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <Input
      {...props}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      value={focused ? draft : String(value)}
      onFocus={() => {
        setDraft(String(value));
        setFocused(true);
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        }
      }}
      className={className}
    />
  );
}
