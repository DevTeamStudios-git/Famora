"use server";

// Attachment & voice-message finalization for Family Chat (§6, §7, §42.20).
//
// The client uploads files directly to Supabase Storage (see
// src/components/chat/use-attachment-upload.ts) — this action is what turns
// "some objects exist in Storage" into an actual, authorized chat message.
// It is the security boundary: nothing about the client's claims (declared
// MIME type, declared size, declared category) is trusted. Every object is
// re-verified against Storage directly — real size via statUploadedObject,
// real content type via magic-byte sniffing (sniffUploaded) — before
// anything is written to the database.

import { z } from "zod";
import { requireAccess } from "@/server/workspace-access";
import { conversationAccess, conversationPath } from "@/server/conversation-access";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { getT } from "@/lib/i18n/server";
import {
  getOrCreateFamilyChatConversation,
  getFamilyMessage,
  type ChatMessage,
} from "@/server/queries/chat";
import { statUploadedObject, sniffUploaded } from "@/lib/storage/sniff";
import {
  CHAT_BUCKET,
  discardChatFiles,
  posterPath,
  signChatDownload,
  signChatFiles,
  signChatUpload,
} from "@/lib/storage/chat-files";
import { chatFileType, MAX_BYTES, POSTER_MAX_BYTES, viewOf } from "@/lib/chat/files";
import {
  categoryForMime,
  maxSizeForCategory,
  isVoiceRecordingMimeType,
  CHAT_MAX_ATTACHMENTS_PER_MESSAGE,
  CHAT_VOICE_MESSAGE_MAX_SIZE,
  VOICE_MESSAGE_MAX_DURATION_SECONDS,
  type AttachmentCategory,
} from "@/lib/validation/attachments";

type ActionResult<T = void> =
  { ok: true; data: T } | { ok: false; error: string };

const attachmentItemSchema = z.object({
  path: z.string().min(1).max(600),
  fileName: z.string().min(1).max(255),
  caption: z.string().max(500).optional(),
  // Measured on the sender's device and only used to lay out the message.
  durationMs: z.number().int().positive().max(24 * 3_600_000).optional().catch(undefined),
  width: z.number().int().positive().max(20_000).optional().catch(undefined),
  height: z.number().int().positive().max(20_000).optional().catch(undefined),
  pages: z.number().int().positive().max(100_000).optional().catch(undefined),
  /** Whether a preview picture was uploaded too. */
  poster: z.boolean().optional(),
});

const voiceItemSchema = z.object({
  path: z.string().min(1).max(600),
  fileName: z.string().min(1).max(255),
  durationMs: z.number().int().positive(),
});

const inputSchema = z
  .object({
    body: z.string().max(10_000).default(""),
    // A DM or group conversation; omitted for Family Chat.
    conversationId: z.string().uuid().optional().nullable(),
    replyToId: z.string().uuid().optional().nullable(),
    attachments: z
      .array(attachmentItemSchema)
      .max(CHAT_MAX_ATTACHMENTS_PER_MESSAGE)
      .default([]),
    voice: voiceItemSchema.optional().nullable(),
  })
  .refine(
    (v) => v.body.trim().length > 0 || v.attachments.length > 0 || v.voice,
    {
      message: "A message needs text, an attachment, or a voice note.",
    },
  )
  .refine((v) => !(v.voice && v.attachments.length > 0), {
    message: "Voice messages can't be combined with other attachments.",
  });

/** Anyone who may send in Family Chat or in DMs may stage uploads; finalize checks the conversation. */
async function requireAuthorized() {
  const access = await requireAccess();
  if (
    !hasPermission(access.membership, "chat.send") &&
    !hasPermission(access.membership, "dms.send")
  )
    throw new Error("You do not have permission to do this.");
  return access;
}

const DAY = 24 * 3_600_000;

/** Deletes files of unsent uploads, and never one that a message or anything else uses. */
async function discardUnsent(familyId: string, paths: string[]) {
  const used = await prisma.fileBlob.findMany({
    where: { storagePath: { in: paths } },
    select: { storagePath: true },
  });
  const kept = new Set(used.map((blob) => blob.storagePath));
  await discardChatFiles(paths.filter((path) => path.startsWith(`${familyId}/chat/`) && !kept.has(path)));
}

/** Files that were uploaded but never sent, a day later. */
async function removeAbandoned(familyId: string) {
  const rows = await prisma.chatUploadStaging.findMany({
    where: { familyId, createdAt: { lt: new Date(Date.now() - DAY) } },
    select: { id: true, storagePath: true },
    take: 50,
  });
  if (!rows.length) return;
  await discardUnsent(familyId, rows.map((row) => row.storagePath));
  await prisma.chatUploadStaging.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
}

/**
 * Issues a fresh, family-scoped Storage path for one file and records who's
 * uploading it. The client uploads to exactly this path — nothing else.
 * This binding is what lets finalizeChatMessage() verify "the caller is the
 * one who staged this object" instead of trusting that a syntactically
 * family-scoped path was actually theirs (a random UUID is hard to guess,
 * but authorization must not rest on secrecy of a path).
 */
export async function createUploadStaging(
  fileName: string,
  purpose: "ATTACHMENT" | "VOICE" = "ATTACHMENT",
): Promise<ActionResult<{ path: string }>> {
  const access = await requireAuthorized();
  const safeName =
    fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-180) || "file";
  const draftId = crypto.randomUUID();
  const path = `${access.familyId}/chat/${draftId}/${safeName}`;

  await prisma.chatUploadStaging.create({
    data: {
      familyId: access.familyId,
      memberId: access.memberId,
      storagePath: path,
      fileName: safeName,
      purpose,
    },
  });
  after(() =>
    removeAbandoned(access.familyId).catch((error) => console.error("[chat] cleanup failed", error)),
  );

  return { ok: true, data: { path } };
}

const uploadSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().max(200).default(""),
  size: z.number().int().nonnegative(),
  purpose: z.enum(["ATTACHMENT", "VOICE"]).default("ATTACHMENT"),
});

export type ChatUpload = {
  path: string;
  /** Where to PUT the file, as this type. */
  uploadUrl: string;
  contentType: string;
  /** Where to PUT a JPEG preview, for a video or a PDF. */
  posterUrl: string | null;
};

/**
 * A one-time address to send one file straight to storage. The size and type
 * are checked here only to answer early; finalizeChatMessage() decides.
 */
export async function createChatUpload(raw: unknown): Promise<ActionResult<ChatUpload>> {
  await requireAuthorized();
  const input = uploadSchema.safeParse(raw);
  if (!input.success) return { ok: false, error: "This file can't be sent." };
  const { fileName, mimeType, size, purpose } = input.data;
  const t = await getT();
  const type = chatFileType(fileName, mimeType);
  if (!type || (purpose === "VOICE" && !isVoiceRecordingMimeType(type.mime)))
    return { ok: false, error: t('"{fileName}" isn\'t a supported file type.', { fileName }) };
  if (!size) return { ok: false, error: "This file is empty." };
  if (size > (purpose === "VOICE" ? CHAT_VOICE_MESSAGE_MAX_SIZE : MAX_BYTES[type.kind]))
    return { ok: false, error: t('"{fileName}" is too large for its type.', { fileName }) };

  const staged = await createUploadStaging(fileName, purpose);
  if (!staged.ok) return staged;
  const { path } = staged.data;
  const view = viewOf(type.mime);
  try {
    const [uploadUrl, posterUrl] = await Promise.all([
      signChatUpload(path),
      view === "video" || view === "pdf" ? signChatUpload(posterPath(path)) : null,
    ]);
    return { ok: true, data: { path, uploadUrl, contentType: type.mime, posterUrl } };
  } catch (error) {
    console.error("[chat] no upload address", error);
    return { ok: false, error: "The file could not be uploaded. Please try again." };
  }
}

/** Drops an upload that won't be sent, with its files. */
export async function cancelUploadStaging(path: string): Promise<ActionResult> {
  const access = await requireAuthorized();
  // The count says it was this member's, and not sent in the meantime.
  const { count } = await prisma.chatUploadStaging.deleteMany({
    where: { storagePath: String(path), memberId: access.memberId },
  });
  if (count) await discardUnsent(access.familyId, [path]);
  return { ok: true, data: undefined };
}

export type ChatFileLinks = { url: string; posterUrl: string | null };

/**
 * A fresh address for one attachment, for whoever may read its conversation:
 * the ones that come with the messages last an hour.
 */
export async function openChatFile(
  attachmentId: string,
  purpose: "view" | "download" = "view",
): Promise<ActionResult<ChatFileLinks>> {
  const gone = { ok: false, error: "This file is no longer available." } as const;
  if (!z.uuid().safeParse(attachmentId).success) return gone;
  const attachment = await prisma.messageAttachment.findUnique({
    where: { id: attachmentId },
    select: { blob: true, message: { select: { conversationId: true, deletedAt: true } } },
  });
  if (!attachment || attachment.message.deletedAt) return gone;
  if (!(await conversationAccess(attachment.message.conversationId))) return gone;
  const { storagePath, fileName, posterPath: poster } = attachment.blob;
  try {
    if (purpose === "download")
      return { ok: true, data: { url: await signChatDownload(storagePath, fileName), posterUrl: null } };
    const links = await signChatFiles(poster ? [storagePath, poster] : [storagePath]);
    const url = links.get(storagePath);
    return url ? { ok: true, data: { url, posterUrl: (poster && links.get(poster)) || null } } : gone;
  } catch (error) {
    console.error("[chat] no file address", error);
    return { ok: false, error: "The file could not be opened. Please try again." };
  }
}

/**
 * Verifies every claimed path was actually staged by *this* member, in
 * *this* family — not just that it looks like a family-scoped path. Without
 * this, anyone who learned another member's staged path (e.g. it leaked via
 * logs, a shared screen, a browser extension) could submit it to
 * finalizeChatMessage() and have it attached to a message they didn't
 * upload. A random UUID path is hard to guess, but authorization must not
 * rest on secrecy of a path — see createUploadStaging() above.
 *
 * Also enforces purpose binding: voice paths must have been staged as VOICE,
 * attachment paths must have been staged as ATTACHMENT.
 */
async function assertOwnedStagedPaths(
  paths: string[],
  access: { familyId: string; memberId: string },
  expectedPurpose: Map<string, "ATTACHMENT" | "VOICE">,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (paths.length === 0) return { ok: true };
  const rows: {
    storagePath: string;
    familyId: string;
    memberId: string;
    purpose: "ATTACHMENT" | "VOICE";
  }[] = await prisma.chatUploadStaging.findMany({
    where: { storagePath: { in: paths } },
    select: {
      storagePath: true,
      familyId: true,
      memberId: true,
      purpose: true,
    },
  });
  const byPath = new Map<
    string,
    {
      storagePath: string;
      familyId: string;
      memberId: string;
      purpose: "ATTACHMENT" | "VOICE";
    }
  >(rows.map((r) => [r.storagePath, r]));

  // A file that is already part of a message can't be sent a second time.
  const used = await prisma.fileBlob.count({ where: { storagePath: { in: paths } } });
  const chatFolder = `${access.familyId}/chat/`;
  for (const path of paths) {
    const staged = byPath.get(path);
    const expected = expectedPurpose.get(path);
    if (
      used ||
      !staged ||
      !path.startsWith(chatFolder) ||
      staged.memberId !== access.memberId ||
      staged.familyId !== access.familyId
    ) {
      return {
        ok: false,
        error:
          "One of those attachments couldn't be verified. Please re-upload.",
      };
    }
    if (expected && staged.purpose !== expected) {
      return { ok: false, error: "Invalid upload type. Please re-upload." };
    }
  }
  return { ok: true };
}

type VerifiedItem = {
  path: string;
  fileName: string;
  caption: string | null;
  category: AttachmentCategory;
  size: number;
  mimeType: string;
  excerpt: string | null;
};

/** The path of the preview picture, if a usable one was uploaded. */
async function verifiedPoster(path: string): Promise<string | null> {
  const poster = posterPath(path);
  const stat = await statUploadedObject(CHAT_BUCKET, poster);
  if (!stat || stat.size > POSTER_MAX_BYTES) return null;
  return (await sniffUploaded(CHAT_BUCKET, poster, stat.size))?.mime === "image/jpeg" ? poster : null;
}

/** Verifies one staged object against Storage itself — never the client's claims. */
async function verifyStagedObject(
  path: string,
  fileName: string,
  caption: string | undefined,
): Promise<VerifiedItem | { error: string }> {
  const t = await getT();
  const stat = await statUploadedObject(CHAT_BUCKET, path);
  if (!stat)
    return {
      error: t('"{fileName}" wasn\'t found in storage — upload may have failed.', { fileName }),
    };

  const sniffed = await sniffUploaded(CHAT_BUCKET, path, stat.size);
  if (!sniffed)
    return { error: t('Couldn\'t verify the content of "{fileName}".', { fileName }) };
  const mimeType = sniffed.mime;

  const category = categoryForMime(mimeType);
  if (!category)
    return { error: t('"{fileName}" isn\'t a supported file type.', { fileName }) };

  const max = maxSizeForCategory(category);
  if (stat.size > max) {
    return { error: t('"{fileName}" is too large for its type.', { fileName }) };
  }

  return {
    path,
    fileName,
    caption: caption ?? null,
    category,
    size: stat.size,
    mimeType,
    excerpt: sniffed.excerpt || null,
  };
}

export async function finalizeChatMessage(
  rawInput: unknown,
): Promise<ActionResult<ChatMessage>> {
  const access = await requireAuthorized();
  const t = await getT();

  const parsed = inputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid message.",
    };
  }
  const input = parsed.data;

  // Which conversation, and may the caller send in it?
  const conversationId =
    input.conversationId ??
    (await getOrCreateFamilyChatConversation(access.familyId, access.memberId));
  const target = await conversationAccess(conversationId);
  if (!target || !target.rights.send)
    return { ok: false, error: "You can't send messages in this conversation." };
  const isDirect = target.conversation.type === "DM";

  const settings = await prisma.familySettings.findUnique({
    where: { familyId: access.familyId },
  });
  if (
    (input.attachments.length && settings?.attachmentsEnabled === false) ||
    (input.voice && settings?.voiceMessagesEnabled === false)
  )
    return { ok: false, error: "This type of message is disabled." };

  const allPaths = [
    ...input.attachments.map((a) => a.path),
    ...(input.voice ? [input.voice.path] : []),
  ];

  const expectedPurpose = new Map<string, "ATTACHMENT" | "VOICE">();
  for (const item of input.attachments)
    expectedPurpose.set(item.path, "ATTACHMENT");
  if (input.voice) expectedPurpose.set(input.voice.path, "VOICE");

  const ownership = await assertOwnedStagedPaths(
    allPaths,
    access,
    expectedPurpose,
  );
  if (!ownership.ok) {
    return { ok: false, error: ownership.error };
  }

  // --- Verify every object against Storage itself (the security boundary) ---
  // A refused file stays where it is, so the member can take it out and send
  // the others. What is never sent goes after a day (see removeAbandoned).
  const results = await Promise.all(
    input.attachments.map((item) => verifyStagedObject(item.path, item.fileName, item.caption)),
  );
  const refused = results.find((result) => "error" in result);
  if (refused) return { ok: false, error: refused.error };
  const verifiedAttachments = results.filter((result): result is VerifiedItem => !("error" in result));
  const posters = await Promise.all(
    input.attachments.map((item) => (item.poster ? verifiedPoster(item.path) : null)),
  );
  let verifiedVoice: VerifiedItem | null = null;

  if (input.voice) {
    if (input.voice.durationMs > VOICE_MESSAGE_MAX_DURATION_SECONDS * 1000)
      return { ok: false, error: "Voice message is too long." };
    const result = await verifyStagedObject(input.voice.path, input.voice.fileName, undefined);
    if ("error" in result) return { ok: false, error: result.error };
    if (!isVoiceRecordingMimeType(result.mimeType))
      return { ok: false, error: "That doesn't look like a valid voice recording." };
    if (result.size > CHAT_VOICE_MESSAGE_MAX_SIZE)
      return { ok: false, error: "Voice message file is too large." };
    verifiedVoice = result;
  }

  let replyToId: string | null = null;
  if (input.replyToId) {
    const target = await prisma.message.findFirst({
      where: { id: input.replyToId, conversationId },
      select: { id: true },
    });
    replyToId = target?.id ?? null;
  }

  const messageType = verifiedVoice
    ? "VOICE"
    : input.body.trim()
      ? "TEXT"
      : verifiedAttachments.length === 1
        ? verifiedAttachments[0].category
        : "TEXT";

  // --- Write DB state. Storage writes already happened (client-side, before
  // this action ran); if this transaction fails, the uploads stay staged for
  // another try. Verify first, write DB second: a crash never leaves a DB row
  // pointing at a missing or invalid object.
  try {
    const created = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          conversationId,
          senderMemberId: access.memberId,
          type: messageType,
          body: input.body.trim(),
          replyToId,
          metadata: verifiedVoice
            ? { durationMs: input.voice!.durationMs }
            : undefined,
        },
      });

      const items = verifiedVoice ? [verifiedVoice] : verifiedAttachments;
      for (const [index, item] of items.entries()) {
        const claimed = verifiedVoice ? undefined : input.attachments[index];
        const blob = await tx.fileBlob.create({
          data: {
            familyId: access.familyId,
            bucket: CHAT_BUCKET,
            storagePath: item.path,
            fileName: item.fileName,
            mimeType: item.mimeType,
            size: item.size,
            category: item.category,
            durationMs: verifiedVoice ? input.voice!.durationMs : claimed?.durationMs,
            width: claimed?.width,
            height: claimed?.height,
            pages: claimed?.pages,
            excerpt: item.excerpt,
            posterPath: verifiedVoice ? null : posters[index],
          },
        });
        await tx.messageAttachment.create({
          data: {
            messageId: message.id,
            blobId: blob.id,
            caption: item.caption,
          },
        });
      }

      // Staging rows are single-use — clear them now that the objects they
      // guarded are real MessageAttachments.
      if (allPaths.length > 0) {
        await tx.chatUploadStaging.deleteMany({
          where: { storagePath: { in: allPaths } },
        });
      }

      if (isDirect) {
        // Keep the conversation list ordered by latest activity and tell the
        // other participants (respecting their DM notification setting).
        await tx.conversation.update({
          where: { id: conversationId },
          data: { updatedAt: new Date() },
        });
        await tx.conversationMember.updateMany({
          where: { conversationId, memberId: access.memberId },
          data: { lastReadAt: new Date() },
        });
        const recipients = await tx.conversationMember.findMany({
          where: { conversationId, memberId: { not: access.memberId }, muted: false },
          select: { member: { select: { userId: true, status: true } } },
        });
        for (const { member } of recipients) {
          if (member.status !== "ACTIVE") continue;
          const pref = await tx.userNotificationPreference.findFirst({
            where: { userId: member.userId, familyId: access.familyId, category: "dms", channel: "IN_APP" },
            select: { enabled: true },
          });
          if (pref?.enabled === false) continue;
          await tx.notification.create({
            data: {
              familyId: access.familyId,
              userId: member.userId,
              type: "NEW_DM",
              title: t("New direct message"),
              link: `/dms?conversation=${conversationId}`,
            },
          });
        }
      }

      return message;
    });

    if (isDirect) revalidatePath(conversationPath("DM"));
    const fresh = await getFamilyMessage(created.id, access.memberId);
    return fresh
      ? { ok: true, data: fresh }
      : { ok: false, error: t("Message sent.") };
  } catch (error) {
    // The uploads are still staged, so sending again works.
    console.error("[chat] message not saved", error);
    return {
      ok: false,
      error: "Couldn't send that message. Please try again.",
    };
  }
}
