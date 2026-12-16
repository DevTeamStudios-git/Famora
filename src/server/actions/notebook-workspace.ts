"use server";
import { z } from "zod";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import { noteContentSchema, noteTagsSchema, notebookScopeSchema, type NotebookRecord, type NotebookScope } from "@/lib/notebook";
import { notebookAccess, notebookInclude, notePermissions, pageWhere, projectNote } from "@/server/notebook-access";
import type { Prisma } from "@/generated/prisma/client";

type NoteResult = { page?: NotebookRecord; error?: string };
const identity = z.object({ scope: notebookScopeSchema, id: z.string().uuid(), expectedUpdatedAt: z.string().datetime() });
const saveSchema = identity.omit({ id: true, expectedUpdatedAt: true }).extend({ id: z.string().uuid().optional(), expectedUpdatedAt: z.string().datetime().optional(), title: z.string().trim().min(1, "Give your note a title.").max(200), content: noteContentSchema, tags: noteTagsSchema });
function refresh() { revalidatePath("/notebook"); revalidatePath("/notebook/personal"); }
function errorMessage(error: unknown) { return error instanceof z.ZodError ? error.issues[0]?.message || "Invalid note." : error instanceof Error ? error.message : "Could not save the note."; }
const conflict = () => new Error("This note changed since you opened it. Your draft is safe. Close and reopen the note to load the latest version before saving.");

export async function saveNotebookPage(raw: z.input<typeof saveSchema>): Promise<NoteResult> {
  try {
    const input = saveSchema.parse(raw);
    const access = await notebookAccess(input.scope);
    const page = await prisma.$transaction(async tx => {
      if (input.id) {
        const previous = await tx.notebookPage.findFirst({ where: { id: input.id, ...pageWhere(input.scope, access), deletedAt: null, status: { not: "TRASHED" } }, include: notebookInclude });
        if (!previous || !notePermissions(previous, access).canEdit) throw new Error("You cannot edit this note.");
        if (!input.expectedUpdatedAt || previous.updatedAt.toISOString() !== input.expectedUpdatedAt) throw conflict();
        const saved = await tx.notebookPage.updateMany({ where: { id: input.id, updatedAt: new Date(input.expectedUpdatedAt) }, data: { title: input.title, content: input.content as Prisma.InputJsonValue, updatedByMemberId: access.memberId, updatedAt: new Date() } });
        if (saved.count !== 1) throw conflict();
        await tx.notebookPageVersion.create({ data: { pageId: input.id, editorMemberId: access.memberId, content: previous.content as Prisma.InputJsonValue } });
        await tx.pageTag.deleteMany({ where: { pageId: input.id } });
        if (input.tags.length) await tx.pageTag.createMany({ data: input.tags.map(name => ({ pageId: input.id!, name })) });
        return tx.notebookPage.findUniqueOrThrow({ where: { id: input.id }, include: notebookInclude });
      }
      if (input.scope === "family" && !hasPermission(access.membership, "notebook.family_create")) throw new Error("You cannot create family notes.");
      const notebook = input.scope === "personal" ? { type: "PERSONAL" as const, ownerId: access.user.id } : { type: "FAMILY" as const, familyId: access.familyId };
      const parent = await tx.notebook.findFirst({ where: notebook }) ?? await tx.notebook.create({ data: notebook });
      return tx.notebookPage.create({ data: { notebookId: parent.id, title: input.title, content: input.content as Prisma.InputJsonValue, createdByMemberId: access.memberId, tags: { create: input.tags.map(name => ({ name })) } }, include: notebookInclude });
    });
    refresh();
    return { page: projectNote(page, access) };
  } catch (error) { return { error: errorMessage(error) }; }
}

const changeSchema = identity.extend({ operation: z.enum(["pin", "favorite", "archive", "trash", "restore"]) });
export async function changeNotebookPage(raw: z.input<typeof changeSchema>): Promise<NoteResult> {
  try {
    const input = changeSchema.parse(raw), access = await notebookAccess(input.scope);
    const page = await prisma.$transaction(async tx => {
      const previous = await tx.notebookPage.findFirst({ where: { id: input.id, ...pageWhere(input.scope, access) }, include: notebookInclude });
      if (!previous) throw new Error("Note not found.");
      const permissions = notePermissions(previous, access);
      if (!(input.operation === "trash" || previous.status === "TRASHED" || previous.deletedAt ? permissions.canDelete : permissions.canEdit)) throw new Error("You cannot change this note.");
      if (previous.notebook.type === "PERSONAL" && !permissions.isOwner) throw new Error("Only the owner can organize this note.");
      const data: Prisma.NotebookPageUpdateManyMutationInput = { updatedAt: new Date(), updatedByMemberId: access.memberId };
      if (input.operation === "pin") data.isPinned = !previous.isPinned;
      if (input.operation === "favorite") data.isFavorite = !previous.isFavorite;
      if (input.operation === "archive") data.status = "ARCHIVED";
      if (input.operation === "trash") { data.status = "TRASHED"; data.deletedAt = new Date(); }
      if (input.operation === "restore") { data.status = "ACTIVE"; data.deletedAt = null; }
      const result = await tx.notebookPage.updateMany({ where: { id: input.id, updatedAt: new Date(input.expectedUpdatedAt) }, data });
      if (result.count !== 1) throw conflict();
      return tx.notebookPage.findUniqueOrThrow({ where: { id: input.id }, include: notebookInclude });
    });
    refresh(); return { page: projectNote(page, access) };
  } catch (error) { return { error: errorMessage(error) }; }
}

export async function shareNotebookPage(raw: { id: string; memberId: string; canEdit: boolean | null }): Promise<NoteResult> {
  try {
    const input = z.object({ id: z.string().uuid(), memberId: z.string().uuid(), canEdit: z.boolean().nullable() }).parse(raw);
    const access = await notebookAccess("personal");
    const page = await prisma.$transaction(async tx => {
      const previous = await tx.notebookPage.findFirst({ where: { id: input.id, notebook: { type: "PERSONAL", ownerId: access.user.id }, deletedAt: null } });
      if (!previous) throw new Error("Only the owner can share this note.");
      if (input.canEdit !== null) {
        const member = await tx.familyMember.findFirst({ where: { id: input.memberId, familyId: access.familyId, status: "ACTIVE", ...visibleMemberFilter(access.internalRole) } });
        if (!member || member.id === access.memberId) throw new Error("Choose an active family member.");
        await tx.sharedPageGrant.upsert({ where: { pageId_memberId: { pageId: input.id, memberId: input.memberId } }, create: { pageId: input.id, memberId: input.memberId, canEdit: input.canEdit }, update: { canEdit: input.canEdit } });
      } else await tx.sharedPageGrant.deleteMany({ where: { pageId: input.id, memberId: input.memberId } });
      const count = await tx.sharedPageGrant.count({ where: { pageId: input.id } });
      return tx.notebookPage.update({ where: { id: input.id }, data: { isShared: count > 0 }, include: notebookInclude });
    });
    refresh(); return { page: projectNote(page, access) };
  } catch (error) { return { error: errorMessage(error) }; }
}

export async function getNotebookHistory(scope: NotebookScope, id: string) {
  notebookScopeSchema.parse(scope); z.string().uuid().parse(id);
  const access = await notebookAccess(scope);
  const page = await prisma.notebookPage.findFirst({ where: { id, ...pageWhere(scope, access) }, select: { id: true } });
  if (!page) throw new Error("Note not found.");
  const versions = await prisma.notebookPageVersion.findMany({ where: { pageId: id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, content: true, createdAt: true } });
  return versions.map(version => ({ ...version, createdAt: version.createdAt.toISOString() }));
}
export async function restoreNotebookSnapshot(raw: z.input<typeof identity> & { versionId: string }): Promise<NoteResult> {
  try {
    const input = identity.extend({ versionId: z.string().uuid() }).parse(raw);
    const access = await notebookAccess(input.scope);
    const current = await prisma.notebookPage.findFirst({ where: { id: input.id, ...pageWhere(input.scope, access) }, include: notebookInclude });
    if (!current || !notePermissions(current, access).canEdit) throw new Error("You cannot restore this note.");
    const version = await prisma.notebookPageVersion.findFirst({ where: { id: input.versionId, pageId: input.id } });
    if (!version) throw new Error("Version not found.");
    return saveNotebookPage({ ...input, title: current.title, tags: current.tags.map(tag => tag.name), content: version.content });
  } catch (error) { return { error: errorMessage(error) }; }
}
