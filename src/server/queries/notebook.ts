import "server-only";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { prisma } from "@/lib/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { notebookScopeSchema, type NotebookData, type NotebookScope } from "@/lib/notebook";
import { notebookAccess, notebookInclude, pageWhere, projectNote } from "@/server/notebook-access";

export async function loadNotebook(scope: NotebookScope): Promise<NotebookData> {
  notebookScopeSchema.parse(scope);
  const access = await notebookAccess(scope);
  const [pages, members] = await Promise.all([
    prisma.notebookPage.findMany({ where: pageWhere(scope, access), include: notebookInclude, orderBy: [{ isPinned: "desc" }, { updatedAt: "desc" }], take: 500 }),
    scope === "personal" ? prisma.familyMember.findMany({ where: { familyId: access.familyId, status: "ACTIVE", ...visibleMemberFilter(access.internalRole), id: { not: access.memberId } }, select: { id: true, user: { select: { preferredName: true, displayName: true } } }, orderBy: { joinedAt: "asc" } }) : [],
  ]);
  return { scope, canCreate: scope === "personal" || hasPermission(access.membership, "notebook.family_create"), pages: pages.map(page => projectNote(page, access)), members: members.map(member => ({ id: member.id, name: member.user.preferredName || member.user.displayName })) };
}
