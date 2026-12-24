"use client";

import * as React from "react";
import {
  WifiOff,
  MessageSquare,
  Pin,
  PinOff,
  ChevronRight,
} from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  REALTIME_CHANNELS,
  REALTIME_POSTGRES_TABLES,
} from "@/lib/realtime/channels";
import type { TypingPayload } from "@/lib/realtime/channels";
import { EmptyState } from "@/components/core/empty-state";
import { MessageItem } from "@/components/chat/message-item";
import { MessageComposer } from "@/components/chat/message-composer";
import { draftKey } from "@/components/chat/use-draft";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/server/queries/chat";
import {
  editFamilyMessage,
  deleteFamilyMessage,
  toggleMessageReaction,
  togglePinMessage,
  toggleSaveMessage,
  fetchFamilyMessage,
  fetchRecentMessages,
  fetchPinnedMessages,
} from "@/server/actions/chat";
import { finalizeChatMessage } from "@/server/actions/attachments";
import type { ComposerSendPayload } from "@/components/chat/message-composer";
import { toast } from "sonner";
import { useNotifications } from "@/components/notifications/notification-provider";
import type { Mentionable } from "@/lib/chat/mentions";
import { useT } from "@/lib/i18n/client";

type ChatRoomProps = {
  enterToSend?: boolean;
  shareTyping?: boolean;
  familyId: string;
  conversationId: string;
  /** "dm" for direct and group conversations (own realtime topic, explicit send target). */
  kind?: "family" | "dm";
  /** Overrides the room's outer size classes (e.g. inside the DM split view). */
  className?: string;
  viewer: { memberId: string; displayName: string };
  /** Who can be named with @. */
  people: Mentionable[];
  /** The message a notification led to. */
  focus?: string | null;
  initialMessages: ChatMessage[];
  permissions: {
    canSend: boolean;
    canEditOwn: boolean;
    canReact: boolean;
    canDeleteAny: boolean;
    canPin: boolean;
  };
};

const TYPING_EXPIRY_MS = 7000;
const TYPING_HEARTBEAT_MS = 3000;

export function ChatRoom({
  enterToSend = true,
  shareTyping = true,
  familyId,
  conversationId,
  kind = "family",
  className,
  viewer,
  people,
  focus = null,
  initialMessages,
  permissions,
}: ChatRoomProps) {
  const t = useT();
  const { view } = useNotifications();
  React.useEffect(() => view(conversationId), [view, conversationId]);
  const [messages, setMessages] =
    React.useState<ChatMessage[]>(initialMessages);
  const [replyingTo, setReplyingTo] = React.useState<ChatMessage | null>(null);
  const [connected, setConnected] = React.useState(true);
  const [typers, setTypers] = React.useState<Record<string, string>>({});
  const [pinned, setPinned] = React.useState<ChatMessage[]>([]);
  const [pinnedOpen, setPinnedOpen] = React.useState(false);
  const bottomRef = React.useRef<HTMLDivElement>(null);
  const isNearBottomRef = React.useRef(true);
  const messagesRef = React.useRef<ChatMessage[]>(initialMessages);
  const channelRef = React.useRef<ReturnType<
    ReturnType<typeof getSupabaseBrowserClient>["channel"]
  > | null>(null);
  const typingTimersRef = React.useRef(new Map<string, number>());
  const typingHeartbeatRef = React.useRef<number | null>(null);
  const amTypingRef = React.useRef(false);
  const focusRef = React.useRef(focus);

  React.useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  React.useEffect(() => {
    let active = true;
    void fetchPinnedMessages(conversationId).then((pinned) => {
      if (active) setPinned(pinned);
    });
    return () => {
      active = false;
    };
  }, [conversationId]);

  function upsertMessage(next: ChatMessage) {
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === next.id);
      if (idx === -1)
        return [...prev, next].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        );
      const copy = [...prev];
      copy[idx] = next;
      return copy;
    });
  }

  function clearTypingTimers() {
    for (const timer of typingTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    typingTimersRef.current.clear();
  }

  function setTyping(memberId: string, displayName: string) {
    const existing = typingTimersRef.current.get(memberId);
    if (existing !== undefined) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      typingTimersRef.current.delete(memberId);
      setTypers((prev) => {
        if (!(memberId in prev)) return prev;
        const copy = { ...prev };
        delete copy[memberId];
        return copy;
      });
    }, TYPING_EXPIRY_MS);
    typingTimersRef.current.set(memberId, timer);
    setTypers((prev) =>
      prev[memberId] === displayName
        ? prev
        : { ...prev, [memberId]: displayName },
    );
  }

  function clearTyping(memberId: string) {
    const timer = typingTimersRef.current.get(memberId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      typingTimersRef.current.delete(memberId);
    }
    setTypers((prev) => {
      if (!(memberId in prev)) return prev;
      const copy = { ...prev };
      delete copy[memberId];
      return copy;
    });
  }

  const sendTyping = React.useCallback(
    (isTyping: boolean) => {
      if (!shareTyping) return;
      const payload: TypingPayload = {
        conversationId,
        memberId: viewer.memberId,
        displayName: viewer.displayName,
        isTyping,
      };
      channelRef.current?.send({ type: "broadcast", event: "typing", payload });
    },
    [conversationId, viewer.memberId, viewer.displayName, shareTyping],
  );

  // Re-broadcast "typing" on a heartbeat so the banner never lapses while the
  // person is still typing; recipients expire stale indicators on their side.
  const broadcastTyping = React.useCallback(
    (isTyping: boolean) => {
      amTypingRef.current = isTyping;
      if (isTyping) {
        sendTyping(true);
        if (typingHeartbeatRef.current === null) {
          typingHeartbeatRef.current = window.setInterval(() => {
            if (amTypingRef.current) sendTyping(true);
          }, TYPING_HEARTBEAT_MS);
        }
      } else {
        if (typingHeartbeatRef.current !== null) {
          window.clearInterval(typingHeartbeatRef.current);
          typingHeartbeatRef.current = null;
        }
        sendTyping(false);
      }
    },
    [sendTyping],
  );

  React.useEffect(() => {
    return () => {
      if (typingHeartbeatRef.current !== null) {
        window.clearInterval(typingHeartbeatRef.current);
        typingHeartbeatRef.current = null;
      }
    };
  }, []);

  // Reactions and pins live in child tables, so a change never touches the
  // `messages` row. When such a row changes, refetch the affected message if
  // it is still on screen so reactions/pins update without a manual refresh.
  // Reactions and pins live in child tables, so a change never touches the
  // `messages` row. When such a row changes, refetch the affected message if
  // it is still on screen so reactions/pins update without a manual refresh.
  React.useEffect(() => {
    let active = true;
    let channel: ReturnType<
      ReturnType<typeof getSupabaseBrowserClient>["channel"]
    > | null = null;

    function refetchIfVisible(messageId: string | undefined) {
      if (!messageId || !active) return;
      if (!messagesRef.current.some((m) => m.id === messageId)) return;
      void fetchFamilyMessage(messageId).then((msg) => {
        if (msg && active) upsertMessage(msg);
      });
    }

    function refreshPinned() {
      if (!active) return;
      void fetchPinnedMessages(conversationId).then((pinned) => {
        if (active) setPinned(pinned);
      });
    }

    // Reactions/pins: INSERT events carry the message id directly; DELETE
    // events carry only the child row's id, so a single-message refetch is
    // impossible (Realtime caps DELETE payloads to the primary key regardless
    // of replica identity). Reconcile the whole conversation.
    function refreshFromSideEffect(payload: {
      new?: { id?: string; messageId?: string };
      old?: { id?: string; messageId?: string };
    }) {
      if (!active) return;
      const viaMessageId = payload.new?.messageId ?? payload.old?.messageId;
      if (viaMessageId) {
        refetchIfVisible(viaMessageId);
        refreshPinned();
        return;
      }
      void fetchRecentMessages(conversationId, focusRef.current).then((fresh) => {
        if (fresh && active) setMessages(fresh);
      });
      refreshPinned();
    }

    try {
      const supabase = getSupabaseBrowserClient();
      channel = supabase
        .channel(
          kind === "dm"
            ? REALTIME_CHANNELS.dm(conversationId)
            : REALTIME_CHANNELS.familyChat(familyId),
          {
          config: { private: true },
        })
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: REALTIME_POSTGRES_TABLES.messages,
            filter: `conversationId=eq.${conversationId}`,
          },
          (payload: { new?: { id?: string } }) => {
            const id = payload.new?.id;
            if (!id || !active) return;
            void fetchFamilyMessage(id).then((msg) => {
              if (msg && active) upsertMessage(msg);
            });
          },
        )
        .on("broadcast", { event: "typing" }, ({ payload }) => {
          if (!active) return;
          const typing = payload as TypingPayload;
          if (!typing || typing.memberId === viewer.memberId) return;
          if (typing.isTyping) setTyping(typing.memberId, typing.displayName);
          else clearTyping(typing.memberId);
        })
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: REALTIME_POSTGRES_TABLES.messageReactions,
          },
          (payload: {
            new?: { id?: string; messageId?: string };
            old?: { id?: string; messageId?: string };
          }) => {
            refreshFromSideEffect(payload);
          },
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: REALTIME_POSTGRES_TABLES.pinnedMessages,
          },
          (payload: {
            new?: { id?: string; messageId?: string };
            old?: { id?: string; messageId?: string };
          }) => {
            refreshFromSideEffect(payload);
          },
        )
        .subscribe((status: string) => {
          if (!active) return;
          channelRef.current = channel;
          setConnected(status === "SUBSCRIBED");
          if (status === "SUBSCRIBED") {
            // Resync the full page on (re)connect so anything missed while the
            // channel was reconnecting is reconciled without a manual refresh.
            void fetchRecentMessages(conversationId, focusRef.current).then((fresh) => {
              if (fresh && active) setMessages(fresh);
            });
            refreshPinned();
          }
        });
    } catch {
      // Supabase isn't configured in this environment (e.g. local dev without
      // env vars) — the page still works, just without live updates. Defer
      // the state update out of the synchronous effect body per
      // react-hooks/set-state-in-effect.
      queueMicrotask(() => {
        if (active) setConnected(false);
      });
    }

    return () => {
      active = false;
      clearTypingTimers();
      if (channel) void getSupabaseBrowserClient().removeChannel(channel);
      channelRef.current = null;
    };
  }, [familyId, conversationId, kind, viewer.memberId]);

  // Opened from a notification: go to its message, once it is there.
  const arrived = React.useRef<string | null>(null);
  const [marked, setMarked] = React.useState<string | null>(null);
  React.useEffect(() => {
    focusRef.current = focus;
    if (!focus || arrived.current === focus) return;
    if (!messages.some((message) => message.id === focus)) {
      // Asked for while the room was already open.
      if (initialMessages.some((message) => message.id === focus)) queueMicrotask(() => setMessages(initialMessages));
      return;
    }
    arrived.current = focus;
    isNearBottomRef.current = false;
    document.getElementById(`message-${focus}`)?.scrollIntoView({ block: "center" });
    queueMicrotask(() => setMarked(focus));
    const timer = window.setTimeout(() => setMarked(null), 4000);
    return () => window.clearTimeout(timer);
  }, [focus, messages, initialMessages]);

  React.useEffect(() => {
    if (isNearBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length]);

  function handleScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    isNearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  async function handleSend(payload: ComposerSendPayload) {
    const result = await finalizeChatMessage({
      body: payload.body,
      conversationId: kind === "dm" ? conversationId : null,
      replyToId: replyingTo?.id ?? null,
      attachments: payload.attachments,
      voice: payload.voice,
    });
    if (!result.ok) {
      toast.error(t(result.error));
      throw new Error(result.error);
    }
    upsertMessage(result.data);
    setReplyingTo(null);
  }

  async function handleEdit(messageId: string, body: string) {
    const result = await editFamilyMessage(messageId, body);
    if (!result.ok) {
      toast.error(t(result.error));
      return;
    }
    const fresh = await fetchFamilyMessage(messageId);
    if (fresh) upsertMessage(fresh);
  }

  async function handleDelete(messageId: string) {
    const result = await deleteFamilyMessage(messageId);
    if (!result.ok) {
      toast.error(t(result.error));
      return;
    }
    const fresh = await fetchFamilyMessage(messageId);
    if (fresh) upsertMessage(fresh);
  }

  async function handleReact(messageId: string, emoji: string) {
    const result = await toggleMessageReaction(messageId, emoji);
    if (!result.ok) {
      toast.error(t(result.error));
      return;
    }
    const fresh = await fetchFamilyMessage(messageId);
    if (fresh) upsertMessage(fresh);
  }

  async function handleTogglePin(messageId: string) {
    const result = await togglePinMessage(messageId);
    if (!result.ok) {
      toast.error(t(result.error));
      return;
    }
    const fresh = await fetchFamilyMessage(messageId);
    if (fresh) upsertMessage(fresh);
    const pinned = await fetchPinnedMessages(conversationId);
    setPinned(pinned);
  }

  async function handleToggleSave(messageId: string) {
    const result = await toggleSaveMessage(messageId);
    if (!result.ok) {
      toast.error(t(result.error));
      return;
    }
    const fresh = await fetchFamilyMessage(messageId);
    if (fresh) upsertMessage(fresh);
  }

  const typerNames = Object.values(typers);
  const typingLabel =
    typerNames.length === 1
      ? t("{name} is typing…", { name: typerNames[0] })
      : typerNames.length === 2
        ? t("{first} and {second} are typing…", {
            first: typerNames[0],
            second: typerNames[1],
          })
        : typerNames.length > 2
          ? t("Several people are typing…")
          : null;

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border border-border bg-card",
        className ??
          "h-[calc(100dvh-var(--topbar-height)-9rem)] min-h-[420px] max-sm:h-[calc(100dvh-var(--topbar-height)-11rem)]",
      )}
    >
      {!connected ? (
        <div className="flex items-center gap-2 border-b border-border bg-muted px-3 py-1.5 text-xs text-muted-foreground">
          <WifiOff className="h-3.5 w-3.5" aria-hidden />
          {t("Reconnecting…")}</div>
      ) : null}

      {pinned.length > 0 ? (
        <div className="border-b border-border">
          <button
            type="button"
            onClick={() => setPinnedOpen((open) => !open)}
            className="flex w-full items-center justify-between px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-expanded={pinnedOpen}
          >
            <span className="flex items-center gap-1.5">
              <Pin className="h-3.5 w-3.5" aria-hidden />
              {t("Pinned (")}{pinned.length})
            </span>
            <ChevronRight
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                pinnedOpen && "rotate-90",
              )}
              aria-hidden
            />
          </button>
          {pinnedOpen ? (
            <div className="max-h-48 space-y-0.5 overflow-y-auto border-t border-border px-3 py-2">
              {pinned.map((message) => (
                <div
                  key={message.id}
                  className="flex items-center gap-2 rounded-md bg-muted/60 px-2 py-1 text-xs"
                >
                  <span className="shrink-0 font-medium">
                    {message.sender?.displayName ?? t("Removed member")}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {message.body ||
                      (message.deletedAt ? t("This message was deleted.") : "")}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {new Date(message.createdAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                  {permissions.canPin ? (
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(message.id)}
                      className="shrink-0 rounded p-0.5 hover:bg-accent"
                      aria-label={t("Unpin message")}
                    >
                      <PinOff className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex-1 overflow-y-auto px-2 py-3" onScroll={handleScroll}>
        {messages.length === 0 ? (
          <EmptyState
            icon={MessageSquare}
            title={t("No messages yet")}
            description={t("Send the first message to start the family conversation.")}
          />
        ) : (
          <div className="space-y-0.5">
            {messages.map((message) => (
              <MessageItem
                key={message.id}
                message={message}
                marked={marked === message.id}
                canEditOwn={permissions.canEditOwn}
                canReact={permissions.canReact}
                canDeleteAny={permissions.canDeleteAny}
                canPin={permissions.canPin}
                onReply={setReplyingTo}
                onEdit={handleEdit}
                onDelete={handleDelete}
                onReact={handleReact}
                onTogglePin={handleTogglePin}
                onToggleSave={handleToggleSave}
              />
            ))}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {typingLabel ? (
        <div className="border-t border-border px-3 pb-1 pt-1.5 text-xs text-muted-foreground">
          <span aria-live="polite">{typingLabel}</span>
        </div>
      ) : null}

      <MessageComposer
        key={conversationId}
        draftStorageKey={draftKey(viewer.memberId, conversationId)}
        enterToSend={enterToSend}
        disabled={!permissions.canSend}
        people={people}
        placeholder={kind === "dm" ? t("Write a message…") : undefined}
        disabledReason={
          kind === "dm"
            ? t("You can't send messages in this conversation.")
            : t("You don't have permission to send messages in Family Chat.")
        }
        replyingTo={replyingTo}
        onCancelReply={() => setReplyingTo(null)}
        onSend={handleSend}
        onTypingChange={broadcastTyping}
      />
    </div>
  );
}
