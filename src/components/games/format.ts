// Small, locale-aware formatting helpers for Playroom screens.

import { interpolate } from "@/lib/i18n/translate";
import type { Translator } from "@/lib/i18n/types";

const passthrough: Translator = (key, vars) => interpolate(key, vars);

export function formatDuration(seconds: number, t: Translator = passthrough): string {
  if (seconds <= 0) return t("Under a minute");
  const minutes = Math.max(1, Math.round(seconds / 60));
  return t("~{minutes} min", { minutes });
}

export function formatRelativeDay(iso: string, now = new Date(), t: Translator = passthrough): string {
  const date = new Date(iso);
  const day = (d: Date) => Math.floor(d.getTime() / 86_400_000 - d.getTimezoneOffset() / 1440);
  const diff = day(now) - day(date);
  if (diff <= 0) return t("today");
  if (diff === 1) return t("yesterday");
  if (diff < 7) return t("{days} days ago", { days: diff });
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: diff > 300 ? "numeric" : undefined }).format(date);
}

export function formatPoints(points: number): string {
  return new Intl.NumberFormat().format(points);
}
