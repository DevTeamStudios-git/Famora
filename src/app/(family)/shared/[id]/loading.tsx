import { OfflineNotice } from "@/components/shared/parts";
import { Skeleton } from "@/components/ui/skeleton";
import { getT } from "@/lib/i18n/server";

export default async function Loading() {
  const t = await getT();
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <p role="status" className="sr-only">{t("Loading…")}</p>
      <OfflineNotice />
      <Skeleton className="h-5 w-24" />
      <div className="space-y-3">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-5 w-48" />
      </div>
      <Skeleton className="aspect-video rounded-2xl" />
    </div>
  );
}
