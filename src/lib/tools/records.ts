/**
 * What members keep in their personal tools, and how a change made on one
 * device meets a change made on another. No browser or server code in here:
 * both sides and the tests use the same rules.
 */
export const TOOLS = ["suite", "calculator", "clock", "notebook"] as const; // "suite": shared settings
export type ToolKey = (typeof TOOLS)[number];

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type RecordData = { [key: string]: Json };

export const RECORD_LIMITS = {
  dataBytes: 64 * 1024,
  changes: 100,
  requestBytes: 1024 * 1024,
  perMember: 20_000,
  page: 500,
  /** A page of large records ends sooner. */
  pageBytes: 1024 * 1024,
} as const;

/** A change a device sends. `data: null` deletes. `base` is the rev it knew. */
export type ToolChange = {
  id: string;
  tool: ToolKey;
  kind: string;
  data: RecordData | null;
  base: number;
  editedAt: number;
};
/** A record as the server has it. `data: null` means it was deleted. */
export type RemoteRecord = Omit<ToolChange, "base"> & { rev: number };
export type SyncRequest = { since: number; changes: ToolChange[] };
export type SyncResponse = {
  /** Accepted changes and their new rev. */
  accepted: { id: string; rev: number }[];
  /** Everything newer than `since`, and the server's side of every conflict. */
  records: RemoteRecord[];
  cursor: number;
  more: boolean;
};

export type LocalRecord = {
  id: string;
  tool: ToolKey;
  kind: string;
  data: RecordData | null;
  /** The server's rev this grew from; 0 when the server never saw it. */
  rev: number;
  /** The server's data at `rev`, kept only while there are unsent changes. */
  base: RecordData | null;
  dirty: 0 | 1;
  editedAt: number;
};

/** Equal JSON; the order of keys does not count (Postgres changes it). */
export function sameJson(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

/** A local change on top of what this device already had. */
export function editRecord(
  current: LocalRecord | undefined,
  next: Pick<LocalRecord, "id" | "tool" | "kind" | "data">,
  now: number,
): LocalRecord {
  return {
    ...next,
    rev: current?.rev ?? 0,
    base: current ? (current.dirty ? current.base : current.data) : null,
    dirty: 1,
    // Two edits in one millisecond must still be told apart.
    editedAt: Math.max(now, (current?.editedAt ?? 0) + 1),
  };
}

export const toChange = ({ id, tool, kind, data, rev, editedAt }: LocalRecord): ToolChange => ({
  id, tool, kind, data, base: rev, editedAt,
});

/** The server took `sent`. The record may have been edited again meanwhile. */
export function acceptRecord(current: LocalRecord, sent: ToolChange, rev: number): LocalRecord {
  if (current.editedAt === sent.editedAt) return { ...current, rev, base: null, dirty: 0 };
  return { ...current, rev, base: sent.data };
}

/** The server's version arrives on a device that may have unsent changes. */
export function receiveRecord(current: LocalRecord | undefined, remote: RemoteRecord): LocalRecord {
  const { rev, ...rest } = remote;
  if (current && remote.rev <= current.rev) return current;
  if (!current?.dirty || sameJson(current.data, remote.data)) return { ...rest, rev, base: null, dirty: 0 };
  // Deleting never beats an edit: a record too many is better than lost work.
  if (current.data === null) return { ...rest, rev, base: null, dirty: 0 };
  if (remote.data === null) return { ...current, rev, base: null };
  return {
    ...current,
    data: mergeData(current.base, current.data, remote.data, current.editedAt >= remote.editedAt),
    rev,
    base: remote.data,
    editedAt: Math.max(current.editedAt, remote.editedAt) + 1,
  };
}

/** Joins two edits field by field; only the same field can be in dispute. */
export function mergeData(
  base: RecordData | null,
  local: RecordData,
  remote: RecordData,
  localIsNewer: boolean,
): RecordData {
  const merged: RecordData = {};
  for (const key of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const localChanged = !sameJson(local[key], base?.[key]);
    const remoteChanged = !sameJson(remote[key], base?.[key]);
    const winner = localChanged && (!remoteChanged || localIsNewer) ? local : remote;
    if (Object.hasOwn(winner, key)) merged[key] = winner[key];
  }
  return merged;
}
