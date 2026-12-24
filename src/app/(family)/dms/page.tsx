import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { z } from "zod";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { requireAccess } from "@/server/workspace-access";
import { prisma } from "@/lib/prisma/client";
import { PageHeader } from "@/components/core/page-header";
import { EmptyState } from "@/components/core/empty-state";
import { ChatRoom } from "@/components/chat/chat-room";
import { DmConversationList, DmHeader, NewConversationButton } from "@/components/dms/dm-panels";
import { conversationAccess } from "@/server/conversation-access";
import { getMemberProfile, listFamilyMessages } from "@/server/queries/chat";
import { mayShareTyping } from "@/server/status";
import { preferencesForUser } from "@/server/queries/preferences";
import { cn } from "@/lib/utils";
import { MuteMenu } from "@/components/notifications/mute-menu";
import { mentionable } from "@/server/chat-notifications";
import { muteOf } from "@/server/notification-settings";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("DMs") };
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ conversation?: string; message?: string }>;
}) {
  const t = await getT();
  const access = await requireAccess("dms.read", "dms");
  const { conversation: selected, message } = await searchParams;
  const focus = z.string().uuid().safeParse(message).data ?? null;
  const preferences = await preferencesForUser(access.user.id);

  const [rows, members] = await Promise.all([
    prisma.conversation.findMany({
      where: {
        familyId: access.familyId,
        type: "DM",
        members: { some: { memberId: access.memberId } },
      },
      select: {
        id: true,
        title: true,
        updatedAt: true,
        members: {
          select: {
            memberId: true,
            lastReadAt: true,
            member: { select: { user: { select: { displayName: true, avatarUrl: true } } } },
          },
        },
        messages: {
          where: { deletedAt: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { body: true, type: true, createdAt: true, senderMemberId: true },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.familyMember.findMany({
      where: {
        familyId: access.familyId,
        status: "ACTIVE",
        id: { not: access.memberId },
        ...visibleMemberFilter(access.internalRole),
      },
      select: { id: true, user: { select: { displayName: true, avatarUrl: true } } },
      orderBy: { user: { displayName: "asc" } },
    }),
  ]);

  const conversations = rows.map((c) => {
    const others = c.members.filter((m) => m.memberId !== access.memberId);
    const mine = c.members.find((m) => m.memberId === access.memberId);
    const last = c.messages[0];
    const previewBody = last
      ? last.body ||
        (last.type === "VOICE" ? t("Voice message") : t("Attachment"))
      : "";
    return {
      id: c.id,
      isGroup: c.title !== null,
      name: c.title ?? (others.map((m) => m.member.user.displayName).join(", ") || t("Just you")),
      avatars: others.slice(0, 3).map((m) => ({
        memberId: m.memberId,
        name: m.member.user.displayName,
        avatarUrl: m.member.user.avatarUrl,
      })),
      memberIds: others.map((m) => m.memberId),
      participantNames: others.map((m) => m.member.user.displayName),
      preview: last
        ? last.senderMemberId === access.memberId
          ? t("You: {message}", { message: previewBody })
          : previewBody
        : t("No messages yet"),
      lastAt: (last?.createdAt ?? c.updatedAt).toISOString(),
      unread: Boolean(
        last &&
          last.senderMemberId !== access.memberId &&
          (!mine?.lastReadAt || mine.lastReadAt < last.createdAt),
      ),
    };
  });

  const active = conversations.find((c) => c.id === selected) ?? (selected ? null : conversations[0] ?? null);
  const room = active ? await conversationAccess(active.id) : null;
  const [messages, viewer, named, mute] = room
    ? await Promise.all([
        listFamilyMessages(room.conversation.id, access.memberId, { reach: focus }),
        getMemberProfile(access.memberId),
        mentionable(prisma, room.conversation),
        muteOf(access, room.conversation.id),
      ])
    : [[], null, [], null];

  if (
    room &&
    preferences.privacy?.readReceipts !== false &&
    access.internalRole !== "HIDDEN_ADMIN"
  ) {
    await prisma.conversationMember.updateMany({
      where: { conversationId: room.conversation.id, memberId: access.memberId },
      data: { lastReadAt: new Date() },
    });
    if (active) active.unread = false;
  }

  // Phones show one pane: the room once a conversation was picked, else the list.
  const roomOnPhone = Boolean(selected && active);
  const people = members.map((m) => ({ id: m.id, name: m.user.displayName, avatarUrl: m.user.avatarUrl }));
  const canStart = room?.rights.send ?? true;

  return (
    <div className="flex h-full flex-col gap-4">
      <PageHeader
        title={t("Direct Messages")}
        description={t("Private conversations with one person or a small group.")}
        actions={canStart ? <NewConversationButton people={people} /> : undefined}
      />
      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[300px_minmax(0,1fr)]">
        <aside className={cn("min-h-0", roomOnPhone && "max-md:hidden")} aria-label={t("Conversations")}>
          <DmConversationList conversations={conversations} activeId={active?.id ?? null} />
        </aside>
        <section className={cn("flex min-h-0 flex-col gap-3", !roomOnPhone && "max-md:hidden")}>
          {active && room ? (
            <>
              <DmHeader
                key={`header-${active.id}`}
                conversation={active}
                people={people}
                actions={<MuteMenu conversationId={active.id} initial={mute} />}
              />
              <ChatRoom
                key={room.conversation.id}
                kind="dm"
                className="h-[calc(100dvh-var(--topbar-height)-14rem)] min-h-[380px]"
                enterToSend={preferences.chat?.enterToSend !== false}
                shareTyping={mayShareTyping(access, preferences)}
                familyId={access.familyId}
                conversationId={room.conversation.id}
                viewer={{ memberId: access.memberId, displayName: viewer?.displayName ?? t("You") }}
                people={named.filter((person) => person.memberId !== access.memberId)}
                focus={focus}
                initialMessages={messages}
                permissions={{
                  canSend: room.rights.send,
                  canEditOwn: room.rights.editOwn,
                  canReact: room.rights.react,
                  canDeleteAny: room.rights.deleteAny,
                  canPin: room.rights.pin,
                }}
              />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-border">
              <EmptyState
                icon={MessagesSquare}
                title={selected && conversations.length ? t("Conversation not found") : t("No conversations yet")}
                description={t("Start a private conversation with one family member, or a group with several.")}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
