"use client";

import Link from "next/link";
import { Lock, Pin } from "lucide-react";

import { AuthorLabel, DateLabel, PostPreview } from "@/components/shared/parts";
import { PostMenu } from "@/components/shared/post-menu";
import { useT } from "@/lib/i18n/client";
import type { SharedCard } from "@/server/queries/shared";

export function PostCard({ post }: { post: SharedCard }) {
  return (
    // Not an <article>: compact density adds padding to those.
    <li className="group relative flex flex-col overflow-hidden rounded-2xl border bg-card transition-colors hover:border-foreground/25">
      <div className="border-b">
        <PostPreview key={post.imageUrl} post={post} />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-[15px] font-medium leading-snug">
            {/* The link covers the card; the menu sits above it. */}
            <Link
              href={`/shared/${post.id}`}
              className="line-clamp-2 break-words outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
            >
              {post.title}
            </Link>
          </h2>
          <div className="relative z-10 -mr-1.5 -mt-1">
            <PostMenu post={post} />
          </div>
        </div>
        <LinkLine post={post} />
        <div className="mt-auto flex items-center gap-2 pt-1 text-xs text-muted-foreground">
          <AuthorLabel author={post.author} className="flex-1" />
          <Marks post={post} />
          <DateLabel value={post.createdAt} />
        </div>
      </div>
    </li>
  );
}

export function LinkLine({ post }: { post: SharedCard }) {
  const t = useT();
  if (!post.link) return null;
  return (
    <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <span className="truncate">{post.link.domain}</span>
      {post.link.secure ? null : (
        <span className="shrink-0 rounded-md bg-warning/12 px-1.5 py-0.5 font-medium text-warning">{t("Not secure")}</span>
      )}
    </p>
  );
}

export function Marks({ post }: { post: SharedCard }) {
  const t = useT();
  return (
    <>
      {post.pinned ? <Mark icon={Pin} label={t("Pinned")} /> : null}
      {post.restricted ? <Mark icon={Lock} label={t("Only for chosen people")} /> : null}
    </>
  );
}
const Mark = ({ icon: Icon, label }: { icon: typeof Pin; label: string }) => (
  <span title={label} className="shrink-0">
    <Icon className="size-3.5" aria-hidden />
    <span className="sr-only">{label}</span>
  </span>
);
