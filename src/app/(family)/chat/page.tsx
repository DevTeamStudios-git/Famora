import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { MessageSquareOff } from "lucide-react";
import { getAccessState } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/authorization";
import { getFamilyWithFeatures } from "@/server/queries/family";
import {
  getOrCreateFamilyChatConversation,
  listFamilyMessages,
  getMemberProfile,
} from "@/server/queries/chat";
import { PageHeader } from "@/components/core/page-header";
import { EmptyState } from "@/components/core/empty-state";
import { ChatRoom } from "@/components/chat/chat-room";
import { mayShareTyping } from "@/server/status";
import { preferencesForUser } from "@/server/queries/preferences";
import { MuteMenu } from "@/components/notifications/mute-menu";
import { prisma } from "@/lib/prisma/client";
import { mentionable } from "@/server/chat-notifications";
import { muteOf } from "@/server/notification-settings";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Family Chat") };
}

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const t = await getT();
  const access = await getAccessState();
  if (access.status !== "authorized") {
    redirect(access.status === "unauthenticated" ? "/login" : "/access-denied");
  }

  const { familyId, memberId, membership } = access;

  const family = await getFamilyWithFeatures(familyId);
  const chatEnabled = (family?.features.has("chat") ?? true) && family?.settings?.chatEnabled !== false;

  if (!hasPermission(membership, "chat.read") || !chatEnabled) {
    return (
      <>
        <PageHeader
          title={t("Family Chat")}
          description={t("Realtime family messaging.")}
        />
        <div className="mt-6">
          <EmptyState
            icon={MessageSquareOff}
            title={
              chatEnabled
                ? t("No access to Family Chat")
                : t("Family Chat is disabled")
            }
            description={
              chatEnabled
                ? t("You don't have permission to view Family Chat.")
                : t("A Family Chief or Co-Chief has turned this tool off for now.")
            }
          />
        </div>
      </>
    );
  }

  const conversationId = await getOrCreateFamilyChatConversation(
    familyId,
    memberId,
  );
  const focus = z.string().uuid().safeParse((await searchParams).message).data ?? null;
  const [messages, viewer, preferences, people, mute] = await Promise.all([
    listFamilyMessages(conversationId, memberId, { reach: focus }),
    getMemberProfile(memberId),
    preferencesForUser(access.user.id),
    mentionable(prisma, { id: conversationId, type: "FAMILY_CHAT", familyId }),
    muteOf(access, conversationId),
  ]);

  return (
    <div className="flex h-full flex-col gap-4">
      <PageHeader
        title={t("Family Chat")}
        description={t("Realtime family messaging.")}
        actions={<MuteMenu conversationId={conversationId} initial={mute} />}
      />
      <ChatRoom
        enterToSend={preferences.chat?.enterToSend !== false}
        shareTyping={mayShareTyping(access, preferences)}
        familyId={familyId}
        conversationId={conversationId}
        viewer={{
          memberId,
          displayName: viewer?.displayName ?? t("You"),
        }}
        people={people.filter((person) => person.memberId !== memberId)}
        focus={focus}
        initialMessages={messages}
        permissions={{
          canSend: hasPermission(membership, "chat.send"),
          canEditOwn: hasPermission(membership, "chat.edit_own"),
          canReact: hasPermission(membership, "chat.react"),
          canDeleteAny: hasPermission(membership, "chat.delete_any_message"),
          canPin: hasPermission(membership, "chat.pin_any_message"),
        }}
      />
    </div>
  );
}
