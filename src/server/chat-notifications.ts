import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { findMentions } from "@/lib/chat/mentions";
import type { Translator } from "@/lib/i18n/types";
import { isMuted } from "@/lib/notifications/settings";
import { NOTIFICATION_TYPES } from "@/lib/realtime/registry";
import { recipientsOf, writeNotifications, type Draft } from "@/server/notifications";

// Notifications about messages. A conversation has one unread line per kind,
// which counts what it stands for. All its keys start with `conv:{id}`, so
// reading the conversation answers every one of them.

type Tx = Prisma.TransactionClient;
type Conversation = { id: string; type: "FAMILY_CHAT" | "DM"; familyId: string };
type Actor = { memberId: string; user: { id: string } };
type Message = { id: string; body: string; type: string; replyToId?: string | null };

const PREVIEW = 140;
export const conversationKey = (id: string) => `conv:${id}`;
const linkTo = (conversation: Conversation, messageId: string) =>
  conversation.type === "DM"
    ? `/dms?conversation=${conversation.id}&message=${messageId}`
    : `/chat?message=${messageId}`;

function shorten(body: string) {
  const text = body.replace(/\s+/g, " ").trim();
  return text.length > PREVIEW ? `${text.slice(0, PREVIEW - 1).trimEnd()}…` : text;
}
function preview(t: Translator, { body, type }: Pick<Message, "body" | "type">) {
  const text = shorten(body);
  if (text) return text;
  return type === "VOICE" ? t("Voice message") : t("Attachment");
}

/**
 * Who can be named with @. In family chat nobody can name a Hidden Admin, not
 * even another one: everyone reads the message.
 */
export async function mentionable(tx: Tx, conversation: Conversation) {
  const members = await tx.familyMember.findMany({
    where: {
      familyId: conversation.familyId,
      status: "ACTIVE",
      ...(conversation.type === "DM"
        ? { conversationMemberships: { some: { conversationId: conversation.id } } }
        : { internalRole: { not: "HIDDEN_ADMIN" as const } }),
    },
    select: { id: true, user: { select: { displayName: true } } },
    orderBy: { user: { displayName: "asc" } },
  });
  return members.map((member) => ({ memberId: member.id, name: member.user.displayName }));
}

/** Records who a message names, and returns those it did not name before. */
async function saveMentions(tx: Tx, conversation: Conversation, message: Message) {
  const named = message.body.includes("@") ? findMentions(message.body, await mentionable(tx, conversation)) : [];
  const before = await tx.messageMention.findMany({ where: { messageId: message.id }, select: { memberId: true } });
  if (before.length) await tx.messageMention.deleteMany({ where: { messageId: message.id } });
  if (named.length)
    await tx.messageMention.createMany({
      data: named.map(({ memberId, name }) => ({ messageId: message.id, memberId, label: name })),
    });
  return named.map((person) => person.memberId).filter((id) => !before.some((row) => row.memberId === id));
}

/** People in the conversation who have not muted it, without the actor. */
async function audience(tx: Tx, conversation: Conversation, actor: Actor, only?: string[]) {
  const direct = conversation.type === "DM";
  const rows = await tx.conversationMember.findMany({
    where: { conversationId: conversation.id },
    select: { memberId: true, muted: true, mutedUntil: true },
  });
  const people = await recipientsOf(tx, {
    familyId: conversation.familyId,
    actorUserId: actor.user.id,
    // Everyone is in family chat, also those who never opened it.
    memberIds: direct ? rows.map((row) => row.memberId).filter((id) => !only || only.includes(id)) : only,
    permission: direct ? "dms.read" : "chat.read",
  });
  const now = Date.now();
  return people.filter((person) => !isMuted(rows.find((row) => row.memberId === person.memberId), now));
}

async function names(tx: Tx, conversation: Conversation, actor: Actor) {
  const [me, room] = await Promise.all([
    tx.familyMember.findUnique({
      where: { id: actor.memberId },
      select: { user: { select: { displayName: true } } },
    }),
    tx.conversation.findUnique({ where: { id: conversation.id }, select: { title: true } }),
  ]);
  const group = conversation.type === "DM" ? room?.title : null;
  return {
    name: me?.user.displayName ?? "",
    /** Null for a conversation between two people. */
    place: (t: Translator) => (conversation.type === "DM" ? group : t("Family chat")),
  };
}

export async function notifyMessage(
  tx: Tx,
  conversation: Conversation,
  actor: Actor,
  message: Message,
  /** An edit only reaches the people it names for the first time. */
  edited = false,
) {
  const mentioned = await saveMentions(tx, conversation, message);
  if (edited && !mentioned.length) return;
  const direct = conversation.type === "DM";
  const answered =
    message.replyToId && !edited
      ? (await tx.message.findUnique({ where: { id: message.replyToId }, select: { senderMemberId: true } }))?.senderMemberId
      : null;
  const [people, { name, place }] = await Promise.all([
    audience(tx, conversation, actor, edited ? mentioned : undefined),
    names(tx, conversation, actor),
  ]);
  const drafts = people.flatMap((to): Draft[] => {
    const isMention = mentioned.includes(to.memberId);
    const isReply = answered === to.memberId;
    if (direct ? !to.wants("dms") : to.chat === "none" || (to.chat === "mentions" && !isMention && !isReply)) return [];
    const type = isMention
      ? NOTIFICATION_TYPES.MENTION
      : isReply
        ? NOTIFICATION_TYPES.REPLY
        : direct
          ? NOTIFICATION_TYPES.NEW_DM
          : NOTIFICATION_TYPES.NEW_FAMILY_MESSAGE;
    // Between two people every message is just the next one.
    const plain = type === NOTIFICATION_TYPES.NEW_DM || type === NOTIFICATION_TYPES.NEW_FAMILY_MESSAGE;
    return [
      {
        to,
        type,
        link: linkTo(conversation, message.id),
        groupKey: `${conversationKey(conversation.id)}${plain ? "" : `:${type}`}`,
        data: { conversationId: conversation.id, messageId: message.id },
        text: (t) => {
          const where = place(t);
          return {
            title: !where
              ? name
              : isMention
                ? t("{name} mentioned you in {place}", { name, place: where })
                : isReply
                  ? t("{name} replied to you in {place}", { name, place: where })
                  : t("{name} in {place}", { name, place: where }),
            body: preview(t, message),
          };
        },
      },
    ];
  });
  await writeNotifications(tx, conversation.familyId, drafts);
}

const about = (messageId: string) => ({ data: { path: ["messageId"], equals: messageId } });

/** An edited message must not live on, in its old words, in someone's list. */
export async function messageEdited(tx: Tx, conversation: Conversation, actor: Actor, message: Message) {
  await tx.notification.updateMany({
    where: { familyId: conversation.familyId, ...about(message.id) },
    data: { body: shorten(message.body) },
  });
  await notifyMessage(tx, conversation, actor, message, true);
}

/** Neither must a deleted one. A line that stands for more messages stays, without the words. */
export async function messageDeleted(tx: Tx, conversation: Conversation, messageId: string) {
  const where = { familyId: conversation.familyId, ...about(messageId) };
  await tx.notification.deleteMany({
    where: { ...where, OR: [{ type: NOTIFICATION_TYPES.REACTION }, { AND: { data: { path: ["count"], equals: 1 } } }] },
  });
  await tx.notification.updateMany({ where, data: { body: null } });
  await tx.messageMention.deleteMany({ where: { messageId } });
}

const reactionKey = (conversation: Conversation, messageId: string) =>
  `${conversationKey(conversation.id)}:reaction:${messageId}`;

export async function notifyReaction(tx: Tx, conversation: Conversation, actor: Actor, messageId: string, emoji: string) {
  const message = await tx.message.findUnique({
    where: { id: messageId },
    select: { senderMemberId: true, body: true, type: true, deletedAt: true },
  });
  if (!message?.senderMemberId || message.deletedAt || message.senderMemberId === actor.memberId) return;
  const people = await audience(tx, conversation, actor, [message.senderMemberId]);
  const { name } = await names(tx, conversation, actor);
  await writeNotifications(
    tx,
    conversation.familyId,
    people
      .filter((to) => to.wants("reactions"))
      .map((to) => ({
        to,
        type: NOTIFICATION_TYPES.REACTION,
        link: linkTo(conversation, messageId),
        groupKey: reactionKey(conversation, messageId),
        data: { conversationId: conversation.id, messageId, reactedBy: actor.memberId },
        text: (t) => ({ title: t("{name} reacted {emoji} to your message", { name, emoji }), body: preview(t, message) }),
      })),
  );
}

/** Someone who takes their reaction back also takes back the news of it. */
export const reactionRemoved = (tx: Tx, conversation: Conversation, actor: Actor, messageId: string) =>
  tx.notification.deleteMany({
    where: {
      familyId: conversation.familyId,
      groupKey: reactionKey(conversation, messageId),
      readAt: null,
      data: { path: ["reactedBy"], equals: actor.memberId },
    },
  });
