import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { normalizeNoteContent, type NoteNode } from "@/lib/notebook";
import { mergeNoteText } from "@/lib/note-merge";
import { mergeNotes } from "@/lib/notes/merge";
import { addVersion, lockPage } from "@/server/notes/sync";

export const LOCKED_NOTE = "This note is locked. Open it in Famora on the web.";

/**
 * Saves a note edited as plain text, which is how the Android app does it.
 * `rev` says which version the member was looking at. Installed apps send back
 * every value they were given, so versions from before this get it right too;
 * without it, the edit is taken to be of the newest version.
 */
export async function saveNoteText(
  tx: Prisma.TransactionClient,
  { id, notebook, memberId, title, body, rev }: {
    id: string; notebook: Prisma.NotebookWhereInput; memberId: string; title: string; body: string; rev: number | null;
  },
) {
  await lockPage(tx, id);
  const page = await tx.notebookPage.findFirst({ where: { id, deletedAt: null, notebook } });
  if (!page) throw new Error("Note not found.");
  if (page.sealed) throw new Error(LOCKED_NOTE);

  let content: NoteNode = mergeNoteText(page.content, body);
  if (rev !== null && rev < page.rev && !(page.textRev && rev >= page.textRev)) {
    const base = await textAt(tx, id, rev);
    const now = readable(page.content);
    if (base && now) content = mergeNotes(base, normalizeNoteContent(mergeNoteText(base, body)), now).value;
  }
  await addVersion(tx, page, memberId);
  await tx.notebookPage.update({ where: { id }, data: { title, content: content as Prisma.InputJsonValue, textRev: page.rev + 1, updatedByMemberId: memberId } });
}

/**
 * What the note said at an earlier rev. Not every text is kept as a version;
 * then the last one before it is used, which can only make the two edits look
 * further apart than they are: something may be kept twice, nothing is lost.
 */
async function textAt(tx: Prisma.TransactionClient, pageId: string, rev: number) {
  const select = { content: true, sealed: true, fromRev: true } as const;
  const next = await tx.notebookPageVersion.findFirst({ where: { pageId, rev: { gte: rev } }, orderBy: { rev: "asc" }, select });
  const exact = next && (next.fromRev === null || next.fromRev <= rev);
  const seen = exact ? next : (await tx.notebookPageVersion.findFirst({ where: { pageId, rev: { lt: rev } }, orderBy: { rev: "desc" }, select })) ?? next;
  return seen && !seen.sealed ? readable(seen.content) : null;
}

function readable(content: unknown) {
  try { return normalizeNoteContent(content); } catch { return null; }
}
