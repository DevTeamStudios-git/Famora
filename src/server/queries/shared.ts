import "server-only";

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { prisma } from "@/lib/prisma/client";
import { extensionOf, SHARED_CATEGORIES, SHARED_SORTS, type SharedPreview } from "@/lib/shared/config";
import { parseSharedLink } from "@/lib/shared/links";
import { signSharedImages } from "@/lib/storage/shared-files";
import {
  keepSince,
  NOT_FOUND,
  requireShared,
  sharedAccessOrNull,
  SharedError,
  visiblePosts,
  type SharedAccess,
} from "@/server/shared/access";
import { tidyShared } from "@/server/shared/cleanup";

export const SHARED_PAGE_SIZE = 24;

/**
 * What a screen gets. It never holds a role, a member id or who removed a
 * post, so nothing in it can point to a Hidden Admin.
 */
export type SharedCard = {
  id: string;
  type: "DOCUMENT" | "CODE" | "LINK";
  title: string;
  description: string | null;
  category: (typeof SHARED_CATEGORIES)[number];
  tags: string[];
  /** Null once the author has left the family. */
  author: { name: string; avatarUrl: string | null } | null;
  mine: boolean;
  createdAt: string;
  restricted: boolean;
  pinned: boolean;
  link: { url: string; domain: string; secure: boolean } | null;
  file: { name: string; ext: string; size: number } | null;
  preview: SharedPreview;
  imageUrl: string | null;
  can: { edit: boolean; delete: boolean; pin: boolean; download: boolean };
};

export type SharedDetail = SharedCard & {
  allowDownload: boolean;
  /** Who can see it: only the author is told. */
  audience: { id: string; name: string }[] | null;
  versions: { id: string; uploadedAt: string; replacedAt: string; name: string; size: number; canOpen: boolean }[];
};

export type DeletedSharedPost = {
  id: string;
  type: SharedCard["type"];
  title: string;
  mine: boolean;
  deletedAt: string;
  /** Shown as "Removed by a family administrator". Never says who. */
  byAdministrator: boolean;
  canRestore: boolean;
};

const cardSelect = {
  id: true,
  type: true,
  title: true,
  description: true,
  category: true,
  tags: true,
  url: true,
  preview: true,
  audience: true,
  allowDownload: true,
  pinnedAt: true,
  createdAt: true,
  authorMemberId: true,
  author: { select: { user: { select: { displayName: true, avatarUrl: true } } } },
  blob: { select: { fileName: true, size: true } },
  image: { select: { storagePath: true } },
} satisfies Prisma.SharedPostSelect;
type CardRow = Prisma.SharedPostGetPayload<{ select: typeof cardSelect }>;

function toCard(row: CardRow, access: SharedAccess, images: Map<string, string>): SharedCard {
  const mine = row.authorMemberId === access.memberId;
  const link = row.url ? parseSharedLink(row.url) : null;
  const can = (permission: Parameters<typeof hasPermission>[1]) => hasPermission(access.membership, permission);
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    description: row.description,
    category: row.category,
    tags: row.tags,
    author: row.author ? { name: row.author.user.displayName, avatarUrl: row.author.user.avatarUrl } : null,
    mine,
    createdAt: row.createdAt.toISOString(),
    restricted: row.audience === "MEMBERS",
    pinned: row.pinnedAt !== null,
    link: link ? { url: link.url, domain: link.domain, secure: link.secure } : null,
    file: row.blob ? { name: row.blob.fileName, ext: extensionOf(row.blob.fileName), size: row.blob.size } : null,
    preview: (row.preview ?? {}) as SharedPreview,
    imageUrl: (row.image && images.get(row.image.storagePath)) ?? null,
    can: {
      edit: mine && can("shared.post"),
      delete: mine || can("shared.delete_any"),
      pin: can("shared.pin"),
      download: row.blob !== null && (row.allowDownload || mine),
    },
  };
}

const imagePaths = (rows: CardRow[]) => rows.flatMap((row) => (row.image ? [row.image.storagePath] : []));

/** Matches a post's title, description or one of its tags. */
const matching = (text: string): Prisma.SharedPostWhereInput => ({
  OR: [
    { title: { contains: text, mode: "insensitive" } },
    { description: { contains: text, mode: "insensitive" } },
    { tags: { has: text.replace(/^#/, "").toLowerCase() } },
  ],
});

const filterSchema = z.object({
  search: z.string().trim().max(100).catch("").default(""),
  type: z.enum(["DOCUMENT", "CODE", "LINK"]).optional().catch(undefined),
  category: z.enum(SHARED_CATEGORIES).optional().catch(undefined),
  sort: z.enum(SHARED_SORTS).catch("newest").default("newest"),
  page: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
});

export async function listShared(rawFilter: unknown = {}): Promise<{ items: SharedCard[]; page: number; hasMore: boolean }> {
  const access = await requireShared();
  const filter = filterSchema.parse(rawFilter);
  const rows = await prisma.sharedPost.findMany({
    where: {
      AND: [visiblePosts(access), filter.search ? matching(filter.search) : {}],
      deletedAt: null,
      type: filter.type,
      category: filter.category,
    },
    select: cardSelect,
    orderBy: [
      { pinnedAt: { sort: "desc", nulls: "last" } },
      filter.sort === "title" ? { title: "asc" } : { createdAt: filter.sort === "oldest" ? "asc" : "desc" },
      { id: "asc" },
    ],
    skip: (filter.page - 1) * SHARED_PAGE_SIZE,
    take: SHARED_PAGE_SIZE + 1,
  });
  tidyShared(access.familyId);
  const items = rows.slice(0, SHARED_PAGE_SIZE);
  const images = await signSharedImages(imagePaths(items));
  return {
    items: items.map((row) => toCard(row, access, images)),
    page: filter.page,
    hasMore: rows.length > SHARED_PAGE_SIZE,
  };
}

export async function getShared(rawId: string): Promise<SharedDetail> {
  const access = await requireShared();
  const id = z.string().uuid(NOT_FOUND).parse(rawId);
  const row = await prisma.sharedPost.findFirst({
    where: { AND: [visiblePosts(access)], id, deletedAt: null },
    select: {
      ...cardSelect,
      members: {
        where: { member: { status: "ACTIVE", ...visibleMemberFilter(access.internalRole) } },
        select: { memberId: true, member: { select: { user: { select: { displayName: true } } } } },
      },
      versions: {
        where: { expiresAt: { gt: new Date() } },
        orderBy: { replacedAt: "desc" },
        select: { id: true, uploadedAt: true, replacedAt: true, blob: { select: { fileName: true, size: true } } },
      },
    },
  });
  if (!row) throw new SharedError(NOT_FOUND);
  const card = toCard(row, access, await signSharedImages(imagePaths([row])));
  const canOpen = canOpenVersions(access, row.authorMemberId);
  return {
    ...card,
    allowDownload: row.allowDownload,
    audience:
      card.mine && card.restricted
        ? row.members.map((m) => ({ id: m.memberId, name: m.member.user.displayName }))
        : null,
    versions: row.versions.map((v) => ({
      id: v.id,
      uploadedAt: v.uploadedAt.toISOString(),
      replacedAt: v.replacedAt.toISOString(),
      // Others see only when it changed: the old file may hold a mistake.
      name: canOpen ? v.blob.fileName : "",
      size: canOpen ? v.blob.size : 0,
      canOpen,
    })),
  };
}

/** Replaced files open for the author, and for chiefs who can see the post. */
export const canOpenVersions = (access: SharedAccess, authorMemberId: string | null) =>
  authorMemberId === access.memberId || hasPermission(access.membership, "shared.delete_any");

/** Deleted posts from the last 30 days that concern this member. */
export async function listDeletedShared(): Promise<DeletedSharedPost[]> {
  const access = await requireShared();
  const mayRestoreAny = hasPermission(access.membership, "shared.delete_any");
  const rows = await prisma.sharedPost.findMany({
    where: {
      AND: [visiblePosts(access), mayRestoreAny ? {} : { authorMemberId: access.memberId }],
      deletedAt: { gt: keepSince() },
    },
    select: { id: true, type: true, title: true, authorMemberId: true, deletedAt: true, moderated: true },
    orderBy: { deletedAt: "desc" },
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    mine: row.authorMemberId === access.memberId,
    deletedAt: row.deletedAt!.toISOString(),
    byAdministrator: row.moderated,
    canRestore: mayRestoreAny || !row.moderated,
  }));
}

/** For the family-wide search. Empty for anyone who can't open the section. */
export async function searchShared(rawQuery: string): Promise<{ id: string; title: string }[]> {
  const query = rawQuery.trim().slice(0, 100);
  if (query.length < 2) return [];
  const access = await sharedAccessOrNull();
  if (!access) return [];
  return prisma.sharedPost.findMany({
    where: { AND: [visiblePosts(access), matching(query)], deletedAt: null },
    select: { id: true, title: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
}

/** Everyone the caller may choose as a post's audience, besides themselves. */
export async function listSharedAudience(): Promise<{ id: string; name: string; avatarUrl: string | null }[]> {
  const access = await requireShared("shared.post");
  const members = await prisma.familyMember.findMany({
    where: {
      familyId: access.familyId,
      status: "ACTIVE",
      id: { not: access.memberId },
      ...visibleMemberFilter(access.internalRole),
    },
    select: { id: true, user: { select: { displayName: true, avatarUrl: true } } },
    orderBy: { user: { displayName: "asc" } },
  });
  return members.map((m) => ({ id: m.id, name: m.user.displayName, avatarUrl: m.user.avatarUrl }));
}

