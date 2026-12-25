/**
 * Folders, label colours and comments, and the queue they wait in. Each change
 * is one small operation the server can be sent twice without harm.
 */
import { z } from "zod";
import { notebookScopeSchema, storableText, type NotebookScope } from "@/lib/notebook";
import { openText, sealText, sealedSchema, type NoteKey, type Sealed } from "@/lib/notes/seal";

const name = z.string().max(200).transform((text) => storableText(text).replace(/[\u0001-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ")).pipe(z.string().trim().min(1, "Give it a name.").max(60));
const color = z.string().regex(/^#[0-9a-f]{6}$/i).transform((hex) => hex.toLowerCase());
export const GROUP_COLORS = ["#0078d4", "#b3261e", "#c05621", "#8a6d00", "#2e7d32", "#00796b", "#1565c0", "#6a1b9a", "#ad1457", "#6d4c41", "#546e7a"] as const;
/** A folder, or the colour of a label. A note's labels are its tags, by name. */
export type NoteGroup = { id: string; scope: NotebookScope; kind: "folder" | "label"; name: string; color: string };

export const COMMENT_CHARS = 4000;
/** The words a comment is about. They are looked up in the note, never written into it. */
const anchorSchema = z.strictObject({ quote: z.string().max(500), before: z.string().max(60), after: z.string().max(60) });
export type CommentAnchor = z.infer<typeof anchorSchema>;
export const commentTextSchema = z.strictObject({ body: z.string().transform(storableText).pipe(z.string().trim().min(1).max(COMMENT_CHARS)), anchor: anchorSchema.nullable() });
export type CommentText = z.infer<typeof commentTextSchema>;
export const sealComment = (key: NoteKey, noteId: string, { body, anchor }: CommentText) => sealText(key, noteId, { body, anchor });
export const openComment = async (key: NoteKey, noteId: string, sealed: Sealed): Promise<CommentText> => commentTextSchema.parse(await openText(key, noteId, sealed));

export type NoteComment = {
  id: string;
  parentId: string | null;
  memberId: string;
  /** Who wrote it, as this member may see them. */
  name: string;
  /** Null in a locked note; then `sealed` holds it. */
  text: CommentText | null;
  sealed: Sealed | null;
  resolved: boolean;
  createdAt: string;
  mine: boolean;
};

const at = { key: z.uuid() };
export const noteOpSchema = z.discriminatedUnion("op", [
  z.strictObject({ ...at, op: z.literal("comment"), id: z.uuid(), pageId: z.uuid(), parentId: z.uuid().nullable(), text: commentTextSchema.nullable(), sealed: sealedSchema.nullable() })
    .refine((comment) => (comment.text === null) !== (comment.sealed === null), "Invalid comment."),
  z.strictObject({ ...at, op: z.literal("comment-state"), id: z.uuid(), pageId: z.uuid(), resolved: z.boolean().optional(), removed: z.literal(true).optional() }),
  z.strictObject({ ...at, op: z.literal("group"), id: z.uuid(), scope: notebookScopeSchema, kind: z.enum(["folder", "label"]), name, color, removed: z.boolean() }),
  /** Keeps the text as it is now among the earlier versions. */
  z.strictObject({ ...at, op: z.literal("version"), pageId: z.uuid(), name: name.nullable() }),
  /** Deletes a note in the trash for good. */
  z.strictObject({ ...at, op: z.literal("erase"), pageId: z.uuid() }),
]);
export type NoteOp = z.infer<typeof noteOpSchema>;
type WithoutKey<T> = T extends unknown ? Omit<T, "key"> : never;
export type NewNoteOp = WithoutKey<NoteOp>;

/** The folders and labels as they will be once everything waiting has been sent. */
export function groupsAfter(groups: NoteGroup[], waiting: NoteOp[]): NoteGroup[] {
  const now = new Map(groups.map((group) => [group.id, group]));
  for (const op of waiting) {
    if (op.op !== "group") continue;
    if (op.removed) now.delete(op.id);
    else now.set(op.id, { id: op.id, scope: op.scope, kind: op.kind, name: op.name, color: op.color });
  }
  return [...now.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function commentsAfter(pageId: string, comments: NoteComment[], waiting: NoteOp[], me: string): NoteComment[] {
  const now = new Map(comments.map((comment) => [comment.id, comment]));
  for (const op of waiting) {
    if (!("pageId" in op) || op.pageId !== pageId) continue;
    if (op.op === "comment" && !now.has(op.id))
      now.set(op.id, { id: op.id, parentId: op.parentId, memberId: "", name: me, text: op.text, sealed: op.sealed, resolved: false, createdAt: new Date().toISOString(), mine: true });
    if (op.op !== "comment-state") continue;
    const comment = now.get(op.id);
    if (op.removed) {
      now.delete(op.id);
      for (const [id, { parentId }] of now) if (parentId === op.id) now.delete(id);
    } else if (comment && op.resolved !== undefined) now.set(op.id, { ...comment, resolved: op.resolved });
  }
  return [...now.values()];
}
