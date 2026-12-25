"use server";
// What a notebook needs a connection for. Writing goes through /api/notebook/sync.
import { z } from "zod";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { prisma } from "@/lib/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { notebookScopeSchema, type NotebookScope } from "@/lib/notebook";
import { EMPTY_NOTE, type NoteRole } from "@/lib/notes/records";
import { SEALED_CHARS, sealedSchema, type Sealed } from "@/lib/notes/seal";
import { notebookAccess, notebookInclude, notePermissions, pageWhere } from "@/server/notebook-access";
import { lockPage } from "@/server/notes/sync";

type Result<T> = { data: T; error?: undefined } | { error: string; data?: undefined };
const NOT_FOUND = "This note is no longer available.";
class Refused extends Error {}
/** Only messages meant for the member leave the server. */
async function answer<T>(work: () => Promise<T>): Promise<Result<T>> {
  try { return { data: await work() }; }
  catch (error) {
    if (error instanceof Refused) return { error: error.message };
    if (error instanceof z.ZodError) return { error: "Invalid request." };
    if (error instanceof Error && ["This tool is disabled for your family.", "You do not have permission to do this."].includes(error.message)) return { error: error.message };
    throw error;
  }
}

const shareSchema = z.object({ id: z.uuid(), memberId: z.uuid(), role: z.enum(["editor", "commenter", "viewer"]).nullable() });
export async function shareNote(raw: { id: string; memberId: string; role: Exclude<NoteRole, "owner"> | null }) {
  return answer(async () => {
    const input = shareSchema.parse(raw);
    const access = await notebookAccess("personal");
    await prisma.$transaction(async tx => {
      await lockPage(tx, input.id);
      const page = await tx.notebookPage.findFirst({ where: { id: input.id, notebook: { type: "PERSONAL", ownerId: access.user.id }, deletedAt: null } });
      if (!page) throw new Refused(NOT_FOUND);
      const place = { pageId: input.id, memberId: input.memberId };
      if (input.role) {
        if (page.sealed) throw new Refused("A locked note cannot be shared.");
        const member = await tx.familyMember.findFirst({ where: { id: input.memberId, familyId: access.familyId, status: "ACTIVE", ...visibleMemberFilter(access.internalRole) } });
        if (!member || member.id === access.memberId) throw new Refused("Choose an active family member.");
        const may = { canEdit: input.role === "editor", canComment: input.role === "commenter" };
        await tx.sharedPageGrant.upsert({ where: { pageId_memberId: place }, create: { ...place, ...may }, update: may });
      } else await tx.sharedPageGrant.deleteMany({ where: place });
      const count = await tx.sharedPageGrant.count({ where: { pageId: input.id } });
      await tx.notebookPage.update({ where: { id: input.id }, data: { isShared: count > 0 } });
    });
    return true;
  });
}

/** Earlier texts, for those who may change the note: others see what it says now. */
export async function getNoteHistory(scope: NotebookScope, id: string) {
  return answer(async () => {
    const access = await notebookAccess(notebookScopeSchema.parse(scope));
    const page = await prisma.notebookPage.findFirst({ where: { id: z.uuid().parse(id), ...pageWhere(scope, access) }, include: notebookInclude });
    // Members who only read the family notebook could always see its history.
    if (!page || !(scope === "family" || notePermissions(page, access).canEdit)) throw new Refused(NOT_FOUND);
    const versions = await prisma.notebookPageVersion.findMany({ where: { pageId: page.id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, content: true, sealed: true, createdAt: true } });
    let room = 3_500_000;
    return versions
      .map(({ sealed, content, ...version }) => ({ id: version.id, createdAt: version.createdAt.toISOString(), content: sealed ? null : (content as unknown), sealed: sealed as Sealed | null }))
      .filter((version, index) => (room -= JSON.stringify(version).length) > 0 || index === 0);
  });
}

async function ownPage(id: string) {
  const access = await notebookAccess("personal");
  const page = await prisma.notebookPage.findFirst({ where: { id: z.uuid().parse(id), notebook: { type: "PERSONAL", ownerId: access.user.id } }, select: { id: true } });
  if (!page) throw new Refused(NOT_FOUND);
  return page.id;
}
/** Some of the versions that anyone with the database could still read. */
export async function readableVersions(id: string) {
  return answer(async () => {
    const pageId = await ownPage(id);
    const versions = await prisma.notebookPageVersion.findMany({ where: { pageId, sealed: { equals: Prisma.DbNull } }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, content: true } });
    let room = 1_500_000;
    return versions.filter((version, index) => (room -= JSON.stringify(version.content).length) > 0 || index === 0).map(({ id: versionId, content }) => ({ id: versionId, content: content as unknown }));
  });
}
const sealSchema = z.array(z.strictObject({ id: z.uuid(), sealed: sealedSchema })).min(1).max(20)
  .refine((versions) => versions.reduce((sum, version) => sum + version.sealed.data.length, 0) <= SEALED_CHARS * 1.3);
/** Puts the encrypted copy in the place of the readable one. */
export async function sealVersions(id: string, raw: { id: string; sealed: Sealed }[]) {
  return answer(async () => {
    const pageId = await ownPage(id);
    const versions = sealSchema.parse(raw);
    await prisma.$transaction(versions.map((version) =>
      prisma.notebookPageVersion.updateMany({ where: { id: version.id, pageId, sealed: { equals: Prisma.DbNull } }, data: { sealed: version.sealed, content: EMPTY_NOTE as Prisma.InputJsonValue } })));
    return true;
  });
}
