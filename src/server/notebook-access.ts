import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { normalizeNoteContent, noteTagsSchema, type NoteNode, type NotebookScope } from "@/lib/notebook";
import { canEditNote, type NoteFields, type NoteRole, type RemoteNote } from "@/lib/notes/records";
import { commentTextSchema, type NoteComment } from "@/lib/notes/organise";
import { NOTE_KINDS, notePropsSchema } from "@/lib/notes/props";
import { sealedSchema } from "@/lib/notes/seal";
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
/** The only notes this member may know about. */
export function pageWhere(scope: NotebookScope, access: NoteAccess): Prisma.NotebookPageWhereInput {
  return scope === "family" ? { notebook: notebookWhere(scope, access) } : {
    notebook: notebookWhere(scope, access),
    OR: [ { notebook: { ownerId: access.user.id } }, { deletedAt: null, status: { not: "TRASHED" }, shares: { some: { memberId: access.memberId } } } ],
  };
}
/** Enough to know what a member may do with a note. */
export const noteRoleSelect = {
  id: true, rev: true,
  notebook: { select: { ownerId: true, type: true, familyId: true } },
  shares: { select: { memberId: true, canEdit: true, canComment: true } },
} satisfies Prisma.NotebookPageSelect;
type RoleRow = Prisma.NotebookPageGetPayload<{ select: typeof noteRoleSelect }>;
export const notebookInclude = {
  notebook: { select: { ownerId: true, type: true, familyId: true } },
  tags: { select: { name: true } },
  comments: { orderBy: { createdAt: "asc" } },
  shares: { include: { member: { select: { id: true, status: true, familyId: true, internalRole: true, user: { select: { displayName: true, preferredName: true } } } } } },
} satisfies Prisma.NotebookPageInclude;
export type NoteRow = Prisma.NotebookPageGetPayload<{ include: typeof notebookInclude }>;

export const shareRole = (share: { canEdit: boolean; canComment: boolean }) =>
  share.canEdit ? "editor" as const : share.canComment ? "commenter" as const : "viewer" as const;

export function notePermissions(page: RoleRow, access: NoteAccess) {
  const own = page.notebook.type === "PERSONAL" && page.notebook.ownerId === access.user.id;
  const family = page.notebook.type === "FAMILY" && page.notebook.familyId === access.familyId;
  const share = page.shares.find((grant) => grant.memberId === access.memberId);
  const role: NoteRole = own ? "owner"
    : family ? (hasPermission(access.membership, "notebook.family_update") ? "editor" : "viewer")
    : share ? shareRole(share) : "viewer";
  return {
    role,
    canEdit: canEditNote(role),
    /** Pinning, archiving and the like: in a personal notebook its owner's. */
    canOrganize: own || (family && role === "editor"),
    canDelete: own || (family && hasPermission(access.membership, "notebook.family_delete")),
  };
}
export const noteStamp = (page: RoleRow, access: NoteAccess) => {
  const { role, canDelete } = notePermissions(page, access);
  return `${page.rev}.${role}${canDelete ? ".delete" : ""}`;
};

const sealedOf = (value: unknown) => sealedSchema.safeParse(value).data ?? null;
/** `readable` is false for a note this version cannot show in full. */
export function noteFields(page: Pick<NoteRow, "title" | "content" | "sealed" | "tags" | "status" | "deletedAt" | "isPinned" | "isFavorite" | "kind" | "props">): { fields: NoteFields; readable: boolean } {
  const locked = page.sealed !== null;
  const sealed = sealedOf(page.sealed);
  let content: NoteNode | null = null;
  let readable = !locked || sealed !== null;
  if (!locked) {
    try { content = normalizeNoteContent(page.content); }
    catch { content = textDocument(documentText(page.content)); readable = false; }
  }
  return {
    readable,
    fields: {
      title: page.title, content: locked && !sealed ? textDocument("") : content, sealed,
      tags: locked ? [] : noteTagsSchema.safeParse(page.tags.map((tag) => tag.name)).data ?? [],
      status: page.deletedAt ? "TRASHED" : page.status, isPinned: page.isPinned, isFavorite: page.isFavorite,
      kind: NOTE_KINDS.find((kind) => kind === page.kind) ?? "document", props: notePropsSchema.safeParse(page.props).data ?? {},
    },
  };
}
/** `names` holds only the members this one may know about. */
function projectComments(page: NoteRow, access: NoteAccess, names: Map<string, string>): NoteComment[] {
  return page.comments.map((comment) => ({
    id: comment.id, parentId: comment.parentId, memberId: comment.memberId, name: names.get(comment.memberId) ?? "",
    text: comment.sealed ? null : commentTextSchema.safeParse(comment.text).data ?? { body: "…", anchor: null },
    sealed: sealedOf(comment.sealed), resolved: comment.resolvedAt !== null, createdAt: comment.createdAt.toISOString(), mine: comment.memberId === access.memberId,
  }));
}
export function projectNote(page: NoteRow, access: NoteAccess, names: Map<string, string> = new Map()): RemoteNote {
  const { role, canDelete } = notePermissions(page, access);
  return {
    id: page.id, scope: page.notebook.type === "FAMILY" ? "family" : "personal",
    rev: page.rev, stamp: noteStamp(page, access), role, canDelete, ...noteFields(page), comments: projectComments(page, access, names),
    isShared: page.isShared, createdAt: page.createdAt.toISOString(), updatedAt: page.updatedAt.toISOString(),
    shares: role === "owner" ? page.shares.filter(share => share.member.status === "ACTIVE" && share.member.familyId === access.familyId && (access.internalRole === "HIDDEN_ADMIN" || share.member.internalRole !== "HIDDEN_ADMIN")).map(share => ({ memberId: share.memberId, name: share.member.user.preferredName || share.member.user.displayName, role: shareRole(share) })) : [],
  };
}
