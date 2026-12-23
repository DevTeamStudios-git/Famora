import Link from "next/link";
import { ArrowLeft, Trash2 } from "lucide-react";

import { EmptyState } from "@/components/core/empty-state";
import { PageHeader } from "@/components/core/page-header";
import { DateLabel } from "@/components/shared/parts";
import { RestoreButton } from "@/components/shared/post-actions";
import { sharedOr, SharedUnavailable } from "@/components/shared/unavailable";
import { getT } from "@/lib/i18n/server";
import { KEEP_DAYS } from "@/lib/shared/config";
import { listDeletedShared } from "@/server/queries/shared";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Recently deleted") };
}

export default async function DeletedPage() {
  const t = await getT();
  const found = await sharedOr(listDeletedShared());
  if ("message" in found) return <SharedUnavailable message={found.message} back="/" />;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/shared" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {t("Shared (section)")}
      </Link>
      <PageHeader
        title={t("Recently deleted")}
        description={t("Deleted posts can be restored for {count} days.", { count: KEEP_DAYS })}
      />
      {found.data.length ? (
        <ul className="divide-y rounded-2xl border bg-card">
          {found.data.map((post) => (
            <li key={post.id} className="flex items-center gap-4 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{post.title}</p>
                <p className="text-xs text-muted-foreground">
                  {post.byAdministrator ? t("Removed by a family administrator") : t("Deleted by its author")}
                  {" · "}
                  <DateLabel value={post.deletedAt} />
                </p>
              </div>
              {post.canRestore ? <RestoreButton id={post.id} title={post.title} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={Trash2} title={t("Nothing here")} description={t("Posts you delete will wait here before they are gone for good.")} />
      )}
    </div>
  );
}
