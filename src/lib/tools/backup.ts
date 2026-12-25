/** Everything a member keeps in their tools as one JSON file, and back. */
import { RECORD_LIMITS, TOOLS, type LocalRecord, type RecordData, type ToolKey } from "@/lib/tools/records";

export const BACKUP_FORMAT = "famora-tools";
export const BACKUP_VERSION = 1;
export const BACKUP_BYTES = 50 * 1024 * 1024;
type Item = { id: string; tool: ToolKey; kind: string; data: RecordData };
export type Backup = { format: typeof BACKUP_FORMAT; version: number; exportedAt: string; records: Item[] };

export function makeBackup(records: LocalRecord[], now: Date): Backup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    records: records.flatMap(({ id, tool, kind, data }) => (data ? [{ id, tool, kind, data }] : [])),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export class BackupError extends Error {}
/** Reads a file someone chose. Bad entries are counted and left out. */
export function readBackup(text: string): { items: Item[]; skipped: number } {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackupError("This file is not a Famora tools backup.");
  }
  const backup = file as Partial<Backup> | null;
  if (!backup || typeof backup !== "object" || backup.format !== BACKUP_FORMAT || !Array.isArray(backup.records))
    throw new BackupError("This file is not a Famora tools backup.");
  if (typeof backup.version !== "number" || backup.version > BACKUP_VERSION)
    throw new BackupError("This backup was made by a newer version of Famora.");
  const items = new Map<string, Item>();
  for (const entry of backup.records as unknown[]) {
    const item = entry as Partial<Item> | null;
    if (
      item && typeof item === "object" && typeof item.id === "string" && UUID.test(item.id) &&
      TOOLS.includes(item.tool as ToolKey) && typeof item.kind === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(item.kind) &&
      item.data && typeof item.data === "object" && !Array.isArray(item.data) &&
      new TextEncoder().encode(JSON.stringify(item.data)).length <= RECORD_LIMITS.dataBytes &&
      !JSON.stringify(item.data).includes("\\u0000")
    )
      items.set(item.id.toLowerCase(), { id: item.id.toLowerCase(), tool: item.tool as ToolKey, kind: item.kind, data: item.data });
  }
  return { items: [...items.values()], skipped: backup.records.length - items.size };
}
