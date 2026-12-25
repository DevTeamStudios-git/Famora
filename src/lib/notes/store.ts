/**
 * A member's notes in this browser. Everything is read from and written to
 * IndexedDB first; changes wait here until the server has taken them, and
 * nothing waiting is ever thrown away without the member asking for it.
 *
 * Browsers that refuse IndexedDB (some private windows) get the same store in
 * memory: notes then work as long as the page is open and connected.
 */
import { sameValue } from "@/lib/notes/merge";
import { SyncFailure, type SyncState } from "@/lib/tools/store";
import {
  NOTE_LIMITS, noteFieldsSchema, acceptNote, editNote, newNote, receiveNote, sendingNote, wroteInNote,
  type LocalNote, type NoteChange, type NoteFields, type NotebookInfo, type NoteSyncRequest, type NoteSyncResponse,
} from "@/lib/notes/records";
import { noteOpSchema, type NewNoteOp, type NoteOp } from "@/lib/notes/organise";
import type { MediaLock, NoteSecret, Sealed } from "@/lib/notes/seal";
import type { NoteNode, NotebookScope } from "@/lib/notebook";

const DATABASES = "famora-notes-";
const TABLES = ["notes", "drafts", "meta", "ops", "media", "uploads"] as const;
type Table = {
  get<T>(key: string): Promise<T | undefined>;
  all<T>(): Promise<T[]>;
  put(key: string, value: unknown): void;
  delete(key: string): void;
  /** Rows whose key starts with this. */
  under<T>(prefix: string): Promise<[string, T][]>;
};
type Tables = Record<(typeof TABLES)[number], Table>;
type Backend = {
  /** All of `work` is saved, or none of it. It may only wait for the tables. */
  run<T>(mode: "readonly" | "readwrite", work: (tables: Tables) => Promise<T>): Promise<T>;
  close(): void;
};

const wait = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function openDatabase(name: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    request.onupgradeneeded = () => { for (const table of TABLES) if (!request.result.objectStoreNames.contains(table)) request.result.createObjectStore(table); };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Famora is open in another tab."));
  });
}

function onDevice(database: IDBDatabase): Backend {
  return {
    close: () => database.close(),
    async run(mode, work) {
      const transaction = database.transaction(TABLES, mode, { durability: "strict" });
      const done = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error("The change was not saved."));
      });
      const table = (name: string): Table => {
        const objects = transaction.objectStore(name);
        return {
          get: (key) => wait(objects.get(key)),
          all: () => wait(objects.getAll()),
          put: (key, value) => void objects.put(value, key),
          delete: (key) => void objects.delete(key),
          async under(prefix) {
            const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
            const [keys, rows] = await Promise.all([wait(objects.getAllKeys(range)), wait(objects.getAll(range))]);
            return keys.map((key, index) => [String(key), rows[index]]);
          },
        };
      };
      try {
        const result = await work(tablesOf(table));
        await done;
        return result;
      } catch (error) {
        done.catch(() => {});
        try { transaction.abort(); } catch { /* Already stopped by the failure itself. */ }
        throw error;
      }
    },
  };
}

const tablesOf = <T>(make: (name: (typeof TABLES)[number]) => T) => Object.fromEntries(TABLES.map((name) => [name, make(name)])) as Record<(typeof TABLES)[number], T>;

function inMemory(): Backend {
  let saved = tablesOf(() => new Map<string, unknown>());
  let queue: Promise<unknown> = Promise.resolve();
  return {
    close() {},
    run(_, work) {
      const next = queue.then(async () => {
        const copy = tablesOf((name) => new Map(saved[name]));
        const table = (rows: Map<string, unknown>): Table => ({
          get: async <T>(key: string) => rows.get(key) as T | undefined,
          all: async <T>() => [...rows.values()] as T[],
          put: (key, value) => void rows.set(key, structuredClone(value)),
          delete: (key) => void rows.delete(key),
          under: async <T>(prefix: string) => [...rows].filter(([key]) => key.startsWith(prefix)) as [string, T][],
        });
        const result = await work(tablesOf((name) => table(copy[name])));
        saved = copy;
        return result;
      });
      queue = next.catch(() => {});
      return next;
    },
  };
}

/** What is being typed, kept until it is saved or thrown away. */
export type NoteDraft = {
  key: string;
  /** What the note said when it was opened, to tell what was changed. */
  opened: NoteSecret | Sealed | null;
  now: NoteSecret | Sealed;
  at: number;
};
export const isSealed = (value: NoteSecret | Sealed): value is Sealed => "data" in value;

/** A picture of a note, kept here from the moment it is added. */
export type NoteMedia = { id: string; pageId: string; mime: string; bytes: Uint8Array<ArrayBuffer>; lock: MediaLock | null };
export type MediaLink = {
  get(id: string): Promise<Omit<NoteMedia, "id" | "pageId"> | null>;
  /** Resolves to why the server will never take it, or null when it has it. */
  put(media: NoteMedia): Promise<string | null>;
};
const mediaKey = (pageId: string, id: string) => `${pageId}/${id}`;
/** Every picture a text shows. */
export function mediaIn(content: NoteNode | null): string[] {
  if (!content) return [];
  return [...(content.type === "image" && typeof content.attrs?.media === "string" ? [content.attrs.media] : []), ...(content.content ?? []).flatMap(mediaIn)];
}
export function withMedia(node: NoteNode, ids: ReadonlyMap<string, string>): NoteNode {
  const id = node.type === "image" ? ids.get(String(node.attrs?.media)) : undefined;
  return { ...node, ...(id ? { attrs: { ...node.attrs, media: id } } : {}), ...(node.content ? { content: node.content.map((child) => withMedia(child, ids)) } : {}) };
}

export type NoteStatus = { sync: SyncState; pending: number; problems: number; onDevice: boolean; message?: string };
export type SendNotes = (request: NoteSyncRequest) => Promise<NoteSyncResponse>;
export type NotesSnapshot = {
  notes: LocalNote[]; drafts: ReadonlySet<string>; info: NotebookInfo | null;
  /** Changes to folders and comments that still have to be sent. */
  ops: NoteOp[];
  /** Who else has the open note in front of them. */
  here: { id: string; name: string }[];
};

const canSend = (note: LocalNote) => note.dirty && !note.blocked && !note.problem;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

export class NoteStore {
  private listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private closed = false;
  private reads = 0;
  private shown = 0;
  private quiet: ReturnType<typeof setTimeout> | undefined;
  private open: string | null = null;
  status: NoteStatus;
  /** Told when the server turned something down that is not a note. */
  private onRefused: (message: string) => void = () => {};
  tellRefusals(tell: (message: string) => void) { this.onRefused = tell; return () => { this.onRefused = () => {}; }; }
  /** A new object whenever anything in it changed. */
  snapshot: NotesSnapshot = { notes: [], drafts: new Set(), info: null, ops: [], here: [] };

  private constructor(readonly userId: string, private backend: Backend, private send: SendNotes, onDevice: boolean, private media: MediaLink | null) {
    this.status = { sync: "syncing", pending: 0, problems: 0, onDevice };
    if (onDevice && typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(DATABASES + userId);
      this.channel.onmessage = () => void this.refresh().catch(() => {});
    }
  }

  static async open(userId: string, send: SendNotes, media: MediaLink | null = null) {
    let backend: Backend | null = null;
    try {
      backend = onDevice(await openDatabase(DATABASES + userId));
    } catch {
      // Refused by the browser; said out loud through `onDevice`.
    }
    const store = new NoteStore(userId, backend ?? inMemory(), send, backend !== null, media);
    await store.refresh();
    await store.takeRescued();
    return store;
  }

  private rescueKey = (key = "") => `famora-note-rescue:${this.userId}:${key}`;
  /**
   * For the moment a page goes away: the database may not finish then, this does.
   * Never for a locked note, whose words must not be written down readable.
   */
  rescue(key: string, draft: Omit<NoteDraft, "key" | "at"> | null) {
    try {
      if (draft) localStorage.setItem(this.rescueKey(key), JSON.stringify({ ...draft, at: Date.now() }));
      else localStorage.removeItem(this.rescueKey(key));
    } catch { /* No room or not allowed: the draft in the database is all there is. */ }
  }
  /** Puts what a closing page left behind among the drafts. */
  private async takeRescued() {
    const start = this.rescueKey();
    let keys: string[] = [];
    try { keys = Object.keys(localStorage).filter((name) => name.startsWith(start)); } catch { return; }
    for (const name of keys) {
      try {
        const key = name.slice(start.length);
        const draft = JSON.parse(localStorage.getItem(name)!) as NoteDraft;
        await this.backend.run("readwrite", async ({ notes, drafts }) => {
          const note = await notes.get<LocalNote>(key);
          if (note ? note.data.sealed : !key.startsWith("new:")) return;
          if (((await drafts.get<NoteDraft>(key))?.at ?? 0) > draft.at) return;
          const { title, tags, content } = note?.data ?? {};
          if (!isSealed(draft.now) && !(note && sameValue({ title, tags, content }, draft.now))) drafts.put(key, { ...draft, key });
        });
      } catch { continue; }
      try { localStorage.removeItem(name); } catch { /* Read again next time. */ }
    }
    if (keys.length) await this.refresh();
  }

  close() {
    this.closed = true;
    clearTimeout(this.quiet);
    this.channel?.close();
    this.backend.close();
    this.listeners.clear();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  get = (id: string) => this.backend.run("readonly", ({ notes }) => notes.get<LocalNote>(id));

  async create(scope: NotebookScope, fields: NoteFields, { id = crypto.randomUUID() as string, made, media = [] }: { id?: string; made?: { createdAt: string; updatedAt: string }; media?: NoteMedia[] } = {}) {
    const note = { ...newNote(id, scope, noteFieldsSchema.parse(fields), new Date().toISOString()), ...made };
    await this.backend.run("readwrite", async (tables) => {
      if (await tables.notes.get(id)) throw new Error("This note already exists.");
      tables.notes.put(id, note);
      for (const picture of media) keepMedia(tables, picture);
    });
    await this.changed();
    void this.sync();
    return note;
  }

  /** `note` with an edit in it, for use inside `replace`. */
  edited = (note: LocalNote, fields: NoteFields) => editNote(note, noteFieldsSchema.parse(fields), new Date().toISOString());

  /** Changes a note and queues it. Resolves once it is safe on this device. */
  async edit(id: string, change: (note: LocalNote) => NoteFields | Promise<NoteFields>, options: { quiet?: boolean; keep?: boolean } = {}) {
    return this.replace(id, async (current) => {
      const next = this.edited(current, await change(current));
      return options.keep && next !== current ? { ...next, keep: true } : next;
    }, options);
  }

  /**
   * Like `edit`, for changes to the record itself. `change` always gets the
   * newest version and may take its time (encrypting does); when the note
   * changed meanwhile it is asked again, so nothing is overwritten unseen.
   */
  async replace(id: string, change: (note: LocalNote) => Promise<LocalNote>, { quiet = false }: { quiet?: boolean } = {}) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const current = await this.get(id);
      if (!current) throw new Error("This note is no longer available.");
      const next = await change(current);
      if (next === current) return next;
      const saved = await this.backend.run("readwrite", async ({ notes }) => {
        const newest = await notes.get<LocalNote>(id);
        if (newest?.edit !== current.edit || newest.rev !== current.rev || newest.stamp !== current.stamp) return false;
        notes.put(id, next);
        return true;
      });
      if (!saved) continue;
      await this.changed();
      if (quiet) this.syncSoon();
      else void this.sync();
      return next;
    }
    throw new Error("The change was not saved.");
  }

  /** Asks the server once more to take a note it refused. */
  retry = (id: string) => this.replace(id, async (note) => ({ ...note, problem: null, edit: note.edit + 1 }));

  getDraft = (key: string) => this.backend.run("readonly", ({ drafts }) => drafts.get<NoteDraft>(key));
  async setDraft(key: string, draft: Omit<NoteDraft, "key" | "at"> | null) {
    await this.backend.run("readwrite", async ({ drafts }) => {
      if (draft) drafts.put(key, { ...draft, key, at: Date.now() } satisfies NoteDraft);
      else drafts.delete(key);
    });
    await this.changed();
  }

  /** Something kept for this device only, like which documents are open. */
  getLocal = <T>(key: string) => this.backend.run("readonly", ({ meta }) => meta.get<T>(`local:${key}`));
  async setLocal(key: string, value: unknown) {
    await this.backend.run("readwrite", async ({ meta }) => (value === undefined ? meta.delete(`local:${key}`) : meta.put(`local:${key}`, value)));
  }

  /** Queues changes to folders or comments, or deletes a note for good. */
  async run(...ops: NewNoteOp[]) {
    await this.backend.run("readwrite", async (tables) => {
      let at = Date.now();
      for (const op of ops) {
        const note = "pageId" in op ? await tables.notes.get<LocalNote>(op.pageId) : null;
        // The server never heard of it: nothing to ask.
        if (op.op === "erase" && note?.rev === 0) { await forget(tables, op.pageId); continue; }
        const key = crypto.randomUUID();
        // Keys sort by time, so the queue keeps its order.
        tables.ops.put(`${String(at++).padStart(15, "0")}${key}`, noteOpSchema.parse({ ...op, key }));
      }
    });
    await this.changed();
    void this.sync();
  }

  async addMedia(media: NoteMedia) {
    await this.backend.run("readwrite", async (tables) => keepMedia(tables, media));
    this.syncSoon();
  }
  /** A picture, from this device or else from the server. */
  async getMedia(pageId: string, id: string): Promise<NoteMedia | null> {
    const kept = await this.backend.run("readonly", ({ media }) => media.get<NoteMedia>(mediaKey(pageId, id)));
    if (kept || !this.media) return kept ?? null;
    const found = await this.media.get(id);
    if (!found) return null;
    const media = { id, pageId, ...found };
    await this.backend.run("readwrite", async (tables) => {
      const note = await tables.notes.get<LocalNote>(pageId);
      // A readable picture of a note that got locked meanwhile must not stay here.
      if (note && (media.lock || !note.data.sealed)) tables.media.put(mediaKey(pageId, id), media);
    });
    return media;
  }
  /** Puts an encrypted picture in the place of a readable one, or the reverse, on the server and here. */
  async swapMedia(media: NoteMedia) {
    if (!this.media) throw new SyncFailure("offline");
    const refused = await this.media.put(media);
    if (refused) throw new Error(refused);
    await this.backend.run("readwrite", async (tables) => {
      tables.media.put(mediaKey(media.pageId, media.id), media);
      tables.uploads.delete(mediaKey(media.pageId, media.id));
    });
  }
  hasUploads = (pageId: string) => this.backend.run("readonly", async ({ uploads }) => (await uploads.under(`${pageId}/`)).length > 0);
  /**
   * Pictures belong to one note. Those that came along from another one, by
   * copying text or a whole note, get a copy of their own.
   */
  async ownMedia(pageId: string, content: NoteNode, from?: string): Promise<{ content: NoteNode; media: NoteMedia[] }> {
    const ids = [...new Set(mediaIn(content))];
    const media: NoteMedia[] = [];
    const renamed = new Map<string, string>();
    if (ids.length) {
      const others = from ? [from] : this.snapshot.notes.filter((note) => note.id !== pageId).map((note) => note.id);
      for (const id of ids) {
        if (await this.backend.run("readonly", ({ media: table }) => table.get(mediaKey(pageId, id)))) continue;
        for (const other of others) {
          let found = await this.backend.run("readonly", ({ media: table }) => table.get<NoteMedia>(mediaKey(other, id)));
          if (!found && from) found = (await this.getMedia(from, id).catch(() => null)) ?? undefined;
          if (!found || found.lock) continue;
          const copy = { ...found, id: crypto.randomUUID(), pageId };
          media.push(copy);
          renamed.set(id, copy.id);
          break;
        }
      }
    }
    return { content: renamed.size ? withMedia(content, renamed) : content, media };
  }

  get looking() { return this.open !== null; }
  /** The note in front of the member, or null. */
  look(id: string | null) {
    if (this.open === id) return;
    this.open = id;
    if (this.snapshot.here.length) this.snapshot = { ...this.snapshot, here: [] };
    if (id) void this.sync();
  }

  /** While typing: often enough for others to follow, not at every word. */
  private syncSoon() {
    if (this.quiet || this.closed) return;
    this.quiet = setTimeout(() => { this.quiet = undefined; void this.sync(); }, 2500);
  }

  /** Sends what waits and fetches what is new. Safe to call at any moment. */
  sync(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    clearTimeout(this.quiet);
    this.quiet = undefined;
    this.running = (async () => {
      do {
        this.again = false;
        try {
          // Two tabs share the queue; only one may empty it at a time.
          if (this.status.onDevice && globalThis.navigator?.locks)
            await navigator.locks.request(DATABASES + this.userId, () => this.exchange());
          else await this.exchange();
          await this.refresh("idle");
        } catch (error) {
          if (this.closed) break;
          const failure = error instanceof SyncFailure ? error : new SyncFailure("error");
          await this.refresh(failure.state, failure.message === failure.state ? undefined : failure.message).catch(() => {});
        }
      } while (this.again && !this.closed);
      this.running = null;
    })();
    return this.running;
  }

  private async exchange() {
    await this.refresh("syncing");
    // Enough for any real queue; a server that keeps refusing cannot loop us.
    for (let round = 0; round < 400; round++) {
      const { changes, edits, known, ops } = await this.prepare();
      const open = this.open;
      const answer = await this.send({ changes, known, ops: [...ops.values()], open });
      let here = this.snapshot.here;
      await this.backend.run("readwrite", async (tables) => {
        const { notes, drafts, meta } = tables;
        const settled = new Set(answer.settled);
        for (const [key, op] of ops) if (settled.has(op.key)) tables.ops.delete(key);
        const sent = new Map(changes.map((change) => [change.id, change.fields]));
        for (const { id, ...state } of answer.accepted) {
          const current = await notes.get<LocalNote>(id);
          if (current && sent.has(id)) notes.put(id, acceptNote(current, sent.get(id)!, edits.get(id)!, state));
        }
        const arrived = new Map(answer.notes.map((note) => [note.id, note]));
        const refused = new Map(answer.refused.map((refusal) => [refusal.id, refusal]));
        for (const id of answer.gone) if (!refused.has(id)) refused.set(id, { id, reason: "gone", message: "This note is no longer available." });
        for (const [id, { reason, message }] of refused) {
          const current = await notes.get<LocalNote>(id);
          if (!current) continue;
          // Switched off for now, not taken away: what waits keeps waiting.
          const closed = !answer.scopes[current.scope];
          const remote = arrived.get(id);
          const lost = reason === "gone" || (reason === "denied" && !closed);
          if (!lost || (closed && current.dirty)) {
            if (current.dirty && sent.has(id) && current.edit === edits.get(id)) notes.put(id, { ...current, problem: message });
            continue;
          }
          // Not theirs to change any more. Their words become their own note.
          if (current.dirty && wroteInNote(current)) {
            if (current.rev === 0 || current.data.sealed || !answer.scopes.personal) {
              notes.put(id, { ...current, problem: message });
              continue;
            }
            const copy = newNote(crypto.randomUUID(), "personal", { ...current.data, status: "ACTIVE", isPinned: false, isFavorite: false }, current.updatedAt);
            // Its pictures go with it.
            const renamed = new Map<string, string>();
            for (const media of (await tables.media.under<NoteMedia>(`${id}/`)).map(([, row]) => row)) {
              if (media.lock || !mediaIn(copy.data.content).includes(media.id)) continue;
              const own = { ...media, id: crypto.randomUUID(), pageId: copy.id };
              renamed.set(media.id, own.id);
              keepMedia(tables, own);
            }
            if (renamed.size) copy.data = { ...copy.data, content: withMedia(copy.data.content!, renamed) };
            notes.put(copy.id, { ...copy, rescued: true });
          }
          if (reason === "gone") await forget(tables, id);
          else if (remote) notes.put(id, { ...receiveNote({ ...current, dirty: false }, remote), stamp: remote.stamp });
          else notes.put(id, { ...current, data: current.base ?? current.data, base: null, sent: [], dirty: false, stamp: "" });
          arrived.delete(id);
        }
        for (const remote of arrived.values()) {
          const current = await notes.get<LocalNote>(remote.id);
          notes.put(remote.id, receiveNote(current, remote));
          // Locked elsewhere: no readable picture of it may stay on this device.
          if (remote.fields.sealed && !current?.data.sealed)
            for (const [key, media] of await tables.media.under<NoteMedia>(`${remote.id}/`)) if (!media.lock) { tables.media.delete(key); tables.uploads.delete(key); }
          // A draft of a text that got locked elsewhere has nothing new in it.
          const draft = remote.fields.sealed ? await drafts.get<NoteDraft>(remote.id) : undefined;
          if (draft && draft.opened && !isSealed(draft.now) && JSON.stringify(draft.now) === JSON.stringify(draft.opened)) drafts.delete(remote.id);
        }
        meta.put("info", { scopes: answer.scopes, members: answer.members, groups: answer.groups, me: answer.me } satisfies NotebookInfo);
      });
      if (open === this.open) here = answer.here;
      this.snapshot = { ...this.snapshot, here };
      for (const message of answer.failed) this.onRefused(message);
      await this.changed();
      if (!answer.more && !this.snapshot.notes.some(canSend) && !(await this.sendableOps())) return this.upload();
    }
    throw new SyncFailure("error");
  }

  private sendableOps = () => this.backend.run("readonly", async (tables) => (await readyOps(tables, new Set())).length > 0);

  /** Pictures follow once the server knows their note. */
  private async upload() {
    if (!this.media) return;
    const waiting = await this.backend.run("readonly", ({ uploads }) => uploads.under<{ refused?: boolean }>(""));
    for (const [key, { refused }] of waiting) {
      if (refused) continue;
      const found = await this.backend.run("readonly", async ({ media, notes }) => {
        const picture = await media.get<NoteMedia>(key);
        return picture && { picture, note: await notes.get<LocalNote>(picture.pageId) };
      });
      if (found && !found.note?.rev) continue;
      const problem = found ? await this.media.put(found.picture) : null;
      await this.backend.run("readwrite", async ({ uploads }) => (problem ? uploads.put(key, { refused: true }) : uploads.delete(key)));
      if (problem) this.onRefused(problem);
    }
  }

  /** Picks what fits in one request and remembers that it was sent. */
  private prepare() {
    return this.backend.run("readwrite", async (tables) => {
      const { notes } = tables;
      const all = await notes.all<LocalNote>();
      const known: Record<string, string> = {};
      for (const note of all) if (note.rev) known[note.id] = note.blocked?.stamp ?? note.stamp;
      let room = NOTE_LIMITS.requestBytes * 0.95 - bytes(known);
      const changes: NoteChange[] = [];
      const edits = new Map<string, number>();
      for (const note of all) {
        if (!canSend(note) || changes.length === NOTE_LIMITS.changes) continue;
        const change: NoteChange = {
          id: note.id, scope: note.scope, base: note.rev, fields: note.data,
          ...(note.keep ? { keep: true } : {}), ...(note.rev === 0 ? { made: { createdAt: note.createdAt, updatedAt: note.updatedAt } } : {}),
        };
        room -= bytes(change);
        if (room < 0 && changes.length) break;
        changes.push(change);
        edits.set(note.id, note.edit);
        notes.put(note.id, sendingNote(note));
      }
      const ops = new Map<string, NoteOp>();
      for (const [key, op] of await readyOps(tables, new Set(edits.keys()))) {
        room -= bytes(op);
        if (ops.size === NOTE_LIMITS.ops || (room < 0 && ops.size + changes.length)) break;
        ops.set(key, op);
      }
      return { changes, edits, known, ops };
    });
  }

  private async changed() {
    this.channel?.postMessage(0);
    await this.refresh();
  }

  private async refresh(sync = this.status.sync, message?: string) {
    const read = ++this.reads;
    const next = await this.backend.run("readonly", async ({ notes, drafts, meta, ops }) => {
      const waiting = await ops.all<NoteOp>();
      const erased = new Set(waiting.flatMap((op) => (op.op === "erase" ? [op.pageId] : [])));
      const info = (await meta.get<NotebookInfo>("info")) ?? null;
      return {
        notes: (await notes.all<LocalNote>()).filter((note) => !erased.has(note.id)),
        drafts: new Set((await drafts.all<NoteDraft>()).map((draft) => draft.key)),
        info: info && { ...info, groups: info.groups ?? [], me: info.me ?? "" }, ops: waiting,
      };
    });
    // A slower, older read must not replace a newer one.
    if (read > this.shown) {
      this.shown = read;
      this.snapshot = { ...next, here: this.snapshot.here };
    }
    this.status = {
      sync, onDevice: this.status.onDevice,
      pending: next.notes.filter((note) => note.dirty).length + next.ops.length,
      problems: next.notes.filter((note) => note.problem || note.blocked).length,
      ...(message ? { message } : {}),
    };
    for (const listener of this.listeners) listener();
  }
}

function keepMedia(tables: Tables, media: NoteMedia) {
  const key = mediaKey(media.pageId, media.id);
  tables.media.put(key, media);
  tables.uploads.put(key, {});
}
/** Everything this device has of a note. */
async function forget(tables: Tables, id: string) {
  tables.notes.delete(id);
  for (const table of [tables.media, tables.uploads]) for (const [key] of await table.under(`${id}/`)) table.delete(key);
  for (const [key, op] of await tables.ops.under<NoteOp>("")) if ("pageId" in op && op.pageId === id) tables.ops.delete(key);
}
/** Comments on a note the server does not have yet wait for it. */
async function readyOps({ ops, notes }: Tables, sending: ReadonlySet<string>) {
  const ready: [string, NoteOp][] = [];
  for (const [key, op] of await ops.under<NoteOp>("")) {
    const note = "pageId" in op ? await notes.get<LocalNote>(op.pageId) : null;
    if (note?.rev === 0 && !sending.has(note.id)) continue;
    ready.push([key, op]);
  }
  return ready;
}

/**
 * Takes a member's notes off this browser when they sign out. Notes and drafts
 * that could not be sent yet stay, for the next time the same member signs in.
 */
export async function forgetNoteStores() {
  if (typeof indexedDB === "undefined" || !indexedDB.databases) return;
  for (const { name } of await indexedDB.databases()) {
    if (!name?.startsWith(DATABASES)) continue;
    const database = await openDatabase(name);
    const backend = onDevice(database);
    const waiting = await backend.run("readwrite", async ({ notes, drafts, ops, media, uploads }) => {
      const rows = await notes.all<LocalNote>();
      const open = await drafts.all<NoteDraft>();
      const kept = new Set(open.map((draft) => draft.key));
      for (const note of rows) if (!note.dirty && !kept.has(note.id)) notes.delete(note.id);
      const unsent = new Set((await uploads.under("")).map(([key]) => key));
      for (const [key] of await media.under("")) if (!unsent.has(key)) media.delete(key);
      return open.length > 0 || rows.some((note) => note.dirty) || unsent.size > 0 || (await ops.all()).length > 0;
    });
    backend.close();
    if (!waiting) await wait(indexedDB.deleteDatabase(name));
  }
}
