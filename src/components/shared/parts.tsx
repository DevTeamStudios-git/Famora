"use client";

import { useState, useSyncExternalStore } from "react";
import { Code2, FileText, LinkIcon, Play, WifiOff } from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage, initialsOf } from "@/components/ui/avatar";
import { SHARED_FILE_TYPES } from "@/lib/shared/config";
import { markdownPreview } from "@/lib/shared/markdown";
import { formatSize } from "@/lib/shared/text";
import { useLocale, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { SharedCard } from "@/server/queries/shared";

const never = () => () => {};

/** A date in the reader's own language and time zone. */
export function DateLabel({ value, time = false }: { value: string; time?: boolean }) {
  const locale = useLocale();
  const timeZone = useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "UTC");
  const text = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: time ? "short" : undefined,
    timeZone,
  }).format(new Date(value));
  return <time dateTime={value}>{text}</time>;
}

export function AuthorLabel({ author, className }: { author: SharedCard["author"]; className?: string }) {
  const t = useT();
  const name = author?.name ?? t("Former member");
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <Avatar className="size-6">
        <AvatarImage src={author?.avatarUrl ?? undefined} alt="" />
        <AvatarFallback className="text-[10px]">{initialsOf(name)}</AvatarFallback>
      </Avatar>
      <span className="truncate">{name}</span>
    </span>
  );
}

function subscribeOnline(changed: () => void) {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
}
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

/** Offline, following a link would swap the app for the browser's error page. */
export function OfflineLinks({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <div
      className="contents"
      onClickCapture={(event) => {
        if (navigator.onLine || !(event.target as Element).closest?.('a[href^="/"]')) return;
        event.preventDefault();
        toast.error(t("You're offline"), { description: t("Check your connection, then try again.") });
      }}
    >
      {children}
    </div>
  );
}

export function OfflineNotice() {
  const t = useT();
  if (useOnline()) return null;
  return (
    <p role="status" className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
      <WifiOff className="size-4 shrink-0 text-warning" aria-hidden />
      {t("You're offline. Sharing and opening files will work again once you're connected.")}
    </p>
  );
}

/**
 * The 16:9 picture of a post. Everything from a file is shown as text, and
 * anything that can't be shown falls back to a plain tile.
 */
export function PostPreview({ post, large = false }: { post: SharedCard; large?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const [broken, setBroken] = useState(false);
  const type = post.file ? SHARED_FILE_TYPES[post.file.ext] : undefined;
  const box = "relative flex aspect-video w-full overflow-hidden bg-muted";

  if (post.imageUrl && !broken)
    return (
      <div className={box}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed address */}
        <img src={post.imageUrl} alt="" loading="lazy" onError={() => setBroken(true)} className="size-full object-cover" />
        {post.preview.youtubeId ? <PlayMark /> : null}
      </div>
    );
  // Notes show as they read, without their formatting marks.
  const note = post.file?.ext === "md" && post.preview.excerpt ? markdownPreview(post.preview.excerpt) : null;
  if (note ? note.length : post.preview.excerpt)
    return (
      <div className={cn(box, "bg-card")}>
        <pre
          aria-hidden
          className={cn(
            "size-full overflow-hidden p-4 leading-[1.6] text-muted-foreground",
            post.type === "CODE" ? "font-mono text-[11px] whitespace-pre" : "font-sans text-[13px] whitespace-pre-wrap break-words",
          )}
        >
          {note
            ? note.map((line, i) => (
                <span key={i} className={cn("block", line.heading && "font-medium text-foreground")}>
                  {line.text}
                </span>
              ))
            : post.preview.excerpt!.split("\n").slice(0, 8).join("\n")}
        </pre>
        <Label>{type?.label}</Label>
      </div>
    );
  const Icon = post.type === "LINK" ? (post.preview.youtubeId ? Play : LinkIcon) : post.type === "CODE" ? Code2 : FileText;
  return (
    <div className={cn(box, "flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground")}>
      <Icon className={large ? "size-10" : "size-7"} strokeWidth={1.5} aria-hidden />
      <span className="max-w-full truncate text-sm font-medium text-foreground">
        {post.link ? post.link.domain : (type?.label ?? t("File"))}
      </span>
      {post.file ? <span className="text-xs">{formatSize(post.file.size, locale)}</span> : null}
    </div>
  );
}

const Label = ({ children }: { children: React.ReactNode }) => (
  <span className="absolute bottom-2 right-2 rounded-md border bg-card px-1.5 py-0.5 text-[11px] font-medium">{children}</span>
);
const PlayMark = () => (
  <span aria-hidden className="absolute inset-0 m-auto flex size-12 items-center justify-center rounded-full bg-black/65 text-white">
    <Play className="size-5 translate-x-px fill-current" />
  </span>
);
