/**
 * Where a member's tools live in this browser. Everything is read from and
 * written to IndexedDB first, so the tools work without a connection; changes
 * wait here until the server has taken them.
 */
import {
  RECORD_LIMITS,
  acceptRecord,
  editRecord,
  receiveRecord,
  toChange,
  type LocalRecord,
  type RecordData,
  type SyncRequest,
  type SyncResponse,
  type ToolChange,
  type ToolKey,
} from "@/lib/tools/records";

const RECORDS = "records";
const META = "meta"; // the sync cursor, and things that stay on this device
const databaseName = (userId: string) => `famora-tools-${userId}`;

export type SyncState = "idle" | "syncing" | "offline" | "signed-out" | "error";
export type StoreStatus = { sync: SyncState; pending: number; message?: string };
export type Send = (request: SyncRequest) => Promise<SyncResponse>;
export class SyncFailure extends Error {
  constructor(readonly state: Exclude<SyncState, "idle" | "syncing">, message?: string) {
    super(message ?? state);
  }
}

const wait = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function openDatabase(name: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const records = request.result.createObjectStore(RECORDS, { keyPath: "id" });
      records.createIndex("place", ["tool", "kind"]);
      records.createIndex("dirty", "dirty");
      request.result.createObjectStore(META);
    };
    request.onsuccess = () => {
      // Another tab wants to delete or upgrade it.
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("The tool storage is in use by another tab."));
  });
}

export class ToolStore {
  private listeners = new Set<() => void>();
  private channel: BroadcastChannel | null;
  private running: Promise<void> | null = null;
  private again = false;
  status: StoreStatus = { sync: "syncing", pending: 0 };
  /** Goes up whenever saved data may have changed. */
  version = 0;

  private constructor(
    readonly userId: string,
    private database: IDBDatabase,
    private send: Send,
  ) {
    this.channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(databaseName(userId));
    if (this.channel) this.channel.onmessage = () => void this.reload().catch(() => {});
  }

  static async open(userId: string, send: Send) {
    const store = new ToolStore(userId, await openDatabase(databaseName(userId)), send);
    await store.refresh();
    return store;
  }

  close() {
    this.channel?.close();
    this.database.close();
    this.listeners.clear();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Every record that is not deleted, for a backup. */
  async all() {
    const rows: LocalRecord[] = await wait(this.database.transaction(RECORDS).objectStore(RECORDS).getAll());
    return rows.filter((row) => row.data !== null);
  }

  /** One record; null when it is not here. */
  async get(id: string): Promise<RecordData | null> {
    const row: LocalRecord | undefined = await wait(this.database.transaction(RECORDS).objectStore(RECORDS).get(id));
    return row?.data ?? null;
  }
  /** Records that are not deleted. */
  async list(tool: ToolKey, kind: string) {
    const index = this.database.transaction(RECORDS).objectStore(RECORDS).index("place");
    const rows: LocalRecord[] = await wait(index.getAll([tool, kind]));
    return rows.filter((row): row is LocalRecord & { data: RecordData } => row.data !== null);
  }

  /**
   * Changes records and queues them for the server. Resolves once they are
   * safely on this device. `change` gets the newest data, so two tabs that
   * change different fields do not undo each other.
   */
  async edit(
    items: { id: string; tool: ToolKey; kind: string; change: (data: RecordData | null) => RecordData | null }[],
  ) {
    await this.write(async (records) => {
      for (const { id, tool, kind, change } of items) {
        const current: LocalRecord | undefined = await wait(records.get(id));
        const data = change(current?.data ?? null);
        // The server would refuse it, and everything queued behind it.
        if (data && !fits(data)) throw new Error("This item is too large to save.");
        if (!current && data === null) continue;
        records.put(editRecord(current, { id, tool, kind, data }, Date.now()));
      }
    });
    await this.changed();
    void this.sync();
  }

  /** Something that belongs to this device only, like a background image. */
  async getLocal<T>(key: string): Promise<T | undefined> {
    return wait(this.database.transaction(META).objectStore(META).get(`local:${key}`));
  }
  /** Changes it in one step, so two tabs never undo each other. Returning the same value saves nothing. */
  async editLocal<T>(key: string, change: (value: T | undefined) => T): Promise<T> {
    let result!: { before: T | undefined; after: T };
    await this.write(async (_, meta) => {
      const before = await wait<T | undefined>(meta.get(`local:${key}`));
      result = { before, after: change(before) };
      if (result.after !== before) meta.put(result.after, `local:${key}`);
    });
    if (result.after !== result.before) await this.changed();
    return result.after;
  }
  async setLocal(key: string, value: unknown) {
    await this.write((_, meta) => {
      if (value === undefined) meta.delete(`local:${key}`);
      else meta.put(value, `local:${key}`);
    });
    await this.changed();
  }

  /** Sends what waits and fetches what is new. Safe to call at any moment. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          // Two tabs share the queue; only one may empty it at a time.
          if (globalThis.navigator?.locks)
            await navigator.locks.request(databaseName(this.userId), () => this.exchange());
          else await this.exchange();
          await this.refresh("idle");
        } catch (error) {
          const failure = error instanceof SyncFailure ? error : new SyncFailure("error");
          await this.refresh(failure.state, failure.message).catch(() => {});
        }
        // Asked again meanwhile, perhaps because the connection came back.
      } while (this.again);
      this.running = null;
    })();
    return this.running;
  }

  private async exchange() {
    await this.refresh("syncing");
    // Enough for any real queue; a server that keeps refusing cannot loop us.
    for (let round = 0; round < 400; round++) {
      const transaction = this.database.transaction([RECORDS, META]);
      const [dirty, cursor] = await Promise.all([
        wait<LocalRecord[]>(
          transaction.objectStore(RECORDS).index("dirty").getAll(IDBKeyRange.only(1), RECORD_LIMITS.changes),
        ),
        wait<number | undefined>(transaction.objectStore(META).get("cursor")),
      ]);
      const changes = fitting(dirty.map(toChange));
      const answer = await this.send({ since: cursor ?? 0, changes });
      const sent = new Map(changes.map((change) => [change.id, change]));
      await this.write(async (records, meta) => {
        for (const { id, rev } of answer.accepted) {
          const current: LocalRecord | undefined = await wait(records.get(id));
          const change = sent.get(id);
          if (current && change) keep(records, acceptRecord(current, change, rev));
        }
        for (const remote of answer.records)
          keep(records, receiveRecord(await wait(records.get(remote.id)), remote));
        meta.put(answer.cursor, "cursor");
      });
      await this.changed();
      const left = await wait(this.database.transaction(RECORDS).objectStore(RECORDS).index("dirty").count(IDBKeyRange.only(1)));
      if (!answer.more && !left) return;
    }
    throw new SyncFailure("error");
  }

  private async write(work: (records: IDBObjectStore, meta: IDBObjectStore) => void | Promise<void>) {
    const transaction = this.database.transaction([RECORDS, META], "readwrite", { durability: "strict" });
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("The change was not saved."));
    });
    try {
      await work(transaction.objectStore(RECORDS), transaction.objectStore(META));
    } catch (error) {
      done.catch(() => {});
      try {
        transaction.abort();
      } catch {
        // Already stopped by the failure itself.
      }
      throw error;
    }
    await done;
  }

  private async changed() {
    this.channel?.postMessage(0);
    await this.reload();
  }
  private async reload() {
    this.version++;
    await this.refresh();
  }

  private async refresh(sync = this.status.sync, message?: string) {
    const pending = await wait(
      this.database.transaction(RECORDS).objectStore(RECORDS).index("dirty").count(IDBKeyRange.only(1)),
    );
    this.status = { sync, pending, ...(message ? { message } : {}) };
    for (const listener of this.listeners) listener();
  }
}

/** A deletion both sides know about leaves nothing behind on the device. */
function keep(records: IDBObjectStore, record: LocalRecord) {
  if (record.data === null && !record.dirty) records.delete(record.id);
  else records.put(record);
}

function fits(data: RecordData) {
  const text = JSON.stringify(data);
  return new TextEncoder().encode(text).length <= RECORD_LIMITS.dataBytes && !text.includes("\\u0000");
}

/** As many changes as one request may hold. */
function fitting(changes: ToolChange[]) {
  let room = RECORD_LIMITS.requestBytes * 0.9;
  const encoder = new TextEncoder();
  const fit = changes.filter((change) => (room -= encoder.encode(JSON.stringify(change)).length) > 0);
  return fit.length ? fit : changes.slice(0, 1);
}

/**
 * Takes a member's tools off this browser when they sign out. Anything that
 * could not be sent yet stays, for the next time the same member signs in.
 */
export async function forgetToolStores() {
  if (typeof indexedDB === "undefined" || !indexedDB.databases) return;
  for (const { name } of await indexedDB.databases()) {
    if (!name?.startsWith("famora-tools-")) continue;
    const database = await openDatabase(name);
    const waiting = await wait(
      database.transaction(RECORDS).objectStore(RECORDS).index("dirty").count(IDBKeyRange.only(1)),
    );
    database.close();
    if (!waiting) await wait(indexedDB.deleteDatabase(name));
  }
}
