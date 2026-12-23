import Link from "next/link";
import { Suspense } from "react";
import { FolderSymlink, Trash2 } from "lucide-react";

import { EmptyState } from "@/components/core/empty-state";
import { PageHeader } from "@/components/core/page-header";
import { SharedFilters } from "@/components/shared/filters";
import { OfflineNotice } from "@/components/shared/parts";
import { PostCard } from "@/components/shared/post-card";
import { ShareButton } from "@/components/shared/share-dialog";
import { sharedOr, SharedUnavailable } from "@/components/shared/unavailable";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/lib/authorization/authorization";
import { getT } from "@/lib/i18n/server";
import { listShared, listSharedAudience } from "@/server/queries/shared";
import { requireShared } from "@/server/shared/access";
import { CardSkeletons } from "./loading";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Shared (section)") };
}

type Query = { q?: string; type?: string; category?: string; sort?: string; page?: string };

export default async function SharedPage({ searchParams }: { searchParams: Promise<Query> }) {
  const t = await getT();
  const found = await sharedOr(requireShared());
  if ("message" in found) return <SharedUnavailable message={found.message} back="/" />;
  const canPost = hasPermission(found.data.membership, "shared.post");
  const [query, people] = await Promise.all([searchParams, canPost ? listSharedAudience() : []]);
  return (
    <div className="space-y-6">
      <PageHeader
        title={t("Shared (section)")}
        description={t("Documents, code and links for the whole family.")}
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href="/shared/deleted">
                <Trash2 aria-hidden /> {t("Recently deleted")}
              </Link>
            </Button>
            {canPost ? <ShareButton people={people} /> : null}
          </>
        }
      />
      <OfflineNotice />
      <SharedFilters />
      <Suspense key={JSON.stringify(query)} fallback={<CardSkeletons />}>
        <Posts query={query} canPost={canPost} />
      </Suspense>
    </div>
  );
}

async function Posts({ query, canPost }: { query: Query; canPost: boolean }) {
  const t = await getT();
  const { items, page, hasMore } = await listShared({ ...query, search: query.q });
  const filtered = Boolean(query.q || query.type || query.category);
  const pageLink = (target: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (typeof value === "string" && key !== "page") params.set(key, value);
    if (target > 1) params.set("page", String(target));
    return `/shared${params.size ? `?${params}` : ""}`;
  };
  if (!items.length)
    return (
      <EmptyState
        icon={FolderSymlink}
        title={filtered || page > 1 ? t("Nothing found") : canPost ? t("Share the first document or link") : t("Nothing here yet")}
        description={
          filtered || page > 1
            ? t("Try another search or remove a filter.")
            : t("Recipes, school papers, useful pages: keep them where everyone can find them.")
        }
        action={
          filtered || page > 1 ? (
            <Button variant="outline" asChild>
              <Link href="/shared">{t("Show everything")}</Link>
            </Button>
          ) : undefined
        }
      />
    );
  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
      </ul>
      {page > 1 || hasMore ? (
        <nav aria-label={t("Pages")} className="flex items-center justify-between">
          {page > 1 ? (
            <Button variant="outline" asChild>
              <Link href={pageLink(page - 1)}>{t("Previous")}</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground">{t("Page {number}", { number: page })}</span>
          {hasMore ? (
            <Button variant="outline" asChild>
              <Link href={pageLink(page + 1)}>{t("Next")}</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
