import { OfflineNotice } from "@/components/shared/parts";
import { Skeleton } from "@/components/ui/skeleton";
import { getT } from "@/lib/i18n/server";

export default async function Loading() {
  const t = await getT();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <p role="status" className="sr-only">{t("Loading…")}</p>
      <OfflineNotice />
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-8 w-56" />
      <div className="divide-y rounded-2xl border bg-card">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-2 px-4 py-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}
