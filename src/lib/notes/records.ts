/**
 * Notes as devices keep and exchange them, and what happens when an edit made
 * here meets one made elsewhere. No browser or server code in here.
 */
import { z } from "zod";
import { mergeNotes, pick, sameValue } from "@/lib/notes/merge";
import { sealedSchema, type NoteSecret } from "@/lib/notes/seal";
import { NOTE_KINDS, notePropsSchema, type NoteProps } from "@/lib/notes/props";
import type { NoteComment, NoteGroup, NoteOp } from "@/lib/notes/organise";
import { noteContentSchema, noteTagsSchema, noteTitleSchema, notebookScopeSchema, type NoteNode, type NotebookScope } from "@/lib/notebook";

export const NOTE_LIMITS = {
  /** The hosting platform refuses requests and answers above 4.5 MB. */
  requestBytes: 4_000_000,
  answerBytes: 3_000_000,
  changes: 50,
  perNotebook: 5000,
  ops: 50,
  groups: 300,
  commentsPerNote: 500,
} as const;

export const NOTE_ROLES = ["owner", "editor", "commenter", "viewer"] as const;
export type NoteRole = (typeof NOTE_ROLES)[number];
export const canEditNote = (role: NoteRole) => role === "owner" || role === "editor";
export const canCommentNote = (role: NoteRole) => role !== "viewer";

/** Everything a member can change. A locked note has `sealed` and no `content`. */
export const noteFieldsSchema = z.strictObject({
  title: noteTitleSchema,
  content: noteContentSchema.nullable(),
  sealed: sealedSchema.nullable(),
  tags: noteTagsSchema,
  status: z.enum(["ACTIVE", "ARCHIVED", "TRASHED"]),
  isPinned: z.boolean(),
  isFavorite: z.boolean(),
  kind: z.enum(NOTE_KINDS).default("document"),
  props: notePropsSchema.default({}),
}).refine((note) => (note.sealed ? note.content === null && !note.tags.length : note.content !== null), "Invalid note.");
export type NoteFields = z.infer<typeof noteFieldsSchema>;

export const noteChangeSchema = z.strictObject({
  id: z.uuid(),
  scope: notebookScopeSchema,
  /** The rev this edit grew from; 0 for a new note. */
  base: z.number().int().min(0).max(2 ** 31 - 1),
  fields: noteFieldsSchema,
  /** For a new note that is older than its upload (written offline, or imported). */
  made: z.strictObject({ createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() }).optional(),
  /** Keep the replaced text as a version, however recent the last one is. */
  keep: z.boolean().optional(),
});
export type NoteChange = z.infer<typeof noteChangeSchema>;

export type NoteShare = { memberId: string; name: string; role: Exclude<NoteRole, "owner"> };
/** What a device needs to know to tell whether its copy is the newest. */
type NoteState = {
  rev: number;
  /** Changes with the note, and with what this member may do with it. */
  stamp: string;
  updatedAt: string;
};
export type RemoteNote = NoteState & {
  id: string;
  scope: NotebookScope;
  role: NoteRole;
  canDelete: boolean;
  /** False when it holds something this version of Famora does not know. */
  readable: boolean;
  isShared: boolean;
  shares: NoteShare[];
  createdAt: string;
  fields: NoteFields;
  comments: NoteComment[];
};
export type NoteSyncRequest = {
  changes: NoteChange[];
  known: Record<string, string>;
  /** Folders, comments and the like, in the order they were made. */
  ops?: NoteOp[];
  /** The note the member is looking at, to tell the others who may see it. */
  open?: string | null;
};
export type RefusalReason = "gone" | "denied" | "versions" | "invalid";
export type NotebookInfo = {
  scopes: Record<NotebookScope, { canCreate: boolean } | null>;
  members: { id: string; name: string }[];
  groups: NoteGroup[];
  /** How comments and suggestions are signed. */
  me: string;
};
export type NoteSyncResponse = NotebookInfo & {
  accepted: (NoteState & { id: string })[];
  refused: { id: string; reason: RefusalReason; message: string }[];
  /** Keys of the operations that are done, or never will be. */
  settled: string[];
  /** Why some operations were not done. */
  failed: string[];
  /** Who else has the open note in front of them. */
  here: { id: string; name: string }[];
  notes: RemoteNote[];
  /** Known to the device, but not (or no longer) this member's to see. */
  gone: string[];
  more: boolean;
};

export type LocalNote = Omit<RemoteNote, "fields"> & {
  data: NoteFields;
  /** The server's version this grew from, while there are unsent changes. */
  base: NoteFields | null;
  /** Everything sent without hearing back: the server may have taken any of it. */
  sent: NoteFields[];
  dirty: boolean;
  /** Tells apart an edit that was sent from one made meanwhile. */
  edit: number;
  /** Changed here and elsewhere while locked: joining needs the passphrase. */
  blocked: RemoteNote | null;
  /** Places where both versions were kept, until the member has seen them. */
  conflicts: number;
  /** Why the server will not take it. Editing it again tries again. */
  problem: string | null;
  /** Work that could not go back into a note, saved as a note of one's own. */
  rescued?: boolean;
  /** The next save should keep what it replaces as a version. */
  keep?: boolean;
};

/** Remembers that `data` goes out now. */
export function sendingNote(note: LocalNote): LocalNote {
  const last = note.sent.at(-1);
  return last && sameValue(last, note.data) ? note : { ...note, sent: [...note.sent.slice(-7), note.data] };
}

export const EMPTY_NOTE: NoteNode = { type: "doc", content: [{ type: "paragraph" }] };

export function newNote(id: string, scope: NotebookScope, data: NoteFields, now: string): LocalNote {
  return {
    id, scope, rev: 0, stamp: "", role: scope === "personal" ? "owner" : "editor", canDelete: true, readable: true,
    isShared: false, shares: [], comments: [], createdAt: now, updatedAt: now,
    data, base: null, sent: [], dirty: true, edit: 1, blocked: null, conflicts: 0, problem: null,
  };
}

/** An edit made on this device. */
export function editNote(current: LocalNote, data: NoteFields, now: string): LocalNote {
  if (sameValue(current.data, data)) return current;
  return {
    ...current, data, base: current.dirty ? current.base : current.data, dirty: true,
    edit: current.edit + 1, problem: null, updatedAt: now,
  };
}

const clean = ({ fields, ...note }: RemoteNote, current?: LocalNote): LocalNote => ({
  ...note, data: fields, base: null, sent: [], dirty: false, edit: (current?.edit ?? 0) + 1,
  blocked: null, conflicts: current?.conflicts ?? 0, problem: null,
  ...(current?.rescued ? { rescued: true } : {}),
});

/** The server took what was sent as edit number `edit`. */
export function acceptNote(current: LocalNote, sent: NoteFields, edit: number, state: NoteState): LocalNote {
  const known = { ...current, rev: state.rev, stamp: state.stamp, sent: [], problem: null };
  if (current.edit === edit) delete known.keep;
  return current.edit === edit
    ? { ...known, updatedAt: state.updatedAt, base: null, dirty: false }
    : { ...known, base: sent };
}

/** The server's version arrives on a device that may have unsent changes. */
export function receiveNote(current: LocalNote | undefined, remote: RemoteNote): LocalNote {
  if (current && remote.rev < current.rev) return current;
  if (!current?.dirty || sameValue(current.data, remote.fields)) return clean(remote, current);
  // The answer to an earlier save got lost: what it sent is what they share.
  // Without any shared text (`base` null) everything of both sides is kept.
  const base = current.sent.find((fields) => sameValue(fields, remote.fields)) ?? current.base;
  const merged = mergeFields(base, current.data, remote.fields);
  if (!merged) return { ...current, base, blocked: remote };
  return joined(current, remote, merged.value, merged.conflicts);
}

/** `data` holds both edits now; only what the server lacks is still unsent. */
export function joined(current: LocalNote, remote: RemoteNote, data: NoteFields, conflicts: number): LocalNote {
  const result = clean(remote, current);
  result.conflicts = current.conflicts + conflicts;
  if (sameValue(data, remote.fields)) return result;
  return { ...result, data, base: remote.fields, dirty: true, updatedAt: current.updatedAt };
}

const bodyOf = ({ content, sealed }: NoteFields) => content ?? sealed;

/** Null when a locked text changed on both sides, which only its key can join. */
export function mergeFields(base: NoteFields | null, local: NoteFields, remote: NoteFields): { value: NoteFields; conflicts: number } | null {
  const from = base ?? { ...remote, title: "", content: EMPTY_NOTE, sealed: null, tags: [] };
  const localBody = !sameValue(bodyOf(local), bodyOf(from));
  const remoteBody = !sameValue(bodyOf(remote), bodyOf(from));
  let status = pick(from.status, local.status, remote.status);
  // Throwing a note away never takes someone else's new words with it.
  if (status === "TRASHED" && from.status !== "TRASHED") {
    if (local.status !== "TRASHED" && localBody) status = local.status;
    else if (remote.status !== "TRASHED" && remoteBody) status = remote.status;
  }
  const rest = {
    status,
    isPinned: pick(from.isPinned, local.isPinned, remote.isPinned),
    isFavorite: pick(from.isFavorite, local.isFavorite, remote.isFavorite),
    kind: pick(from.kind, local.kind, remote.kind),
    props: mergeProps(from.props, local.props, remote.props),
  };
  const { content, sealed } = local;
  if (sealed || remote.sealed || from.sealed) {
    if (localBody && remoteBody && !sameValue(bodyOf(local), bodyOf(remote))) return null;
    // Title and tags belong to the text: a locked note hides them with it.
    const side = localBody ? local : remote;
    const { value, conflicts } = side.sealed
      ? { value: { title: pick(from.title, local.title, remote.title), tags: [] as string[] }, conflicts: 0 }
      : { value: { title: side.title, tags: side.tags }, conflicts: 0 };
    return { value: { ...rest, ...value, content: side.content, sealed: side.sealed }, conflicts };
  }
  const { value, conflicts } = mergeSecrets(asSecret(from), { title: local.title, tags: local.tags, content: content! }, asSecret(remote));
  return { value: { ...rest, ...value, sealed: null }, conflicts };
}
function mergeProps(base: NoteProps, local: NoteProps, remote: NoteProps): NoteProps {
  const names = new Set([...Object.keys(local), ...Object.keys(remote)]);
  return Object.fromEntries([...names].map((name) => [name, pick(base[name], local[name], remote[name])]).filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined));
}
export const asSecret = ({ title, tags, content }: NoteFields): NoteSecret => ({ title, tags, content: content ?? EMPTY_NOTE });

/** Joins two readable versions of a note. */
export function mergeSecrets(base: NoteSecret, local: NoteSecret, remote: NoteSecret): { value: NoteSecret; conflicts: number } {
  const merged = mergeNotes(base.content, local.content, remote.content);
  let { conflicts, value: content } = merged;
  let title = pick(base.title, local.title, remote.title);
  if (local.title !== base.title && remote.title !== base.title && local.title !== remote.title) {
    conflicts++;
    title = `${remote.title} / ${local.title}`;
    // No room for both: the other one becomes the first line.
    if (title.length > 200) {
      title = local.title;
      content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: remote.title }] }, ...(content.content ?? [])] };
    }
  }
  const removed = (tag: string) => base.tags.includes(tag) && !(local.tags.includes(tag) && remote.tags.includes(tag));
  const tags = [...new Set([...remote.tags, ...local.tags])].filter((tag) => !removed(tag)).sort().slice(0, 20);
  return { value: { title, tags, content }, conflicts };
}

/** Did this edit change more than where the note is kept? */
export const wroteInNote = (note: LocalNote) => {
  const before = note.base;
  return !before || !sameValue(bodyOf(before), bodyOf(note.data)) || before.title !== note.data.title || !sameValue(before.tags, note.data.tags);
};
