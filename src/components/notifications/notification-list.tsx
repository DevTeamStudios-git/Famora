"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AtSign, Bell, CalendarDays, Check, FileText, Gamepad2, ListChecks, Megaphone, MessageSquare, Reply, ShieldAlert, SmilePlus, Vote } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/core/empty-state";
import { safeLink, useNotifications } from "@/components/notifications/notification-provider";
import type { NotificationItem } from "@/lib/notifications/settings";
import { useLocale, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const ICONS: Record<string, typeof Bell> = {
  NEW_DM: MessageSquare,
  NEW_FAMILY_MESSAGE: MessageSquare,
  MENTION: AtSign,
  REPLY: Reply,
  REACTION: SmilePlus,
  EVENT_CREATED: CalendarDays,
  EVENT_MODIFIED: CalendarDays,
  TASK_ASSIGNED: ListChecks,
  ANNOUNCEMENT_PUBLISHED: Megaphone,
  POLL_CREATED: Vote,
  FILE_UPLOADED: FileText,
  NOTEBOOK_ACTIVITY: FileText,
  SHARED_POST_CREATED: FileText,
  SECURITY_ALERT: ShieldAlert,
};

export function NotificationList({ items }: { items: NotificationItem[] }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { revision, read } = useNotifications();
  const first = React.useRef(revision);
  React.useEffect(() => {
    if (first.current !== revision) router.refresh();
    first.current = revision;
  }, [revision, router]);
  const mark = async (which: Parameters<typeof read>[0]) => {
    if (!(await read(which))) toast.error(t("Could not save. Please try again."));
  };
  const count = (item: NotificationItem) =>
    item.count < 2
      ? null
      : item.type === "REACTION"
        ? t("{count} reactions", { count: item.count })
        : t("{count} messages", { count: item.count });

  if (!items.length)
    return <EmptyState icon={Bell} title={t("You’re all caught up.")} description={t("Messages, events and other family news will appear here.")} />;
  return (
    <div className="max-w-2xl space-y-3">
      {items.some((item) => !item.readAt) ? (
        <Button variant="outline" size="sm" onClick={() => void mark({ all: true })}>
          {t("Mark all as read")}
        </Button>
      ) : null}
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border bg-card">
        {items.map((item) => {
          const Icon = item.type.startsWith("GAME_") ? Gamepad2 : (ICONS[item.type] ?? Bell);
          const link = safeLink(item.link);
          const many = count(item);
          const text = (
            <>
              <span className={cn("block break-words text-sm", item.readAt ? "" : "font-semibold")}>
                {item.readAt ? null : <span className="sr-only">{t("Unread")}: </span>}
                {item.title}
              </span>
              {item.body ? <span className="mt-0.5 line-clamp-2 break-words text-sm text-muted-foreground">{item.body}</span> : null}
              <span className="mt-1 block text-xs text-muted-foreground" suppressHydrationWarning>
                {[many, new Date(item.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })].filter(Boolean).join(" · ")}
              </span>
            </>
          );
          return (
            <li key={item.id} className={cn("flex items-start gap-3 px-4 py-3", !item.readAt && "bg-accent/50")}>
              <Icon className={cn("mt-0.5 size-5 shrink-0", item.readAt ? "text-muted-foreground" : "text-primary")} aria-hidden />
              {link ? (
                <Link
                  href={link}
                  className="min-w-0 flex-1 rounded-md outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    if (!item.readAt) void read({ id: item.id });
                  }}
                >
                  {text}
                </Link>
              ) : (
                <div className="min-w-0 flex-1">{text}</div>
              )}
              {item.readAt ? null : (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${t("Mark as read")}: ${item.title}`}
                  title={t("Mark as read")}
                  onClick={() => void mark({ id: item.id })}
                >
                  <Check className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
