import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { normalizeNoteContent, type NoteNode } from "@/lib/notebook";
import { mergeNoteText } from "@/lib/note-merge";
import { mergeNotes } from "@/lib/notes/merge";
import { textDocument } from "@/lib/workspace";
import { lockPage } from "@/server/notes/sync";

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
  if (rev !== null && rev < page.rev) {
    // Only versions note a text that was replaced; pinning a note does not.
    const seen = await tx.notebookPageVersion.findFirst({ where: { pageId: id, rev: { gte: rev } }, orderBy: { rev: "asc" }, select: { content: true, sealed: true } });
    const base = seen && !seen.sealed ? readable(seen.content) : null;
    const now = readable(page.content);
    if (base && now) content = mergeNotes(base, normalizeNoteContent(mergeNoteText(base, body)), now).value;
  }
  await tx.notebookPageVersion.create({
    data: { pageId: id, editorMemberId: memberId, content: page.content ?? textDocument(""), rev: page.rev },
  });
  await tx.notebookPage.update({ where: { id }, data: { title, content: content as Prisma.InputJsonValue, updatedByMemberId: memberId } });
}

function readable(content: unknown) {
  try { return normalizeNoteContent(content); } catch { return null; }
}
