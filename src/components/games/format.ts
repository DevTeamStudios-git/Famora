// Small, locale-aware formatting helpers for Playroom screens.

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return "Under a minute";
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `~${minutes} min`;
}

export function formatRelativeDay(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const day = (d: Date) => Math.floor(d.getTime() / 86_400_000 - d.getTimezoneOffset() / 1440);
  const diff = day(now) - day(date);
  if (diff <= 0) return "today";
  if (diff === 1) return "yesterday";
  if (diff < 7) return `${diff} days ago`;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: diff > 300 ? "numeric" : undefined }).format(date);
}

export function formatPoints(points: number): string {
  return new Intl.NumberFormat().format(points);
}
