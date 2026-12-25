import "server-only";
import { z } from "zod";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { hasPermission } from "@/lib/authorization/authorization";
import { prisma } from "@/lib/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import type { NotebookScope } from "@/lib/notebook";
import { sameValue } from "@/lib/notes/merge";
import {
  EMPTY_NOTE, NOTE_LIMITS, noteChangeSchema,
  type NoteChange, type NoteSyncResponse, type RefusalReason, type RemoteNote,
} from "@/lib/notes/records";
import {
  notebookAccess, notebookInclude, noteFields, notePermissions, noteRoleSelect, noteStamp, pageWhere, projectNote,
  type NoteAccess, type NoteRow,
} from "@/server/notebook-access";

const requestSchema = z.object({
  changes: z.array(z.unknown()).max(NOTE_LIMITS.changes),
  known: z.record(z.uuid(), z.string().max(80)).refine((known) => Object.keys(known).length <= NOTE_LIMITS.perNotebook * 3),
});

class Refusal extends Error {
  constructor(readonly reason: RefusalReason, message: string) { super(message); }
}
const GONE = "This note is no longer available.";
const DENIED = "You cannot change this note.";
type Transaction = Prisma.TransactionClient;
const json = (value: unknown) => (value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue));

/** Notebooks this member may open; null when switched off or not allowed. */
async function openNotebook(scope: NotebookScope) {
  try {
    return await notebookAccess(scope);
  } catch (error) {
    if (error instanceof Error && /permission|disabled/.test(error.message)) return null;
    throw error;
  }
}

/** Waits for whoever is writing this note; afterwards nobody else can. */
export const lockPage = (tx: Transaction, id: string) =>
  tx.$queryRaw`SELECT 1 FROM "notebook_pages" WHERE "id" = ${id}::uuid FOR UPDATE`;

async function createPage(tx: Transaction, { id, scope, fields }: NoteChange, access: NoteAccess) {
  if (scope === "family" && !hasPermission(access.membership, "notebook.family_create")) throw new Refusal("denied", "You cannot create family notes.");
  if (scope === "family" && fields.sealed) throw new Refusal("invalid", "Only personal notes can be locked.");
  const place = scope === "personal" ? { type: "PERSONAL" as const, ownerId: access.user.id } : { type: "FAMILY" as const, familyId: access.familyId };
  // Two devices may both be writing the very first note.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`notebook:${scope === "personal" ? access.user.id : access.familyId}`}, 0))`;
  if ((await tx.notebookPage.count({ where: { notebook: place } })) >= NOTE_LIMITS.perNotebook) throw new Refusal("invalid", "This notebook is full.");
  const notebook = (await tx.notebook.findFirst({ where: place })) ?? (await tx.notebook.create({ data: place }));
  return tx.notebookPage.create({
    data: {
      id, notebookId: notebook.id, createdByMemberId: access.memberId,
      title: fields.title, content: (fields.content ?? EMPTY_NOTE) as Prisma.InputJsonValue, sealed: json(fields.sealed),
      status: fields.status, deletedAt: fields.status === "TRASHED" ? new Date() : null,
      isPinned: fields.isPinned, isFavorite: fields.isFavorite,
      tags: { create: fields.tags.map((name) => ({ name })) },
    },
    include: notebookInclude,
  });
}

/** Null when the note has moved on: the device gets it and joins the two. */
async function applyChange(change: NoteChange, access: NoteAccess): Promise<NoteRow | null> {
  const { id, scope, base, fields } = change;
  return prisma.$transaction(async (tx) => {
    await lockPage(tx, id);
    const page = await tx.notebookPage.findFirst({ where: { id, ...pageWhere(scope, access) }, include: notebookInclude });
    if (!page) {
      // The same answer whether it was deleted, unshared or never theirs.
      if (base > 0 || (await tx.notebookPage.count({ where: { id } }))) throw new Refusal("gone", GONE);
      return createPage(tx, change, access);
    }
    const now = noteFields(page);
    // Sent again because the answer got lost.
    if (sameValue(now.fields, fields)) return page;
    if (page.rev !== base) return null;

    const may = notePermissions(page, access);
    if (!may.canEdit) throw new Refusal("denied", DENIED);
    const { status } = now.fields;
    const organized = status !== fields.status || page.isPinned !== fields.isPinned || page.isFavorite !== fields.isFavorite;
    if (organized && !may.canOrganize) throw new Refusal("denied", "Only the owner can organize this note.");
    if (status !== fields.status && [status, fields.status].includes("TRASHED") && !may.canDelete) throw new Refusal("denied", DENIED);

    const rewritten = !sameValue(now.fields.content, fields.content) || !sameValue(now.fields.sealed, fields.sealed);
    if (rewritten && !now.readable) throw new Refusal("invalid", "This note was made with a newer Famora. Reload the page to edit it.");
    const locking = !page.sealed && fields.sealed !== null;
    if (Boolean(page.sealed) !== Boolean(fields.sealed)) {
      if (may.role !== "owner") throw new Refusal("denied", "Only the owner can lock or unlock this note.");
      if (page.shares.length) throw new Refusal("invalid", "Stop sharing this note before you lock it.");
      if (locking && (await tx.notebookPageVersion.count({ where: { pageId: id, sealed: { equals: Prisma.DbNull } } })))
        throw new Refusal("versions", "Earlier versions of this note still have to be encrypted.");
    }
    // The words being locked now must not stay behind as a readable version.
    if (rewritten && !locking)
      await tx.notebookPageVersion.create({
        data: { pageId: id, editorMemberId: access.memberId, content: page.content as Prisma.InputJsonValue, sealed: json(page.sealed), rev: page.rev },
      });
    if (!sameValue(now.fields.tags, fields.tags)) {
      await tx.pageTag.deleteMany({ where: { pageId: id } });
      await tx.pageTag.createMany({ data: fields.tags.map((name) => ({ pageId: id, name })) });
    }
    return tx.notebookPage.update({
      where: { id },
      data: {
        title: fields.title, status: fields.status, isPinned: fields.isPinned, isFavorite: fields.isFavorite,
        ...(status === fields.status ? {} : { deletedAt: fields.status === "TRASHED" ? new Date() : null }),
        ...(rewritten ? { content: (fields.content ?? EMPTY_NOTE) as Prisma.InputJsonValue, sealed: json(fields.sealed) } : {}),
        updatedByMemberId: access.memberId,
      },
      include: notebookInclude,
    });
  }, { timeout: 15_000 });
}

/**
 * Takes a device's changes and gives back every note it does not have in its
 * newest form. Who is asking comes from the session, never from the request.
 */
export async function syncNotes(raw: unknown): Promise<NoteSyncResponse> {
  const input = requestSchema.parse(raw);
  const known = new Map(Object.entries(input.known));
  const personal = await openNotebook("personal");
  const family = await openNotebook("family");
  const access = { personal, family };
  const someone = personal ?? family;
  const answer: NoteSyncResponse = {
    scopes: {
      personal: personal && { canCreate: true },
      family: family && { canCreate: hasPermission(family.membership, "notebook.family_create") },
    },
    members: [], accepted: [], refused: [], notes: [], gone: [], more: false,
  };

  const first = new Set<string>();
  for (const item of input.changes) {
    const parsed = noteChangeSchema.safeParse(item);
    if (!parsed.success) {
      const id = z.object({ id: z.uuid() }).safeParse(item).data?.id;
      if (!id) throw parsed.error;
      const issue = parsed.error.issues[0];
      answer.refused.push({ id, reason: "invalid", message: issue.code === "custom" || issue.path.at(-1) === "title" ? issue.message : "Invalid note." });
      continue;
    }
    const change = parsed.data;
    const opened = access[change.scope];
    if (!opened) {
      answer.refused.push({ id: change.id, reason: "denied", message: "This notebook is not available to you right now." });
      continue;
    }
    try {
      const page = await applyChange(change, opened);
      if (!page) {
        first.add(change.id);
        continue;
      }
      const stamp = noteStamp(page, opened);
      known.set(page.id, stamp);
      answer.accepted.push({ id: page.id, rev: page.rev, stamp, updatedAt: page.updatedAt.toISOString() });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      if (error.reason === "denied") { first.add(change.id); known.delete(change.id); }
      answer.refused.push({ id: change.id, reason: error.reason, message: error.message });
    }
  }

  const visible = new Set<string>();
  const wanted: { id: string; scope: NotebookScope }[] = [];
  for (const scope of ["personal", "family"] as const) {
    const opened = access[scope];
    if (!opened) continue;
    const pages = await prisma.notebookPage.findMany({
      where: pageWhere(scope, opened), select: { ...noteRoleSelect, shares: { ...noteRoleSelect.shares, where: { memberId: opened.memberId } } },
      orderBy: [{ isPinned: "desc" }, { updatedAt: "desc" }], take: NOTE_LIMITS.perNotebook * 2,
    });
    for (const page of pages) {
      visible.add(page.id);
      if (known.get(page.id) !== noteStamp(page, opened)) wanted.push({ id: page.id, scope });
    }
  }
  answer.gone = [...known.keys()].filter((id) => !visible.has(id));

  // Notes a device is waiting for to join its edit come first.
  wanted.sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)));
  let room: number = NOTE_LIMITS.answerBytes;
  for (let at = 0; at < wanted.length && !answer.more; at += 20) {
    const batch = wanted.slice(at, at + 20);
    const found = new Map<string, RemoteNote>();
    for (const scope of ["personal", "family"] as const) {
      const ids = batch.filter((item) => item.scope === scope).map((item) => item.id);
      if (!ids.length) continue;
      const pages = await prisma.notebookPage.findMany({ where: { id: { in: ids }, ...pageWhere(scope, access[scope]!) }, include: notebookInclude });
      for (const page of pages) found.set(page.id, projectNote(page, access[scope]!));
    }
    for (const { id } of batch) {
      const note = found.get(id);
      if (!note) continue;
      room -= Buffer.byteLength(JSON.stringify(note));
      if (room < 0 && answer.notes.length) { answer.more = true; break; }
      answer.notes.push(note);
    }
  }

  if (someone) {
    const members = await prisma.familyMember.findMany({
      where: { familyId: someone.familyId, status: "ACTIVE", ...visibleMemberFilter(someone.internalRole), id: { not: someone.memberId } },
      select: { id: true, user: { select: { preferredName: true, displayName: true } } }, orderBy: { joinedAt: "asc" },
    });
    answer.members = members.map((member) => ({ id: member.id, name: member.user.preferredName || member.user.displayName }));
  }
  return answer;
}

