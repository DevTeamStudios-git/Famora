import "server-only";
// One authorization path for every conversation the chat engine serves:
// the family-wide FAMILY_CHAT room and private DM conversations (two people,
// or a group of three or more). Chat actions resolve a conversation (or a
// message's conversation) through here, so a DM can only be read or written
// by its participants, and Family Chat keeps its family-wide rules.

import { getAccessState } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/authorization";
import { prisma } from "@/lib/prisma/client";

export type ConversationKind = "FAMILY_CHAT" | "DM";

export type ConversationRights = {
  read: boolean;
  send: boolean;
  editOwn: boolean;
  react: boolean;
  deleteAny: boolean;
  pin: boolean;
};

type AuthorizedAccess = Extract<Awaited<ReturnType<typeof getAccessState>>, { status: "authorized" }>;

export type ConversationAccess = {
  access: AuthorizedAccess;
  conversation: { id: string; type: ConversationKind; familyId: string };
  rights: ConversationRights;
};

async function authorized(): Promise<AuthorizedAccess | null> {
  const access = await getAccessState();
  return access.status === "authorized" ? access : null;
}

async function featureOn(familyId: string, key: string) {
  const flag = await prisma.familyFeature.findUnique({
    where: { familyId_key: { familyId, key } },
    select: { enabled: true },
  });
  return flag?.enabled !== false;
}

/** Rights for a conversation, or null when the viewer may not open it at all. */
async function rightsFor(
  access: AuthorizedAccess,
  conversation: { id: string; type: ConversationKind; familyId: string },
): Promise<ConversationRights | null> {
  if (conversation.familyId !== access.familyId) return null;
  const can = (key: Parameters<typeof hasPermission>[1]) => hasPermission(access.membership, key);
  const settings = await prisma.familySettings.findUnique({ where: { familyId: access.familyId } });

  if (conversation.type === "FAMILY_CHAT") {
    if (!(await featureOn(access.familyId, "chat")) || settings?.chatEnabled === false) return null;
    if (!can("chat.read")) return null;
    return {
      read: true,
      send: can("chat.send"),
      editOwn: can("chat.edit_own"),
      react: can("chat.react") && settings?.reactionsEnabled !== false,
      deleteAny: can("chat.delete_any_message"),
      pin: can("chat.pin_any_message"),
    };
  }

  // Direct and group messages: participants only.
  if (!(await featureOn(access.familyId, "dms")) || settings?.dmsEnabled === false) return null;
  if (!can("dms.read")) return null;
  const participant = await prisma.conversationMember.findUnique({
    where: { conversationId_memberId: { conversationId: conversation.id, memberId: access.memberId } },
    select: { id: true },
  });
  if (!participant) return null;
  const send = can("dms.send");
  return {
    read: true,
    send,
    editOwn: send,
    react: send && settings?.reactionsEnabled !== false,
    // Nobody moderates someone else's private conversation.
    deleteAny: false,
    pin: send,
  };
}

export async function conversationAccess(conversationId: string): Promise<ConversationAccess | null> {
  const access = await authorized();
  if (!access) return null;
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, type: true, familyId: true },
  });
  if (!conversation) return null;
  const rights = await rightsFor(access, conversation);
  return rights ? { access, conversation, rights } : null;
}

export async function messageAccess(
  messageId: string,
): Promise<(ConversationAccess & { messageId: string }) | null> {
  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { conversationId: true },
  });
  if (!message) return null;
  const resolved = await conversationAccess(message.conversationId);
  return resolved ? { ...resolved, messageId } : null;
}

/** Path to revalidate after a change in this conversation. */
export function conversationPath(type: ConversationKind) {
  return type === "FAMILY_CHAT" ? "/chat" : "/dms";
}
