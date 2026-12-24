import "server-only";

import { prisma } from "@/lib/prisma/client";
import { getDisplayRole } from "@/lib/authorization/roles";
import { signChatFiles } from "@/lib/storage/chat-files";

const MESSAGE_PAGE_SIZE = 50;
/** An older message than this opens the conversation at its end. */
const MESSAGE_REACH = 300;

/**
 * Returns (creating if needed) the family's single FAMILY_CHAT conversation,
 * and makes sure the given member is subscribed to it. Idempotent — safe to
 * call on every page load.
 */
export async function getOrCreateFamilyChatConversation(
  familyId: string,
  memberId: string,
): Promise<string> {
  let conversation = await prisma.conversation.findFirst({
    where: { familyId, type: "FAMILY_CHAT" },
    select: { id: true },
  });

  if (!conversation) {
    conversation = await prisma.conversation.create({
      data: { familyId, type: "FAMILY_CHAT", title: "Family Chat" },
      select: { id: true },
    });
  }

  await prisma.conversationMember.upsert({
    where: {
      conversationId_memberId: {
        conversationId: conversation.id,
        memberId,
      },
    },
    update: {},
    create: { conversationId: conversation.id, memberId },
  });

  return conversation.id;
}

/** Public-safe sender projection — never leaks internalRole (Hidden Admin masking). */
export type MessageSender = {
  memberId: string;
  displayName: string;
  avatarUrl: string | null;
};

export type ChatAttachment = {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  category: string;
  caption: string | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  pages: number | null;
  /** The first lines of a text file. */
  excerpt: string | null;
  /** Short-lived signed URLs (1h). openChatFile() makes new ones. */
  posterUrl: string | null;
  url: string | null;
};

export type ChatMessage = {
  id: string;
  conversationId: string;
  body: string;
  type: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  sender: MessageSender | null;
  replyTo: { id: string; body: string; deleted: boolean; sender: MessageSender | null } | null;
  reactions: {
    emoji: string;
    count: number;
    reactedByMe: boolean;
    members: MessageSender[];
  }[];
  isPinned: boolean;
  isSavedByMe: boolean;
  isMine: boolean;
  /** Names written with @ in it. */
  mentions: string[];
  attachments: ChatAttachment[];
  voiceDurationMs: number | null;
};

function toSender(
  member: {
    id: string;
    displayRole: string;
    user: { displayName: string; avatarUrl: string | null };
  } | null,
): MessageSender | null {
  if (!member) return null;
  return {
    memberId: member.id,
    displayName: member.user.displayName,
    avatarUrl: member.user.avatarUrl,
  };
}

function senderInclude() {
  return {
    sender: {
      select: {
        id: true,
        displayRole: true,
        user: { select: { displayName: true, avatarUrl: true } },
      },
    },
    replyTo: {
      include: {
        sender: {
          select: {
            id: true,
            displayRole: true,
            user: { select: { displayName: true, avatarUrl: true } },
          },
        },
      },
    },
    attachments: { include: { blob: true } },
  };
}

/** Reaction rows joined with a public-safe member profile (never internalRole). */
function reactionInclude() {
  return {
    reactions: {
      include: {
        member: {
          select: {
            id: true,
            displayRole: true,
            user: { select: { displayName: true, avatarUrl: true } },
          },
        },
      },
    },
  };
}

type SenderFlat = {
  id: string;
  displayRole: string;
  user: { displayName: string; avatarUrl: string | null };
};

/**
 * Structural shape produced by senderInclude() + reactions + pinnedMessage +
 * savedMessages, written out explicitly rather than derived generically from
 * a Prisma method call (which needs the generated client's types to resolve
 * correctly — this way projectMessage/signAttachmentUrls typecheck on their
 * own regardless of that).
 */
type MessageRelationRow = {
  id: string;
  conversationId: string;
  senderMemberId: string | null;
  type: string;
  body: string;
  metadata: unknown;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  sender: {
    id: string;
    displayRole: string;
    user: { displayName: string; avatarUrl: string | null };
  } | null;
  replyTo: {
    id: string;
    body: string;
    deletedAt: Date | null;
    sender: {
      id: string;
      displayRole: string;
      user: { displayName: string; avatarUrl: string | null };
    } | null;
  } | null;
  attachments: {
    id: string;
    caption: string | null;
    blob: {
      storagePath: string;
      fileName: string;
      mimeType: string;
      size: number;
      category: string;
      durationMs: number | null;
      width: number | null;
      height: number | null;
      pages: number | null;
      excerpt: string | null;
      posterPath: string | null;
    };
  }[];
  reactions: { emoji: string; memberId: string; member: SenderFlat }[];
  pinnedMessage: unknown;
  savedMessages: { id: string }[];
  mentions: { label: string }[];
};

function buildInclude(viewerMemberId: string) {
  return {
    ...senderInclude(),
    ...reactionInclude(),
    pinnedMessage: true,
    savedMessages: {
      where: { memberId: viewerMemberId },
      select: { id: true },
    },
    mentions: { select: { label: true } },
  };
}

/**
 * Mints signed URLs (batched, one request) for every attachment across a page
 * of messages. They come from the server's own storage access, so every
 * caller must already have checked the viewer's access to the conversation.
 */
async function signAttachmentUrls(rows: MessageRelationRow[]): Promise<Map<string, string>> {
  const paths = rows
    .filter((row) => !row.deletedAt)
    .flatMap((row) => row.attachments.flatMap(({ blob }) => [blob.storagePath, blob.posterPath]))
    .filter((path) => path !== null);
  // Without storage (e.g. local dev) the messages still show, without links.
  return signChatFiles(paths).catch(() => new Map());
}

function projectMessage(
  row: MessageRelationRow,
  viewerMemberId: string,
  signedUrls: Map<string, string>,
): ChatMessage {
  const reactionMap = new Map<
    string,
    { count: number; reactedByMe: boolean; members: MessageSender[] }
  >();
  for (const reaction of row.reactions) {
    const entry = reactionMap.get(reaction.emoji) ?? {
      count: 0,
      reactedByMe: false,
      members: [],
    };
    entry.count += 1;
    const member = toSender(reaction.member);
    if (member) entry.members.push(member);
    if (reaction.memberId === viewerMemberId) entry.reactedByMe = true;
    reactionMap.set(reaction.emoji, entry);
  }

  const metadata = row.metadata as { durationMs?: number } | null;

  return {
    id: row.id,
    conversationId: row.conversationId,
    body: row.deletedAt ? "" : row.body,
    type: row.type,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    sender: toSender(row.sender),
    replyTo: row.replyTo
      ? {
          id: row.replyTo.id,
          body: row.replyTo.deletedAt ? "" : row.replyTo.body,
          deleted: Boolean(row.replyTo.deletedAt),
          sender: toSender(row.replyTo.sender),
        }
      : null,
    reactions: [...reactionMap.entries()].map(([emoji, v]) => ({
      emoji,
      count: v.count,
      reactedByMe: v.reactedByMe,
      members: v.members,
    })),
    isPinned: Boolean(row.pinnedMessage),
    isSavedByMe: row.savedMessages.length > 0,
    isMine: row.senderMemberId === viewerMemberId,
    mentions: row.deletedAt ? [] : row.mentions.map((mention) => mention.label),
    attachments: row.deletedAt
      ? []
      : row.attachments.map((a) => ({
          id: a.id,
          fileName: a.blob.fileName,
          mimeType: a.blob.mimeType,
          size: a.blob.size,
          category: a.blob.category,
          caption: a.caption,
          durationMs: a.blob.durationMs,
          width: a.blob.width,
          height: a.blob.height,
          pages: a.blob.pages,
          excerpt: a.blob.excerpt,
          posterUrl: (a.blob.posterPath && signedUrls.get(a.blob.posterPath)) || null,
          url: signedUrls.get(a.blob.storagePath) ?? null,
        })),
    voiceDurationMs: metadata?.durationMs ?? null,
  } satisfies ChatMessage;
}

export type ChatMemberProfile = {
  memberId: string;
  displayName: string;
  avatarUrl: string | null;
};

/** Public-safe profile for one member (used for typing presence). */
export async function getMemberProfile(
  memberId: string,
): Promise<ChatMemberProfile | null> {
  const member = await prisma.familyMember.findUnique({
    where: { id: memberId },
    select: {
      id: true,
      user: { select: { displayName: true, avatarUrl: true } },
    },
  });
  if (!member) return null;
  return {
    memberId: member.id,
    displayName: member.user.displayName,
    avatarUrl: member.user.avatarUrl,
  };
}

/** Lists the most recent messages in a conversation, oldest first. */
export async function listFamilyMessages(
  conversationId: string,
  viewerMemberId: string,
  {
    take = MESSAGE_PAGE_SIZE,
    deleted = true,
    reach,
  }: { take?: number; deleted?: boolean; /** Goes back far enough to show this message. */ reach?: string | null } = {},
): Promise<ChatMessage[]> {
  const target = reach
    ? await prisma.message.findFirst({ where: { id: reach, conversationId }, select: { createdAt: true } })
    : null;
  if (target) {
    const newer = await prisma.message.count({ where: { conversationId, createdAt: { gte: target.createdAt } } });
    take = Math.max(take, Math.min(newer + 10, MESSAGE_REACH));
  }
  const rows = await prisma.message.findMany({
    where: { conversationId, ...(deleted ? {} : { deletedAt: null }) },
    orderBy: { createdAt: "desc" },
    take,
    include: buildInclude(viewerMemberId),
  });

  const ordered = rows.reverse();
  const signedUrls = await signAttachmentUrls(ordered);
  return ordered.map((row) => projectMessage(row, viewerMemberId, signedUrls));
}

/** Lists pinned messages in a conversation, most recently pinned first. */
export async function listPinnedMessages(
  conversationId: string,
  viewerMemberId: string,
): Promise<ChatMessage[]> {
  const rows = await prisma.message.findMany({
    where: { conversationId, pinnedMessage: { isNot: null } },
    orderBy: { pinnedMessage: { createdAt: "desc" } },
    include: buildInclude(viewerMemberId),
  });

  const signedUrls = await signAttachmentUrls(rows);
  return rows.map((row) => projectMessage(row, viewerMemberId, signedUrls));
}

/** Saved rows are always scoped to the viewing member and family conversation. */
export async function listSavedMessages(
  conversationId: string,
  viewerMemberId: string,
): Promise<ChatMessage[]> {
  const rows = await prisma.message.findMany({
    where: {
      conversationId,
      savedMessages: { some: { memberId: viewerMemberId } },
    },
    orderBy: { createdAt: "desc" },
    include: buildInclude(viewerMemberId),
  });
  const signedUrls = await signAttachmentUrls(rows);
  return rows.map((row) => projectMessage(row, viewerMemberId, signedUrls));
}

/** Fetches and projects a single message the same way listFamilyMessages does. */
export async function getFamilyMessage(
  messageId: string,
  viewerMemberId: string,
): Promise<ChatMessage | null> {
  const row = await prisma.message.findFirst({
    where: {
      id: messageId,
      // Family Chat: any active member of the family. DMs and groups: participants only.
      conversation: {
        OR: [
          {
            type: "FAMILY_CHAT",
            family: { members: { some: { id: viewerMemberId, status: "ACTIVE" } } },
          },
          { type: "DM", members: { some: { memberId: viewerMemberId } } },
        ],
      },
    },
    include: buildInclude(viewerMemberId),
  });
  if (!row) return null;

  const signedUrls = await signAttachmentUrls([row]);
  return projectMessage(row, viewerMemberId, signedUrls);
}

/** displayRole helper re-export kept local so query callers don't reach into roles.ts unnecessarily. */
export { getDisplayRole };
