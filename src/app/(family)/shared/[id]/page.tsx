import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AuthorLabel, DateLabel, OfflineNotice } from "@/components/shared/parts";
import { PostActions, VersionButton } from "@/components/shared/post-actions";
import { Marks } from "@/components/shared/post-card";
import { sharedOr, SharedUnavailable } from "@/components/shared/unavailable";
import { SharedViewer } from "@/components/shared/viewer";
import { KEEP_DAYS, SHARED_CATEGORY_LABELS } from "@/lib/shared/config";
import { formatSize } from "@/lib/shared/text";
import { getLocale, getT } from "@/lib/i18n/server";
import { getShared, listSharedAudience } from "@/server/queries/shared";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Shared (section)") };
}

export default async function SharedPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, locale, found] = await Promise.all([getT(), getLocale(), sharedOr(getShared(id))]);
  if ("message" in found) return <SharedUnavailable message={found.message} back="/shared" />;
  const post = found.data;
  const people = post.can.edit ? await listSharedAudience() : [];
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/shared" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {t("Shared (section)")}
      </Link>
      <OfflineNotice />
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <h1 className="break-words text-[26px] font-medium leading-tight">{post.title}</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <AuthorLabel author={post.author} />
            <DateLabel value={post.createdAt} time />
            <Marks post={post} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PostActions post={post} people={people} />
        </div>
      </header>

      <SharedViewer post={post} />

      {post.description ? <p className="max-w-prose whitespace-pre-line break-words text-[15px]">{post.description}</p> : null}
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
        <Row label={t("Category")}>{t(SHARED_CATEGORY_LABELS[post.category])}</Row>
        {post.tags.length ? (
          <Row label={t("Tags")}>
            <span className="flex flex-wrap gap-1.5">
              {post.tags.map((tag) => (
                <Link key={tag} href={`/shared?q=${encodeURIComponent(tag)}`} className="rounded-md bg-secondary px-2 py-0.5 text-xs hover:bg-secondary/70">
                  {tag}
                </Link>
              ))}
            </span>
          </Row>
        ) : null}
        {post.file ? (
          <Row label={t("File")}>
            <span className="break-all">{post.file.name}</span> · {formatSize(post.file.size, locale)}
          </Row>
        ) : null}
        {post.audience ? <Row label={t("Who can see it")}>{post.audience.map((person) => person.name).join(", ")}</Row> : null}
      </dl>

      {post.versions.length ? (
        <section className="space-y-3 border-t pt-6" aria-labelledby="versions">
          <h2 id="versions" className="text-[15px] font-medium">{t("Earlier versions")}</h2>
          <p className="text-sm text-muted-foreground">{t("Replaced files are kept for {count} days.", { count: KEEP_DAYS })}</p>
          <ul className="divide-y rounded-xl border bg-card">
            {post.versions.map((version) => (
              <li key={version.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  {version.canOpen ? <span className="block truncate">{version.name}</span> : null}
                  <span className="text-muted-foreground">
                    {t("Replaced on")} <DateLabel value={version.replacedAt} time />
                  </span>
                </span>
                {version.canOpen ? <VersionButton postId={post.id} versionId={version.id} name={version.name} /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <>
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0">{children}</dd>
  </>
);
