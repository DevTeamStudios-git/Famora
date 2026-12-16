import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { normalizeNoteContent, type NotebookRecord, type NotebookScope } from "@/lib/notebook";
import { requireAccess } from "@/server/workspace-access";
import { documentText, textDocument } from "@/lib/workspace";

export async function notebookAccess(scope: NotebookScope) {
  return requireAccess(scope === "personal" ? "notebook.personal" : "notebook.family_read", "notebook");
}
export type NoteAccess = Awaited<ReturnType<typeof notebookAccess>>;
export function notebookWhere(scope: NotebookScope, access: NoteAccess): Prisma.NotebookWhereInput {
  return scope === "family" ? { type: "FAMILY", familyId: access.familyId } : {
    type: "PERSONAL",
    OR: [
      { ownerId: access.user.id },
      { owner: { memberships: { some: { familyId: access.familyId, status: "ACTIVE" } } } },
    ],
  };
}
export function pageWhere(scope: NotebookScope, access: NoteAccess): Prisma.NotebookPageWhereInput {
  return scope === "family" ? { notebook: notebookWhere(scope, access) } : {
    notebook: notebookWhere(scope, access),
    OR: [ { notebook: { ownerId: access.user.id } }, { deletedAt: null, status: { not: "TRASHED" }, shares: { some: { memberId: access.memberId } } } ],
  };
}
export const notebookInclude = {
  notebook: { select: { ownerId: true, type: true, familyId: true } },
  tags: { select: { name: true } },
  shares: { include: { member: { select: { id: true, status: true, familyId: true, internalRole: true, user: { select: { displayName: true, preferredName: true } } } } } },
} satisfies Prisma.NotebookPageInclude;
export type NoteRow = Prisma.NotebookPageGetPayload<{ include: typeof notebookInclude }>;
export function notePermissions(page: NoteRow, access: NoteAccess) {
  const own = page.notebook.type === "PERSONAL" && page.notebook.ownerId === access.user.id;
  const family = page.notebook.type === "FAMILY" && page.notebook.familyId === access.familyId;
  return {
    isOwner: own,
    canEdit: own || (family ? hasPermission(access.membership, "notebook.family_update") : page.shares.some(share => share.memberId === access.memberId && share.canEdit)),
    canDelete: own || (family && hasPermission(access.membership, "notebook.family_delete")),
  };
}
export function projectNote(page: NoteRow, access: NoteAccess): NotebookRecord {
  const permissions = notePermissions(page, access);
  let content;
  try { content = normalizeNoteContent(page.content); } catch { content = textDocument(documentText(page.content)); }
  return {
    id: page.id, title: page.title, content, tags: page.tags.map(tag => tag.name),
    status: page.deletedAt ? "TRASHED" : page.status, isPinned: page.isPinned, isFavorite: page.isFavorite,
    isShared: page.isShared, createdAt: page.createdAt.toISOString(), updatedAt: page.updatedAt.toISOString(), ...permissions,
    shares: permissions.isOwner ? page.shares.filter(share => share.member.status === "ACTIVE" && share.member.familyId === access.familyId && (access.internalRole === "HIDDEN_ADMIN" || share.member.internalRole !== "HIDDEN_ADMIN")).map(share => ({ memberId: share.memberId, name: share.member.user.preferredName || share.member.user.displayName, canEdit: share.canEdit })) : [],
  };
}
