import { getT } from "@/lib/i18n/server";

export default async function Loading() {
  const t = await getT();
  return (
    <div className="space-y-6" role="status" aria-label={t("Loading workspace")}>
      <div className="space-y-2 border-b border-border pb-6">
        <div className="h-3.5 w-40 animate-pulse rounded bg-muted" />
        <div className="h-7 w-64 animate-pulse rounded-md bg-muted" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="h-40 animate-pulse rounded-2xl bg-muted/70"
          />
        ))}
      </div>
      <span className="sr-only">{t("Loading your workspace…")}</span>
    </div>
  );
}
