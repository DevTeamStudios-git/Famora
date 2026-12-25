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
} from './common/records';
import type { Disk, Write } from './native';

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';
export type StoreStatus = { sync: SyncState; pending: number };
export type Edit = {
  id: string;
  tool: ToolKey;
  kind: string;
  change: (data: RecordData | null) => RecordData | null;
};
type Saved = LocalRecord & { data: RecordData };

/** The size in UTF-8, which the server counts too. */
const size = (value: unknown) => {
  let bytes = 0;
  for (const char of JSON.stringify(value)) {
    const code = char.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
};

/**
 * The phone's twin of src/lib/tools/store.ts: every change is on the phone
 * first and goes to the server when it can. Both follow common/records.ts.
 */
export class PhoneStore {
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private stopWatching: () => void;
  private closed = false;
  status: StoreStatus = { sync: 'idle', pending: 0 };
  /** Goes up whenever saved records may have changed. */
  version = 0;

  constructor(
    private disk: Disk,
    private send: (request: SyncRequest) => Promise<SyncResponse>,
    /** Tells a lost connection from an answer that says no. */
    private isRefusal: (error: unknown) => boolean = () => false,
  ) {
    this.stopWatching = disk.watch(() => {
      this.changed();
      // Something stopped on the lock screen, for the other devices.
      this.sync();
    });
  }

  close() {
    this.closed = true;
    this.stopWatching();
    this.listeners.clear();
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  list(tool: ToolKey, kind: string) {
    return this.disk.list(tool, kind) as Promise<Saved[]>;
  }

  /** Resolves once the changes are safely on this phone. */
  async edit(items: Edit[]) {
    await this.update(
      items.map(item => item.id),
      known => {
        // An id may be there twice; the second change builds on the first.
        const rows = new Map(known);
        for (const { id, tool, kind, change } of items) {
          const current = rows.get(id);
          const data = change(current?.data ?? null);
          if (data && (size(data) > RECORD_LIMITS.dataBytes || JSON.stringify(data).includes('\\u0000')))
            throw new Error('This item is too large to save.');
          if (current || data) rows.set(id, editRecord(current, { id, tool, kind, data }, Date.now()));
        }
        return [...rows.values()].filter(row => row !== known.get(row.id));
      },
    );
    this.sync();
  }

  /** Reads, works out and saves; again when the lock screen or a push message was faster. */
  private async update(ids: string[], next: (known: Map<string, LocalRecord>) => LocalRecord[], cursor?: number) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const known = new Map((await this.disk.find([...new Set(ids)])).map(row => [row.id, row]));
      const rows = next(known).map((row): Write => {
        const was = known.get(row.id);
        return was ? { ...row, was: { rev: was.rev, editedAt: was.editedAt } } : row;
      });
      if (!rows.length && cursor === undefined) return;
      if (await this.disk.write(rows, cursor)) {
        if (rows.length) this.changed();
        return;
      }
    }
    throw new Error('Your change could not be saved on this device.');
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
          await this.exchange();
          await this.report('idle');
        } catch (error) {
          await this.report(this.isRefusal(error) ? 'error' : 'offline').catch(() => {});
        }
      } while (this.again && !this.closed);
      this.running = null;
    })();
    return this.running;
  }

  private async exchange() {
    await this.report('syncing');
    for (let round = 0; round < 400 && !this.closed; round++) {
      const { rows, cursor } = await this.disk.waiting(RECORD_LIMITS.changes);
      const changes = fitting(rows.map(toChange));
      const answer = await this.send({ since: cursor, changes });
      if (this.closed) return;
      const sent = new Map(changes.map(change => [change.id, change]));
      await this.update(
        [...answer.accepted.map(row => row.id), ...answer.records.map(row => row.id)],
        known => {
          const next = new Map(known);
          for (const { id, rev } of answer.accepted) {
            const [current, change] = [next.get(id), sent.get(id)];
            if (current && change) next.set(id, acceptRecord(current, change, rev));
          }
          for (const remote of answer.records) next.set(remote.id, receiveRecord(next.get(remote.id), remote));
          return [...next.values()].filter(row => row !== known.get(row.id));
        },
        answer.cursor,
      );
      if (!answer.more && !(await this.disk.waiting(1)).count) return;
    }
    if (!this.closed) throw new Error('The server keeps refusing.');
  }

  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }
  private async report(sync: SyncState) {
    const { count } = await this.disk.waiting(1);
    this.status = { sync, pending: count };
    for (const listener of this.listeners) listener();
  }
}

/** As many changes as one request may hold. */
function fitting(changes: ToolChange[]) {
  let room = RECORD_LIMITS.requestBytes * 0.9;
  const fit = changes.filter(change => (room -= size(change)) > 0);
  return fit.length ? fit : changes.slice(0, 1);
}
