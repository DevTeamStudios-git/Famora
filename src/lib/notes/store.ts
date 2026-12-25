/**
 * A member's notes in this browser. Everything is read from and written to
 * IndexedDB first; changes wait here until the server has taken them, and
 * nothing waiting is ever thrown away without the member asking for it.
 *
 * Browsers that refuse IndexedDB (some private windows) get the same store in
 * memory: notes then work as long as the page is open and connected.
 */
import { SyncFailure, type SyncState } from "@/lib/tools/store";
import {
  NOTE_LIMITS, noteFieldsSchema, acceptNote, editNote, newNote, receiveNote, sendingNote, wroteInNote,
  type LocalNote, type NoteChange, type NoteFields, type NotebookInfo, type NoteSyncRequest, type NoteSyncResponse,
} from "@/lib/notes/records";
import type { NoteSecret, Sealed } from "@/lib/notes/seal";
import type { NotebookScope } from "@/lib/notebook";

const DATABASES = "famora-notes-";
const TABLES = ["notes", "drafts", "meta"] as const;
type Table = {
  get<T>(key: string): Promise<T | undefined>;
  all<T>(): Promise<T[]>;
  put(key: string, value: unknown): void;
  delete(key: string): void;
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
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => { for (const table of TABLES) request.result.createObjectStore(table); };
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
        };
      };
      try {
        const result = await work({ notes: table("notes"), drafts: table("drafts"), meta: table("meta") });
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

function inMemory(): Backend {
  let saved = { notes: new Map(), drafts: new Map(), meta: new Map() } as Record<keyof Tables, Map<string, unknown>>;
  let queue: Promise<unknown> = Promise.resolve();
  return {
    close() {},
    run(_, work) {
      const next = queue.then(async () => {
        const copy = { notes: new Map(saved.notes), drafts: new Map(saved.drafts), meta: new Map(saved.meta) };
        const table = (rows: Map<string, unknown>): Table => ({
          get: async <T>(key: string) => rows.get(key) as T | undefined,
          all: async <T>() => [...rows.values()] as T[],
          put: (key, value) => void rows.set(key, structuredClone(value)),
          delete: (key) => void rows.delete(key),
        });
        const result = await work({ notes: table(copy.notes), drafts: table(copy.drafts), meta: table(copy.meta) });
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

export type NoteStatus = { sync: SyncState; pending: number; problems: number; onDevice: boolean; message?: string };
export type SendNotes = (request: NoteSyncRequest) => Promise<NoteSyncResponse>;
export type NotesSnapshot = { notes: LocalNote[]; drafts: ReadonlySet<string>; info: NotebookInfo | null };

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
  status: NoteStatus;
  /** A new object whenever anything in it changed. */
  snapshot: NotesSnapshot = { notes: [], drafts: new Set(), info: null };

  private constructor(readonly userId: string, private backend: Backend, private send: SendNotes, onDevice: boolean) {
    this.status = { sync: "syncing", pending: 0, problems: 0, onDevice };
    if (onDevice && typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(DATABASES + userId);
      this.channel.onmessage = () => void this.refresh().catch(() => {});
    }
  }

  static async open(userId: string, send: SendNotes) {
    let backend: Backend | null = null;
    try {
      backend = onDevice(await openDatabase(DATABASES + userId));
    } catch {
      // Refused by the browser; said out loud through `onDevice`.
    }
    const store = new NoteStore(userId, backend ?? inMemory(), send, backend !== null);
    await store.refresh();
    return store;
  }

  close() {
    this.closed = true;
    this.channel?.close();
    this.backend.close();
    this.listeners.clear();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  get = (id: string) => this.backend.run("readonly", ({ notes }) => notes.get<LocalNote>(id));

  async create(scope: NotebookScope, fields: NoteFields) {
    const id = crypto.randomUUID();
    const note = newNote(id, scope, noteFieldsSchema.parse(fields), new Date().toISOString());
    await this.backend.run("readwrite", async ({ notes }) => notes.put(id, note));
    await this.changed();
    void this.sync();
    return note;
  }

  /** `note` with an edit in it, for use inside `replace`. */
  edited = (note: LocalNote, fields: NoteFields) => editNote(note, noteFieldsSchema.parse(fields), new Date().toISOString());

  /** Changes a note and queues it. Resolves once it is safe on this device. */
  async edit(id: string, change: (note: LocalNote) => NoteFields | Promise<NoteFields>) {
    return this.replace(id, async (current) => this.edited(current, await change(current)));
  }

  /**
   * Like `edit`, for changes to the record itself. `change` always gets the
   * newest version and may take its time (encrypting does); when the note
   * changed meanwhile it is asked again, so nothing is overwritten unseen.
   */
  async replace(id: string, change: (note: LocalNote) => Promise<LocalNote>) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const current = await this.get(id);
      if (!current) throw new Error("This note is no longer available.");
      const next = await change(current);
      const saved = await this.backend.run("readwrite", async ({ notes }) => {
        const newest = await notes.get<LocalNote>(id);
        if (newest?.edit !== current.edit || newest.rev !== current.rev || newest.stamp !== current.stamp) return false;
        notes.put(id, next);
        return true;
      });
      if (!saved) continue;
      await this.changed();
      void this.sync();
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

  /** Sends what waits and fetches what is new. Safe to call at any moment. */
  sync(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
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
      const { changes, edits, known } = await this.prepare();
      const answer = await this.send({ changes, known });
      await this.backend.run("readwrite", async ({ notes, drafts, meta }) => {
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
            notes.put(copy.id, { ...copy, rescued: true });
          }
          if (reason === "gone") notes.delete(id);
          else if (remote) notes.put(id, { ...receiveNote({ ...current, dirty: false }, remote), stamp: remote.stamp });
          else notes.put(id, { ...current, data: current.base ?? current.data, base: null, sent: [], dirty: false, stamp: "" });
          arrived.delete(id);
        }
        for (const remote of arrived.values()) {
          const current = await notes.get<LocalNote>(remote.id);
          notes.put(remote.id, receiveNote(current, remote));
          // A draft of a text that got locked elsewhere has nothing new in it.
          const draft = remote.fields.sealed ? await drafts.get<NoteDraft>(remote.id) : undefined;
          if (draft && draft.opened && !isSealed(draft.now) && JSON.stringify(draft.now) === JSON.stringify(draft.opened)) drafts.delete(remote.id);
        }
        meta.put("info", { scopes: answer.scopes, members: answer.members } satisfies NotebookInfo);
      });
      await this.changed();
      if (!answer.more && !this.snapshot.notes.some(canSend)) return;
    }
    throw new SyncFailure("error");
  }

  /** Picks what fits in one request and remembers that it was sent. */
  private prepare() {
    return this.backend.run("readwrite", async ({ notes }) => {
      const all = await notes.all<LocalNote>();
      const known: Record<string, string> = {};
      for (const note of all) if (note.rev) known[note.id] = note.blocked?.stamp ?? note.stamp;
      let room = NOTE_LIMITS.requestBytes * 0.95 - bytes(known);
      const changes: NoteChange[] = [];
      const edits = new Map<string, number>();
      for (const note of all) {
        if (!canSend(note) || changes.length === NOTE_LIMITS.changes) continue;
        const change = { id: note.id, scope: note.scope, base: note.rev, fields: note.data };
        room -= bytes(change);
        if (room < 0 && changes.length) break;
        changes.push(change);
        edits.set(note.id, note.edit);
        notes.put(note.id, sendingNote(note));
      }
      return { changes, edits, known };
    });
  }

  private async changed() {
    this.channel?.postMessage(0);
    await this.refresh();
  }

  private async refresh(sync = this.status.sync, message?: string) {
    const read = ++this.reads;
    const next = await this.backend.run("readonly", async ({ notes, drafts, meta }) => ({
      notes: await notes.all<LocalNote>(),
      drafts: new Set((await drafts.all<NoteDraft>()).map((draft) => draft.key)),
      info: (await meta.get<NotebookInfo>("info")) ?? null,
    }));
    // A slower, older read must not replace a newer one.
    if (read > this.shown) {
      this.shown = read;
      this.snapshot = next;
    }
    this.status = {
      sync, onDevice: this.status.onDevice,
      pending: next.notes.filter((note) => note.dirty).length,
      problems: next.notes.filter((note) => note.problem || note.blocked).length,
      ...(message ? { message } : {}),
    };
    for (const listener of this.listeners) listener();
  }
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
    const waiting = await backend.run("readwrite", async ({ notes, drafts }) => {
      const rows = await notes.all<LocalNote>();
      const open = await drafts.all<NoteDraft>();
      const kept = new Set(open.map((draft) => draft.key));
      for (const note of rows) if (!note.dirty && !kept.has(note.id)) notes.delete(note.id);
      return open.length > 0 || rows.some((note) => note.dirty);
    });
    backend.close();
    if (!waiting) await wait(indexedDB.deleteDatabase(name));
  }
}
