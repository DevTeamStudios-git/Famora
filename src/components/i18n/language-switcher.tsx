"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Globe2 } from "lucide-react";
import { LOCALES, type Locale } from "@/lib/i18n/config";
import { useLocale, useT } from "@/lib/i18n/client";
import { setLocale } from "@/server/actions/locale";
import { cn } from "@/lib/utils";
import { selectClass } from "@/components/core/workspace";

export function LanguageSwitcher({
  className,
  compact = false,
  label,
}: {
  className?: string;
  compact?: boolean;
  label?: string;
}) {
  const locale = useLocale();
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function change(next: string) {
    startTransition(async () => {
      const result = await setLocale(next);
      if (result.ok) router.refresh();
    });
  }

  return (
    <label
      className={cn("relative inline-flex items-center gap-2", className)}
    >
      <Globe2
        className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground"
        aria-hidden
      />
      <span className={compact ? "sr-only" : "text-sm font-medium"}>
        {label ?? t("Language")}
      </span>
      <select
        aria-label={t("Language")}
        className={cn(
          selectClass,
          "pl-8",
          compact && "h-8 w-auto max-w-40 text-xs",
        )}
        value={locale}
        disabled={pending}
        onChange={(event) => change(event.target.value)}
      >
        {LOCALES.map((entry) => (
          <option key={entry.code} value={entry.code}>
            {entry.nativeLabel}
          </option>
        ))}
      </select>
    </label>
  );
}

export function LanguageCards({
  value,
  onSelect,
  pending,
}: {
  value: Locale;
  onSelect: (locale: Locale) => void;
  pending?: boolean;
}) {
  const t = useT();
  return (
    <div
      role="radiogroup"
      aria-label={t("App language")}
      className="grid gap-2 sm:grid-cols-2"
    >
      {LOCALES.map((entry) => {
        const active = entry.code === value;
        return (
          <button
            key={entry.code}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={pending}
            onClick={() => onSelect(entry.code)}
            className={cn(
              "flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "border-primary bg-accent font-medium text-accent-foreground"
                : "border-border bg-card hover:bg-secondary",
            )}
          >
            <span>
              <span className="block">{entry.nativeLabel}</span>
              <span className="block text-xs font-normal text-muted-foreground">
                {t(entry.label)}
              </span>
            </span>
            {active ? (
              <span
                aria-hidden
                className="size-2 rounded-full bg-primary"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
