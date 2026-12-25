import "server-only";
import { z } from "zod";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { hasPermission } from "@/lib/authorization/authorization";
import { prisma } from "@/lib/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { noteText, type NotebookScope } from "@/lib/notebook";
import { sameValue } from "@/lib/notes/merge";
import {
  EMPTY_NOTE, NOTE_LIMITS, canCommentNote, noteChangeSchema,
  type NoteChange, type NoteSyncResponse, type RefusalReason, type RemoteNote,
} from "@/lib/notes/records";
import { noteOpSchema, type NoteOp } from "@/lib/notes/organise";
import { ORGANIZING } from "@/lib/notes/props";
import {
  notebookAccess, notebookInclude, noteFields, notePermissions, noteRoleSelect, noteStamp, pageWhere, projectNote,
  type NoteAccess, type NoteRow,
} from "@/server/notebook-access";

const requestSchema = z.object({
  ops: z.array(z.unknown()).max(NOTE_LIMITS.ops).default([]),
  open: z.uuid().nullish(),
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

/** Never in the future, so a wrong clock cannot pin a note to the top. */
const past = (moment: string) => new Date(Math.max(0, Math.min(Date.now(), Date.parse(moment))));

async function createPage(tx: Transaction, { id, scope, fields, made }: NoteChange, access: NoteAccess) {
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
      isPinned: fields.isPinned, isFavorite: fields.isFavorite, kind: fields.kind, props: fields.props, textRev: 1,
      ...(made ? { createdAt: past(made.createdAt), updatedAt: past(made.updatedAt) } : {}),
      tags: { create: fields.tags.map((name) => ({ name })) },
    },
    include: notebookInclude,
  });
}

const VERSION_EVERY = 5 * 60_000;
/** Saving happens every few seconds; not every one of them is worth a version. */
async function keepVersion(tx: Transaction, page: NoteRow, next: NoteChange, access: NoteAccess) {
  if (next.keep || page.updatedByMemberId !== access.memberId) return true;
  // Much of it is gone: that may have been a mistake.
  if (noteText(next.fields.content).length < noteText(page.content).length * 0.7) return true;
  const last = await tx.notebookPageVersion.findFirst({ where: { pageId: page.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return !last || Date.now() - last.createdAt.getTime() > VERSION_EVERY;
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
    const organized = status !== fields.status || page.isPinned !== fields.isPinned || page.isFavorite !== fields.isFavorite
      || now.fields.kind !== fields.kind || ORGANIZING.some((name) => now.fields.props[name] !== fields.props[name]);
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
      const plain = { where: { pageId: id } };
      if (locking && ((await tx.notebookMedia.count({ where: { ...plain.where, lock: { equals: Prisma.DbNull } } })) || (await tx.notebookComment.count({ where: { ...plain.where, sealed: { equals: Prisma.DbNull } } }))))
        throw new Refusal("versions", "The pictures and comments of this note still have to be encrypted.");
    }
    // The words being locked now must not stay behind as a readable version.
    if (rewritten && !locking && (await keepVersion(tx, page, change, access))) await addVersion(tx, page, access.memberId);
    if (!sameValue(now.fields.tags, fields.tags)) {
      await tx.pageTag.deleteMany({ where: { pageId: id } });
      await tx.pageTag.createMany({ data: fields.tags.map((name) => ({ pageId: id, name })) });
    }
    return tx.notebookPage.update({
      where: { id },
      data: {
        title: fields.title, status: fields.status, isPinned: fields.isPinned, isFavorite: fields.isFavorite, kind: fields.kind, props: fields.props,
        ...(status === fields.status ? {} : { deletedAt: fields.status === "TRASHED" ? new Date() : null }),
        ...(rewritten ? { content: (fields.content ?? EMPTY_NOTE) as Prisma.InputJsonValue, sealed: json(fields.sealed), textRev: page.rev + 1 } : {}),
        updatedByMemberId: access.memberId,
      },
      include: notebookInclude,
    });
  }, { timeout: 15_000 });
}

/** Keeps a text as an earlier version. A locked note's title stays encrypted with it. */
export const addVersion = (tx: Transaction, page: Pick<NoteRow, "id" | "content" | "sealed" | "rev" | "textRev" | "title">, memberId: string, name: string | null = null) =>
  tx.notebookPageVersion.create({
    data: {
      pageId: page.id, editorMemberId: memberId, content: (page.content ?? EMPTY_NOTE) as Prisma.InputJsonValue, sealed: json(page.sealed),
      rev: page.rev, fromRev: page.textRev, title: page.sealed ? null : page.title, name: page.sealed ? null : name,
    },
  });

/** Comments and pictures change what devices should fetch, not when the note was edited. */
export const touchPage = (tx: Transaction, id: string) => tx.$executeRaw`UPDATE "notebook_pages" SET "rev" = "rev" WHERE "id" = ${id}::uuid`;

type Opened = { personal: NoteAccess | null; family: NoteAccess | null };
/** The note, if this member may see it, with what they may do with it. */
export async function findPage(tx: Transaction, id: string, access: Opened) {
  for (const scope of ["personal", "family"] as const) {
    const opened = access[scope];
    const page = opened && (await tx.notebookPage.findFirst({ where: { id, ...pageWhere(scope, opened) }, include: notebookInclude }));
    if (page) return { page, access: opened, may: notePermissions(page, opened) };
  }
  throw new Refusal("gone", GONE);
}
export const openNotebooks = async (): Promise<Opened> => ({ personal: await openNotebook("personal"), family: await openNotebook("family") });
export { Refusal };

async function runOp(op: NoteOp, access: Opened) {
  if (op.op === "group") {
    const opened = access[op.scope];
    if (!opened || (op.scope === "family" && !hasPermission(opened.membership, "notebook.family_update"))) throw new Refusal("denied", "You cannot change folders and labels here.");
    const place = op.scope === "personal" ? { type: "PERSONAL" as const, ownerId: opened.user.id } : { type: "FAMILY" as const, familyId: opened.familyId };
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`notebook:${op.scope === "personal" ? opened.user.id : opened.familyId}`}, 0))`;
      const known = await tx.notebookGroup.findUnique({ where: { id: op.id }, include: { notebook: true } });
      if (known && (known.notebook.type !== place.type || known.notebook.ownerId !== (place.ownerId ?? null) || known.notebook.familyId !== (place.familyId ?? null))) throw new Refusal("denied", DENIED);
      if (op.removed) return void (await tx.notebookGroup.deleteMany({ where: { id: op.id } }));
      const notebook = (await tx.notebook.findFirst({ where: place })) ?? (await tx.notebook.create({ data: place }));
      if (!known && (await tx.notebookGroup.count({ where: { notebookId: notebook.id } })) >= NOTE_LIMITS.groups) throw new Refusal("invalid", "There are too many folders and labels.");
      const data = { kind: op.kind, name: op.name, color: op.color };
      await tx.notebookGroup.upsert({ where: { id: op.id }, create: { id: op.id, notebookId: notebook.id, ...data }, update: data });
    });
  }
  return prisma.$transaction(async (tx) => {
    await lockPage(tx, op.pageId);
    const { page, access: opened, may } = await findPage(tx, op.pageId, access);
    switch (op.op) {
      case "erase":
        if (!may.canDelete) throw new Refusal("denied", DENIED);
        if (!page.deletedAt && page.status !== "TRASHED") throw new Refusal("invalid", "Move the note to the trash first.");
        return void (await tx.notebookPage.delete({ where: { id: page.id } }));
      case "version":
        if (!may.canEdit) throw new Refusal("denied", DENIED);
        return void (await addVersion(tx, page, opened.memberId, op.name));
      case "comment": {
        if (!canCommentNote(may.role)) throw new Refusal("denied", "You cannot comment on this note.");
        if (Boolean(op.sealed) !== Boolean(page.sealed)) throw new Refusal("invalid", "This note was locked or unlocked meanwhile. Write your comment again.");
        const known = await tx.notebookComment.findUnique({ where: { id: op.id }, select: { id: true } });
        // Sent again because the answer got lost.
        if (known) return;
        if (page.comments.length >= NOTE_LIMITS.commentsPerNote) throw new Refusal("invalid", "This note has too many comments.");
        // One level of answers; an answer to an answer joins the same conversation.
        const parent = op.parentId ? page.comments.find((comment) => comment.id === op.parentId) : null;
        await tx.notebookComment.create({ data: { id: op.id, pageId: page.id, memberId: opened.memberId, parentId: parent ? (parent.parentId ?? parent.id) : null, text: json(op.text), sealed: json(op.sealed) } });
        return void (await touchPage(tx, page.id));
      }
      case "comment-state": {
        const comment = page.comments.find((item) => item.id === op.id);
        if (!comment) return;
        const own = comment.memberId === opened.memberId;
        if (op.removed ? !own && !may.canDelete : !own && !may.canEdit) throw new Refusal("denied", "You cannot change this comment.");
        if (op.removed) await tx.notebookComment.deleteMany({ where: { pageId: page.id, OR: [{ id: op.id }, { parentId: op.id }] } });
        else if (op.resolved !== undefined) await tx.notebookComment.update({ where: { id: op.id }, data: { resolvedAt: op.resolved ? new Date() : null } });
        return void (await touchPage(tx, page.id));
      }
    }
  }, { timeout: 15_000 });
}

const PRESENT = 40_000;
/** Says this member has the note open, and gives the others who do. */
async function meet(id: string, access: Opened) {
  const { page, access: opened } = await findPage(prisma, id, access);
  if (page.notebook.type === "PERSONAL" && !page.shares.length) return [];
  const place = { pageId: id, memberId: opened.memberId };
  await prisma.notebookPresence.upsert({ where: { pageId_memberId: place }, create: { ...place, seenAt: new Date() }, update: { seenAt: new Date() } });
  await prisma.notebookPresence.deleteMany({ where: { pageId: id, seenAt: { lt: new Date(Date.now() - 10 * PRESENT) } } });
  const others = await prisma.notebookPresence.findMany({ where: { pageId: id, memberId: { not: opened.memberId }, seenAt: { gt: new Date(Date.now() - PRESENT) } }, select: { memberId: true } });
  return others.map((other) => other.memberId);
}

/**
 * Takes a device's changes and gives back every note it does not have in its
 * newest form. Who is asking comes from the session, never from the request.
 */
export async function syncNotes(raw: unknown): Promise<NoteSyncResponse> {
  const input = requestSchema.parse(raw);
  const known = new Map(Object.entries(input.known));
  const access = await openNotebooks();
  const { personal, family } = access;
  const someone = personal ?? family;
  const answer: NoteSyncResponse = {
    scopes: {
      personal: personal && { canCreate: true },
      family: family && { canCreate: hasPermission(family.membership, "notebook.family_create") },
    },
    members: [], groups: [], me: "", accepted: [], refused: [], settled: [], failed: [], here: [], notes: [], gone: [], more: false,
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

  for (const item of input.ops) {
    const key = z.object({ key: z.uuid() }).parse(item).key;
    const parsed = noteOpSchema.safeParse(item);
    // A device waits with these until their note is saved, so "gone" is final.
    answer.settled.push(key);
    if (!parsed.success) { answer.failed.push("Invalid request."); continue; }
    try { await runOp(parsed.data, access); }
    catch (error) {
      if (!(error instanceof Refusal)) throw error;
      if (error.reason !== "gone") answer.failed.push(error.message);
    }
  }

  const names = new Map<string, string>();
  if (someone) {
    const members = await prisma.familyMember.findMany({
      where: { familyId: someone.familyId, ...visibleMemberFilter(someone.internalRole) },
      select: { id: true, status: true, user: { select: { preferredName: true, displayName: true } } }, orderBy: { joinedAt: "asc" },
    });
    for (const member of members) names.set(member.id, member.user.preferredName || member.user.displayName);
    answer.me = names.get(someone.memberId) ?? "";
    answer.members = members.filter((member) => member.status === "ACTIVE" && member.id !== someone.memberId).map((member) => ({ id: member.id, name: names.get(member.id)! }));
    const places = [
      ...(personal ? [{ type: "PERSONAL" as const, ownerId: personal.user.id }] : []),
      ...(family ? [{ type: "FAMILY" as const, familyId: family.familyId }] : []),
    ];
    const groups = places.length ? await prisma.notebookGroup.findMany({ where: { notebook: { OR: places } }, include: { notebook: { select: { type: true } } } }) : [];
    answer.groups = groups.map((group) => ({ id: group.id, scope: group.notebook.type === "FAMILY" ? "family" as const : "personal" as const, kind: group.kind === "label" ? "label" as const : "folder" as const, name: group.name, color: group.color }));
    if (input.open) {
      const here = await meet(input.open, access).catch((error) => { if (error instanceof Refusal) return []; throw error; });
      answer.here = here.flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : []));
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
      for (const page of pages) found.set(page.id, projectNote(page, access[scope]!, names));
    }
    for (const { id } of batch) {
      const note = found.get(id);
      if (!note) continue;
      room -= Buffer.byteLength(JSON.stringify(note));
      if (room < 0 && answer.notes.length) { answer.more = true; break; }
      answer.notes.push(note);
    }
  }

  return answer;
}

