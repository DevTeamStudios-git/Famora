"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { REALTIME_CHANNELS } from "@/lib/realtime/channels";
import type { LiveNotifications, NotificationItem } from "@/lib/notifications/settings";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type Read = { id: string } | { conversationId: string } | { all: true };
const NotificationContext = React.createContext<{
  unread: number;
  /** Changes whenever the list did. */
  revision: number;
  read: (which: Read) => Promise<boolean>;
  /** Says that this conversation is open. Returns the function that ends it. */
  view: (conversationId: string) => () => void;
}>({ unread: 0, revision: 0, read: async () => false, view: () => () => {} });
export const useNotifications = () => React.useContext(NotificationContext);

export const safeLink = (link: string | null) => (link?.startsWith("/") && !link.startsWith("//") ? link : null);

/** Keeps the badge live, and shows a short banner for what just happened. */
export function NotificationProvider({
  userId,
  initialUnread,
  children,
}: {
  userId: string;
  initialUnread: number;
  children: React.ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const [unread, setUnread] = React.useState(initialUnread);
  const [revision, setRevision] = React.useState(0);
  const open = React.useRef<string | null>(null);
  // What this tab knows about. Null until the first answer: nothing in it is new.
  const seen = React.useRef<Set<string> | null>(null);
  const turn = React.useRef(0);

  const request = React.useCallback(async (which?: Read) => {
    const mine = ++turn.current;
    try {
      const response = await fetch(
        "/api/notifications",
        which ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(which) } : undefined,
      );
      // A lapsed session answers with the sign-in page.
      if (!response.ok || !response.headers.get("content-type")?.includes("json")) return null;
      const live = (await response.json()) as LiveNotifications;
      if (mine === turn.current) setUnread(live.unread);
      setRevision((current) => current + 1);
      return live;
    } catch {
      return null; // Offline: the next signal or visit catches up.
    }
  }, []);
  const read = React.useCallback(async (which: Read) => Boolean(await request(which)), [request]);

  const banner = React.useCallback(
    (item: NotificationItem) => {
      const link = safeLink(item.link);
      toast(item.title, {
        id: item.conversationId ?? item.id,
        description: item.body ?? undefined,
        position: "top-right",
        duration: 6000,
        action: link
          ? {
              label: t("Open"),
              onClick: () => {
                void read({ id: item.id });
                router.push(link);
              },
            }
          : undefined,
      });
    },
    [read, router, t],
  );

  const refresh = React.useCallback(async () => {
    const live = await request();
    if (!live) return;
    const known = seen.current;
    seen.current = new Set([...(known ?? []), ...live.latest.map((item) => item.id)]);
    if (!known) return;
    const visible = document.visibilityState === "visible";
    const fresh = live.latest.filter((item) => !known.has(item.id));
    if (visible && open.current && fresh.some((item) => item.conversationId === open.current))
      void read({ conversationId: open.current });
    if (!visible) return;
    for (const item of fresh.reverse()) if (item.banner && item.conversationId !== open.current) banner(item);
  }, [banner, read, request]);
  const latest = React.useRef(refresh);
  React.useEffect(() => {
    latest.current = refresh;
  }, [refresh]);

  React.useEffect(() => {
    let disposed = false;
    let timer: number | undefined;
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void latest.current(), 200);
    };
    const back = () => {
      if (document.visibilityState !== "visible") return;
      if (open.current) void read({ conversationId: open.current });
      soon();
    };
    soon();
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", soon);
    let stop = () => {};
    try {
      const supabase = getSupabaseBrowserClient();
      const channel = supabase
        .channel(REALTIME_CHANNELS.notifications(userId), { config: { private: true } })
        .on("broadcast", { event: "change" }, soon);
      stop = () => void supabase.removeChannel(channel);
      void (async () => {
        // Private channels authorize with the signed-in user's JWT.
        const { data } = await supabase.auth.getSession();
        if (disposed) return;
        if (data.session) await supabase.realtime.setAuth(data.session.access_token);
        // After a reconnect, catch up on anything missed meanwhile.
        if (!disposed) channel.subscribe((status) => status === "SUBSCRIBED" && soon());
      })();
    } catch {
      // No Supabase here (e.g. local dev): the badge follows page visits.
    }
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", soon);
      stop();
    };
  }, [userId, read]);

  const view = React.useCallback(
    (conversationId: string) => {
      open.current = conversationId;
      toast.dismiss(conversationId);
      if (document.visibilityState === "visible") void read({ conversationId });
      return () => {
        if (open.current === conversationId) open.current = null;
      };
    },
    [read],
  );

  const value = React.useMemo(() => ({ unread, revision, read, view }), [unread, revision, read, view]);
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

/** The way to the notifications, with how many are unread. */
export function NotificationBell({ size, className }: { size?: number; className?: string }) {
  const t = useT();
  const { unread } = useNotifications();
  const label = unread ? t("Notifications, {count} unread", { count: unread }) : t("Notifications");
  return (
    <Link href="/notifications" className={cn("relative", className)} aria-label={label} title={t("Notifications")}>
      <Bell size={size} aria-hidden />
      {unread ? (
        <span
          aria-hidden
          className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none tabular-nums text-primary-foreground"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
