"use server";

// Everything that changes the Shared section, for the web and the Android app.
// A post starts as a draft: the file goes straight to private storage, the
// server checks what really arrived, and only then can the draft be posted.

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { getT } from "@/lib/i18n/server";
import { prisma } from "@/lib/prisma/client";
import { NOTIFICATION_TYPES } from "@/lib/realtime/registry";
import {
  DESCRIPTION_MAX,
  KEEP_DAYS,
  maxBytes,
  SHARED_CATEGORIES,
  sharedFileType,
  storedContentType,
  TAG_MAX_LENGTH,
  TAGS_MAX,
  TITLE_MAX,
  type SharedPreview,
} from "@/lib/shared/config";
import { checkSharedFile, EMPTY_FILE, TOO_LARGE, UNSUPPORTED_FILE } from "@/lib/shared/file-check";
import { parseSharedLink } from "@/lib/shared/links";
import {
  discardSharedObjects,
  moveSharedObject,
  newSharedPath,
  readSharedObject,
  SHARED_BUCKET,
  sharedObjectSize,
  signSharedFile,
  signSharedUpload,
  storeSharedImage,
} from "@/lib/storage/shared-files";
import { notifyFamily } from "@/server/notifications";
import { canOpenVersions } from "@/server/queries/shared";
import {
  NOT_FOUND,
  requireShared,
  restorablePosts,
  runShared,
  SharedError,
  visiblePosts,
  type SharedAccess,
  type SharedResult,
} from "@/server/shared/access";
import { DRAFT_USABLE_MS, tidyShared } from "@/server/shared/cleanup";
import { fetchLinkPreview } from "@/server/shared/link-preview";

const postId = z.string().uuid(NOT_FOUND);
const DRAFT_GONE = "This upload has expired. Please add it again.";
const draftId = z.string().uuid(DRAFT_GONE);
/** Enough for several full batches, too few to use us as a link scanner. */
const DRAFTS_PER_10_MINUTES = 60;

const refresh = (id?: string) => {
  revalidatePath("/shared");
  if (id) revalidatePath(`/shared/${id}`);
};
const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");
const cleanName = (name: string) =>
  name
    .replace(/[\p{Cc}\p{Cf}/\\]/gu, "")
    .trim()
    .slice(-200);

async function limitDrafts(access: SharedAccess) {
  const recent = await prisma.sharedDraft.count({
    where: { memberId: access.memberId, createdAt: { gt: new Date(Date.now() - 600_000) } },
  });
  if (recent >= DRAFTS_PER_10_MINUTES) throw new SharedError("Too many at once. Please wait a few minutes.");
}

/** The caller's own draft; nobody else's id works. */
async function ownDraft(access: SharedAccess, id: string) {
  const draft = await prisma.sharedDraft.findFirst({
    where: {
      id: draftId.parse(id),
      memberId: access.memberId,
      familyId: access.familyId,
      createdAt: { gt: new Date(Date.now() - DRAFT_USABLE_MS) },
    },
  });
  if (!draft) throw new SharedError(DRAFT_GONE);
  return draft;
}

/** The newest identical post, among those the caller can already see. */
async function findDuplicate(access: SharedAccess, contentHash: string) {
  return prisma.sharedPost.findFirst({
    where: { AND: [visiblePosts(access)], contentHash, deletedAt: null },
    select: { id: true, title: true },
    orderBy: { createdAt: "desc" },
  });
}

export type SharedDraftView = {
  draftId: string;
  type: "DOCUMENT" | "CODE" | "LINK";
  /** A suggestion: the file's name or the page's title. */
  title: string;
  preview: SharedPreview;
  /** Set when the same file or link was already shared. Posting is allowed. */
  duplicate: { id: string; title: string } | null;
};

// --- Drafts ------------------------------------------------------------------

const uploadSchema = z.object({
  fileName: z.string().max(500).transform(cleanName),
  size: z.number().int().nonnegative(),
});

/** A one-time address the device uploads one file to. */
export async function createSharedUpload(
  rawInput: unknown,
): Promise<SharedResult<{ draftId: string; path: string; token: string; signedUrl: string; contentType: string }>> {
  return runShared(async () => {
    const access = await requireShared("shared.post");
    const { fileName, size } = uploadSchema.parse(rawInput);
    const file = sharedFileType(fileName);
    // Early answers only. checkSharedUpload looks at the real file.
    if (!file) throw new SharedError(UNSUPPORTED_FILE);
    if (!size) throw new SharedError(EMPTY_FILE);
    if (size > maxBytes(file.type)) throw new SharedError(TOO_LARGE[file.type]);
    await limitDrafts(access);
    const path = newSharedPath(access.familyId, fileName);
    const draft = await prisma.sharedDraft.create({
      data: { familyId: access.familyId, memberId: access.memberId, type: file.type, storagePath: path, fileName },
      select: { id: true },
    });
    const signed = await signSharedUpload(path);
    tidyShared(access.familyId);
    return { draftId: draft.id, path, ...signed, contentType: storedContentType(fileName) };
  }, "The file could not be uploaded. Please try again.");
}

/** Checks the size and content of what was uploaded. A bad file is deleted. */
export async function checkSharedUpload(rawId: string): Promise<SharedResult<SharedDraftView>> {
  return runShared(async () => {
    const access = await requireShared("shared.post");
    const draft = await ownDraft(access, rawId);
    if (!draft.storagePath || !draft.fileName) throw new SharedError(DRAFT_GONE);
    // A repeated request, e.g. after a lost reply, gets the same answer.
    if (draft.checkedAt && draft.contentHash)
      return {
        draftId: draft.id,
        type: draft.type,
        title: draft.title ?? draft.fileName,
        preview: (draft.preview ?? {}) as SharedPreview,
        duplicate: await findDuplicate(access, draft.contentHash),
      };
    const path = newSharedPath(access.familyId, draft.fileName);
    // The draft row stays after a refusal: it lets cleanup find anything that
    // is uploaded to the same address later.
    const refuse = async (message: string): Promise<never> => {
      await discardSharedObjects([draft.storagePath!, path]);
      await prisma.sharedDraft.updateMany({ where: { id: draft.id }, data: { checkedAt: null, finalPath: null } });
      throw new SharedError(message);
    };
    const size = await sharedObjectSize(draft.storagePath);
    if (size === null) throw new SharedError("The file didn't arrive. Please upload it again.");
    const file = sharedFileType(draft.fileName);
    if (!file) return refuse(UNSUPPORTED_FILE);
    if (size > maxBytes(file.type)) return refuse(TOO_LARGE[file.type]);

    // The upload address still works for a while, so the file is moved out of
    // its reach first. What is checked is then exactly what gets posted.
    const claimed = await prisma.sharedDraft.updateMany({
      where: { id: draft.id, finalPath: null },
      data: { finalPath: path },
    });
    if (!claimed.count) throw new SharedError("This file is already being checked.");
    let bytes: Uint8Array;
    try {
      await moveSharedObject(draft.storagePath, path);
      bytes = await readSharedObject(path);
    } catch (error) {
      console.error("[shared] upload could not be read", error);
      return refuse("The file didn't arrive. Please upload it again.");
    }
    const check = await checkSharedFile(draft.fileName, bytes);
    if (!check.ok) return refuse(check.error);
    const contentHash = sha256(bytes);
    const title = draft.fileName.slice(0, draft.fileName.lastIndexOf(".")).trim().slice(0, TITLE_MAX) || draft.fileName;
    const saved = await prisma.sharedDraft.updateMany({
      // Unless it was cancelled in the meantime.
      where: { id: draft.id, finalPath: path },
      data: {
        type: check.type,
        mimeType: check.mime,
        size: bytes.length,
        contentHash,
        title,
        preview: check.preview,
        checkedAt: new Date(),
      },
    });
    if (!saved.count) return refuse(DRAFT_GONE);
    return {
      draftId: draft.id,
      type: check.type,
      title,
      preview: check.preview,
      duplicate: await findDuplicate(access, contentHash),
    };
  }, "The file could not be checked. Please try again.");
}

/** Reads a link and, when it is safe to, its page's title and image. */
export async function createSharedLink(rawUrl: unknown): Promise<SharedResult<SharedDraftView & { url: string }>> {
  return runShared(async () => {
    const access = await requireShared("shared.post");
    const link = typeof rawUrl === "string" ? parseSharedLink(rawUrl) : null;
    if (!link) throw new SharedError("Enter a link that starts with https:// or http://.");
    await limitDrafts(access);
    const draft = await prisma.sharedDraft.create({
      data: { familyId: access.familyId, memberId: access.memberId, type: "LINK", url: link.url },
      select: { id: true },
    });
    const found = await fetchLinkPreview(link);
    const contentHash = sha256(link.key);
    const title = found.title ?? link.domain.slice(0, TITLE_MAX);
    const preview: SharedPreview = link.youtubeId ? { youtubeId: link.youtubeId } : {};
    let imagePath: string | null = null;
    if (found.image) {
      const path = newSharedPath(access.familyId, `image.${found.image.ext}`);
      // Recorded before it is stored, so cleanup always knows about it.
      await prisma.sharedDraft.update({ where: { id: draft.id }, data: { imagePath: path } });
      imagePath = await storeSharedImage(path, found.image.bytes, found.image.mime).then(
        () => path,
        () => null,
      );
    }
    await prisma.sharedDraft.update({
      where: { id: draft.id },
      data: {
        contentHash,
        title,
        preview,
        imagePath,
        imageMime: imagePath ? found.image!.mime : null,
        imageSize: imagePath ? found.image!.bytes.length : null,
        checkedAt: new Date(),
      },
    });
    tidyShared(access.familyId);
    return {
      draftId: draft.id,
      type: "LINK" as const,
      title,
      url: link.url,
      preview,
      duplicate: await findDuplicate(access, contentHash),
    };
  }, "The link could not be added. Please try again.");
}

/** Cancel: removes what was uploaded. The row goes with the daily cleanup. */
export async function cancelSharedDraft(rawId: string): Promise<SharedResult> {
  return runShared(async () => {
    const access = await requireShared("shared.post");
    const draft = await ownDraft(access, rawId);
    await prisma.sharedDraft.update({ where: { id: draft.id }, data: { checkedAt: null, finalPath: null } });
    await discardSharedObjects([draft.storagePath, draft.finalPath, draft.imagePath].filter((path) => path !== null));
  });
}

// --- Posts -------------------------------------------------------------------

const settingsSchema = z.object({
  title: z.string().trim().min(1, "Please enter a title.").max(TITLE_MAX, "Titles can have up to 200 characters."),
  description: z
    .string()
    .trim()
    .max(DESCRIPTION_MAX, "Descriptions can have up to 2,000 characters.")
    .nullish()
    .transform((value) => value || null),
  category: z.enum(SHARED_CATEGORIES).default("OTHER"),
  tags: z
    .array(
      z
        .string()
        .transform((tag) => tag.trim().replace(/^#+/, "").trim().toLowerCase())
        .pipe(z.string().max(TAG_MAX_LENGTH, "Tags can have up to 30 characters.")),
    )
    .max(50)
    .default([])
    .transform((tags) => [...new Set(tags.filter(Boolean))])
    .pipe(z.array(z.string()).max(TAGS_MAX, "Use up to 5 tags.")),
  audience: z.enum(["FAMILY", "MEMBERS"]).default("FAMILY"),
  memberIds: z.array(z.string().uuid()).max(100).default([]),
  allowDownload: z.boolean().default(true),
});
type Settings = z.infer<typeof settingsSchema>;

/** The chosen members, all of whom the author must be able to pick. */
async function checkedAudience(access: SharedAccess, settings: Settings): Promise<string[]> {
  if (settings.audience === "FAMILY") return [];
  const ids = [...new Set(settings.memberIds)].filter((id) => id !== access.memberId);
  if (!ids.length) throw new SharedError("Choose at least one person.");
  const found = await prisma.familyMember.count({
    where: { id: { in: ids }, familyId: access.familyId, status: "ACTIVE", ...visibleMemberFilter(access.internalRole) },
  });
  if (found !== ids.length) throw new SharedError("Someone you picked isn't available.");
  return ids;
}

/** Audience members who may open the section, so nobody else is notified. */
async function readers(tx: Prisma.TransactionClient, familyId: string, memberIds: string[] | null) {
  const members = await tx.familyMember.findMany({
    where: { familyId, status: "ACTIVE", ...(memberIds ? { id: { in: memberIds } } : {}) },
    select: { id: true, userId: true, internalRole: true, grants: { select: { permission: true, granted: true } } },
  });
  return members.filter((member) =>
    hasPermission(
      {
        internalRole: member.internalRole,
        grants: Object.fromEntries(member.grants.map((g) => [g.permission, g.granted])),
        membershipActive: true,
      },
      "shared.read",
    ),
  );
}

const linkTo = (id: string) => `/shared/${id}`;

/** Takes a checked draft, once: two requests can't both post it. */
async function claimDraft(tx: Prisma.TransactionClient, access: SharedAccess, id: string) {
  const claimed = await tx.sharedDraft.deleteMany({
    where: { id, memberId: access.memberId, checkedAt: { not: null } },
  });
  if (!claimed.count) throw new SharedError(DRAFT_GONE);
}

type Draft = Awaited<ReturnType<typeof ownDraft>>;
const fileBlob = (draft: Draft): Prisma.FileBlobCreateInput => ({
  familyId: draft.familyId,
  bucket: SHARED_BUCKET,
  storagePath: draft.finalPath!,
  fileName: draft.fileName!,
  mimeType: draft.mimeType!,
  size: draft.size!,
  category: "DOCUMENT",
});

export async function publishShared(rawInput: unknown): Promise<SharedResult<{ id: string }>> {
  return runShared(async () => {
    const access = await requireShared("shared.post");
    const input = settingsSchema.extend({ draftId, notify: z.boolean().default(true) }).parse(rawInput);
    const draft = await ownDraft(access, input.draftId);
    if (!draft.checkedAt || !draft.contentHash) throw new SharedError("This file hasn't been checked yet.");
    const memberIds = await checkedAudience(access, input);
    const t = await getT();
    const post = await prisma.$transaction(async (tx) => {
      await claimDraft(tx, access, draft.id);
      const created = await tx.sharedPost.create({
        data: {
          family: { connect: { id: access.familyId } },
          author: { connect: { id: access.memberId } },
          type: draft.type,
          title: input.title,
          description: input.description,
          category: input.category,
          tags: input.tags,
          url: draft.url,
          contentHash: draft.contentHash!,
          preview: draft.preview ?? {},
          audience: input.audience,
          allowDownload: input.allowDownload,
          members: { create: memberIds.map((memberId) => ({ memberId })) },
          ...(draft.type === "LINK" ? {} : { blob: { create: fileBlob(draft) } }),
          ...(draft.imagePath
            ? {
                image: {
                  create: {
                    familyId: access.familyId,
                    bucket: SHARED_BUCKET,
                    storagePath: draft.imagePath,
                    fileName: "preview",
                    mimeType: draft.imageMime ?? "image/jpeg",
                    size: draft.imageSize ?? 0,
                    category: "IMAGE" as const,
                  },
                },
              }
            : {}),
        },
        select: { id: true },
      });
      if (input.notify) {
        const people = await readers(tx, access.familyId, input.audience === "FAMILY" ? null : memberIds);
        await notifyFamily(tx, {
          familyId: access.familyId,
          actorUserId: access.user.id,
          memberIds: people.map((member) => member.id),
          category: "shared",
          type: NOTIFICATION_TYPES.SHARED_POST_CREATED,
          title: t("New in the shared section"),
          body: input.title,
          link: linkTo(created.id),
        });
      }
      return created;
    });
    refresh();
    return post;
  }, "This could not be shared. Please try again.");
}

/** Only the author edits a post, whatever anyone else's role is. */
async function ownPost(access: SharedAccess, rawId: string) {
  const post = await prisma.sharedPost.findFirst({
    where: { AND: [visiblePosts(access)], id: postId.parse(rawId), deletedAt: null },
    select: { id: true, type: true, authorMemberId: true },
  });
  if (!post) throw new SharedError(NOT_FOUND);
  if (post.authorMemberId !== access.memberId) throw new SharedError("Only the author can change this post.");
  return post;
}

export async function updateShared(rawId: string, rawInput: unknown): Promise<SharedResult> {
  return runShared(async () => {
    const access = await requireShared("shared.post");
    const post = await ownPost(access, rawId);
    const input = settingsSchema.parse(rawInput);
    const memberIds = await checkedAudience(access, input);
    await prisma.$transaction(async (tx) => {
      await tx.sharedPost.update({
        where: { id: post.id, authorMemberId: access.memberId, deletedAt: null },
        data: {
          title: input.title,
          description: input.description,
          category: input.category,
          tags: input.tags,
          audience: input.audience,
          allowDownload: input.allowDownload,
          members: { deleteMany: {}, create: memberIds.map((memberId) => ({ memberId })) },
        },
      });
      if (input.audience === "MEMBERS") {
        // Whoever can't see the post any more shouldn't keep its title either.
        const people = await readers(tx, access.familyId, memberIds);
        await tx.notification.deleteMany({
          where: { familyId: access.familyId, link: linkTo(post.id), userId: { notIn: people.map((p) => p.userId) } },
        });
      }
    });
    refresh(post.id);
  }, "Your changes could not be saved. Please try again.");
}

/** Swaps the file for another checked one of the same kind. */
export async function replaceSharedFile(rawId: string, rawDraftId: string): Promise<SharedResult> {
  return runShared(async () => {
    const access = await requireShared("shared.post");
    const post = await ownPost(access, rawId);
    const draft = await ownDraft(access, rawDraftId);
    if (!draft.checkedAt || !draft.contentHash) throw new SharedError("This file hasn't been checked yet.");
    if (post.type === "LINK" || draft.type !== post.type)
      throw new SharedError("Replace a document with a document, and code with code.");
    await prisma.$transaction(
      async (tx) => {
        await claimDraft(tx, access, draft.id);
        const current = await tx.sharedPost.findFirst({
          where: { id: post.id, authorMemberId: access.memberId, deletedAt: null },
          select: { blobId: true, contentHash: true, blob: { select: { createdAt: true } } },
        });
        if (!current?.blobId || !current.blob) throw new SharedError(NOT_FOUND);
        const blob = await tx.fileBlob.create({ data: fileBlob(draft), select: { id: true } });
        await tx.sharedPost.update({
          where: { id: post.id },
          data: { blobId: blob.id, contentHash: draft.contentHash!, preview: draft.preview ?? {} },
        });
        await tx.sharedPostVersion.create({
          data: {
            postId: post.id,
            blobId: current.blobId,
            contentHash: current.contentHash,
            uploadedAt: current.blob.createdAt,
            expiresAt: new Date(Date.now() + KEEP_DAYS * 86_400_000),
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    refresh(post.id);
  }, "The file could not be replaced. Please try again.");
}

export async function setSharedPinned(rawId: string, pinned: boolean): Promise<SharedResult> {
  return runShared(async () => {
    const access = await requireShared("shared.pin");
    const id = postId.parse(rawId);
    const changed = await prisma.sharedPost.updateMany({
      where: { AND: [visiblePosts(access)], id, deletedAt: null },
      data: { pinnedAt: pinned === true ? new Date() : null },
    });
    if (!changed.count) throw new SharedError(NOT_FOUND);
    refresh(id);
  });
}

/** For the audit log. No title: its readers may not be in the audience. */
const audit = (access: SharedAccess, action: "shared.delete" | "shared.restore", targetId: string) =>
  ({
    familyId: access.familyId,
    actorMemberId: access.memberId,
    // No actorRole: it would name a Hidden Admin to the log's readers.
    action,
    targetType: "shared_post",
    targetId,
  }) satisfies Prisma.AuditLogUncheckedCreateInput;

export async function deleteShared(rawId: string): Promise<SharedResult> {
  return runShared(async () => {
    const access = await requireShared();
    const id = postId.parse(rawId);
    await prisma.$transaction(async (tx) => {
      const post = await tx.sharedPost.findFirst({
        where: { AND: [visiblePosts(access)], id, deletedAt: null },
        select: { authorMemberId: true },
      });
      if (!post) throw new SharedError(NOT_FOUND);
      const mine = post.authorMemberId === access.memberId;
      if (!mine && !hasPermission(access.membership, "shared.delete_any"))
        throw new SharedError("You can only delete your own posts.");
      const removed = await tx.sharedPost.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: new Date(), deletedByMemberId: access.memberId, moderated: !mine },
      });
      if (!removed.count) throw new SharedError(NOT_FOUND);
      await tx.notification.deleteMany({ where: { familyId: access.familyId, link: linkTo(id) } });
      if (!mine) await tx.auditLog.create({ data: audit(access, "shared.delete", id) });
    });
    tidyShared(access.familyId);
    refresh(id);
  }, "This could not be deleted. Please try again.");
}

export async function restoreShared(rawId: string): Promise<SharedResult> {
  return runShared(async () => {
    const access = await requireShared();
    const id = postId.parse(rawId);
    await prisma.$transaction(async (tx) => {
      const post = await tx.sharedPost.findFirst({
        where: { AND: [restorablePosts(access)], id },
        select: { authorMemberId: true },
      });
      if (!post) throw new SharedError(NOT_FOUND);
      const restored = await tx.sharedPost.updateMany({
        where: { AND: [restorablePosts(access)], id },
        data: { deletedAt: null, deletedByMemberId: null, moderated: false },
      });
      if (!restored.count) throw new SharedError(NOT_FOUND);
      if (post.authorMemberId !== access.memberId)
        await tx.auditLog.create({ data: audit(access, "shared.restore", id) });
    });
    refresh(id);
  }, "This could not be restored. Please try again.");
}

const fileSchema = z.object({
  id: postId,
  mode: z.enum(["view", "download"]).default("view"),
  versionId: z.string().uuid(NOT_FOUND).optional(),
});

/** A short-lived address for one file, checked afresh every time. */
export async function openSharedFile(
  rawInput: unknown,
): Promise<SharedResult<{ url: string; name: string; mime: string; size: number; preview: SharedPreview }>> {
  return runShared(async () => {
    const access = await requireShared();
    const input = fileSchema.parse(rawInput);
    const blob = { select: { storagePath: true, fileName: true, mimeType: true, size: true } } as const;
    const post = await prisma.sharedPost.findFirst({
      where: { AND: [visiblePosts(access)], id: input.id, deletedAt: null },
      select: { authorMemberId: true, allowDownload: true, preview: true, blob },
    });
    if (!post) throw new SharedError(NOT_FOUND);
    // Without downloads, only files the app can show are handed out at all.
    const kind = post.blob && sharedFileType(post.blob.fileName);
    const viewable = kind && (kind.text || kind.mime === "application/pdf");
    if (!post.allowDownload && post.authorMemberId !== access.memberId && (input.mode === "download" || !viewable))
      throw new SharedError("The author turned off downloads for this file.");
    let file = post.blob;
    if (input.versionId) {
      if (!canOpenVersions(access, post.authorMemberId)) throw new SharedError(NOT_FOUND);
      const version = await prisma.sharedPostVersion.findFirst({
        where: { id: input.versionId, postId: input.id, expiresAt: { gt: new Date() } },
        select: { blob },
      });
      file = version?.blob ?? null;
    }
    if (!file) throw new SharedError(NOT_FOUND);
    return {
      url: await signSharedFile(file.storagePath, file.fileName, input.mode),
      name: file.fileName,
      mime: file.mimeType,
      size: file.size,
      preview: input.versionId ? {} : ((post.preview ?? {}) as SharedPreview),
    };
  }, "The file could not be opened. Please try again.");
}
