"use server";

// Family Chat server actions (§6–§8). Every mutation re-checks permissions
// server-side via `hasPermission` — the client only hides buttons it already
// knows will be rejected. Writes go through Prisma; Supabase Realtime picks
// them up from the Postgres WAL (`postgres_changes`), so no separate
// broadcast call is needed here.
//
// Sending a message (text and/or attachments/voice) lives in
// server/actions/attachments.ts (finalizeChatMessage) — that's the single
// send path now, since attachments need the same permission check, reply
// validation, and message-row creation this file used to do on its own.
// Keeping two separate "create a message" code paths would risk their
// permission logic drifting apart.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma/client";
import {
  getFamilyMessage,
  listFamilyMessages,
  listPinnedMessages,
  type ChatMessage,
} from "@/server/queries/chat";
import { z } from "zod";
import { messageDeleted, messageEdited, notifyReaction, reactionRemoved } from "@/server/chat-notifications";
import {
  conversationAccess,
  conversationPath,
  messageAccess,
} from "@/server/conversation-access";

// These actions serve Family Chat and DM/group conversations alike; every
// call resolves the message's conversation and the caller's rights in it.

type ActionResult<T = void> =
  { ok: true; data: T } | { ok: false; error: string };

export async function editFamilyMessage(
  messageId: string,
  body: string,
): Promise<ActionResult> {
  const resolved = await messageAccess(messageId);
  if (!resolved) return { ok: false, error: "Message not found." };
  const { access, rights, conversation } = resolved;
  const parsed = z.string().trim().min(1).max(10_000).safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: "Message can't be empty." };
  }

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { senderMemberId: true, body: true, deletedAt: true },
  });
  if (!message || message.deletedAt) {
    return { ok: false, error: "Message not found." };
  }

  const isOwn = message.senderMemberId === access.memberId;
  if (!isOwn || !rights.editOwn) {
    return { ok: false, error: "You can only edit your own messages." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.messageEdit.create({
      data: {
        messageId,
        editorMemberId: access.memberId,
        body: message.body,
      },
    });
    const edited = await tx.message.update({
      where: { id: messageId },
      data: { body: parsed.data, editedAt: new Date() },
    });
    await messageEdited(tx, conversation, access, edited);
  });

  revalidatePath(conversationPath(conversation.type));
  return { ok: true, data: undefined };
}

export async function deleteFamilyMessage(
  messageId: string,
): Promise<ActionResult> {
  const resolved = await messageAccess(messageId);
  if (!resolved) return { ok: false, error: "Message not found." };
  const { access, rights, conversation } = resolved;

  const message = await prisma.message.findUnique({
    where: { id: messageId },
    select: { senderMemberId: true, deletedAt: true },
  });
  if (!message || message.deletedAt) {
    return { ok: false, error: "Message not found." };
  }

  const isOwn = message.senderMemberId === access.memberId;
  const canDeleteAny = rights.deleteAny;
  if (!isOwn && !canDeleteAny) {
    return {
      ok: false,
      error: "You don't have permission to delete this message.",
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.message.update({
      where: { id: messageId },
      data: {
        deletedAt: new Date(),
        deletedByMemberId: access.memberId,
        body: "",
      },
    });
    await messageDeleted(tx, conversation, messageId);
  });

  // Administrative deletions of someone else's message are audit-worthy.
  if (!isOwn) {
    await prisma.auditLog.create({
      data: {
        familyId: access.familyId,
        actorMemberId: access.memberId,
        actorRole: access.internalRole,
        action: "chat.delete_any_message",
        targetType: "message",
        targetId: messageId,
        result: "SUCCESS",
      },
    });
  }

  revalidatePath(conversationPath(conversation.type));
  return { ok: true, data: undefined };
}

export async function toggleMessageReaction(
  messageId: string,
  emoji: string,
): Promise<ActionResult> {
  const resolved = await messageAccess(messageId);
  if (!resolved) return { ok: false, error: "Message not found." };
  const { access, rights, conversation } = resolved;
  if (!rights.react) {
    return { ok: false, error: "Reactions are disabled for you." };
  }
  const cleanEmoji = emoji.trim().slice(0, 8);
  if (!cleanEmoji) return { ok: false, error: "Invalid reaction." };

  const existing = await prisma.messageReaction.findUnique({
    where: {
      messageId_memberId_emoji: {
        messageId,
        memberId: access.memberId,
        emoji: cleanEmoji,
      },
    },
    select: { id: true },
  });

  await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.messageReaction.delete({ where: { id: existing.id } });
      await reactionRemoved(tx, conversation, access, messageId);
    } else {
      await tx.messageReaction.create({
        data: { messageId, memberId: access.memberId, emoji: cleanEmoji },
      });
      await notifyReaction(tx, conversation, access, messageId, cleanEmoji);
    }
  });

  revalidatePath(conversationPath(conversation.type));
  return { ok: true, data: undefined };
}

export async function togglePinMessage(
  messageId: string,
): Promise<ActionResult> {
  const resolved = await messageAccess(messageId);
  if (!resolved) return { ok: false, error: "Message not found." };
  const { access, rights, conversation } = resolved;
  if (!rights.pin) {
    return { ok: false, error: "You don't have permission to pin messages." };
  }

  const existing = await prisma.pinnedMessage.findUnique({
    where: { messageId },
    select: { id: true },
  });

  if (existing) {
    await prisma.pinnedMessage.delete({ where: { id: existing.id } });
  } else {
    await prisma.pinnedMessage.create({
      data: { messageId, memberId: access.memberId },
    });
  }

  revalidatePath(conversationPath(conversation.type));
  return { ok: true, data: undefined };
}

/** Client-callable re-fetch of one message, used to reconcile realtime events. */
export async function fetchFamilyMessage(
  messageId: string,
): Promise<ChatMessage | null> {
  const resolved = await messageAccess(messageId);
  if (!resolved) return null;
  return getFamilyMessage(messageId, resolved.access.memberId);
}

/**
 * Resolves a message from a side-effect row (delete events only carry the
 * row's primary key, not the message id) and returns it in the same shape as
 * `fetchFamilyMessage`, so clients can reconcile removed reactions/pins live.
 */
export async function fetchMessageBySideEffect(
  kind: "reaction" | "pin",
  id: string,
): Promise<ChatMessage | null> {
  const row =
    kind === "reaction"
      ? await prisma.messageReaction.findUnique({
          where: { id },
          select: { messageId: true },
        })
      : await prisma.pinnedMessage.findUnique({
          where: { id },
          select: { messageId: true },
        });
  if (!row) return null;
  const resolved = await messageAccess(row.messageId);
  if (!resolved) return null;
  return getFamilyMessage(row.messageId, resolved.access.memberId);
}

/**
 * Full list re-sync for a conversation. Used to reconcile anything missed
 * while a realtime channel was reconnecting.
 */
export async function fetchRecentMessages(
  conversationId: string,
  /** Goes back at least to this message, which a notification led to. */
  reach?: string | null,
): Promise<ChatMessage[]> {
  const resolved = await conversationAccess(conversationId);
  if (!resolved) return [];
  const { access } = resolved;
  return listFamilyMessages(conversationId, access.memberId, { reach: z.string().uuid().safeParse(reach).data });
}

/**
 * Full pinned-message list for a conversation, most recently pinned first.
 * Used by the chat room's pinned section (authorization-scoped server-side,
 * then projected — pinned rows never carry hidden admin data).
 */
export async function fetchPinnedMessages(
  conversationId: string,
): Promise<ChatMessage[]> {
  const resolved = await conversationAccess(conversationId);
  if (!resolved) return [];
  const { access } = resolved;
  return listPinnedMessages(conversationId, access.memberId);
}

export async function toggleSaveMessage(
  messageId: string,
): Promise<ActionResult> {
  const resolved = await messageAccess(messageId);
  if (!resolved) return { ok: false, error: "Message not found." };
  const { access } = resolved;

  const existing = await prisma.savedMessage.findUnique({
    where: {
      memberId_messageId: { memberId: access.memberId, messageId },
    },
    select: { id: true },
  });

  if (existing) {
    await prisma.savedMessage.delete({ where: { id: existing.id } });
  } else {
    await prisma.savedMessage.create({
      data: { memberId: access.memberId, messageId },
    });
  }

  return { ok: true, data: undefined };
}
