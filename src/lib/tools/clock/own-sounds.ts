import { cleanLabel } from "./alarms";
import { stableId } from "./ids";

/**
 * Sounds a member uploaded. A file is never kept: the device that takes it in
 * turns it into plain sound, cuts and levels it, and saves that in our own small
 * format (codec.ts, ClockTones.kt) as records. So it syncs, works offline and
 * plays the same everywhere, and nothing unknown is ever opened again later.
 */
export const OWN_SOUNDS = 10;
export const OWN_MS = 30_000;
export const OWN_RATE = 22_050;
export const OWN_FILE_BYTES = 30 * 1024 * 1024;
/** Bytes in one record: with base64 it stays below the size of a record. A multiple of 3, so parts can be joined. */
export const PART_BYTES = 45_000;
const PARTS = Math.ceil((OWN_MS / 1000) * OWN_RATE / 2 / PART_BYTES);

export type OwnSoundInfo = { name: string; ms: number; parts: string[]; added: number };
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function readOwnSound(data: Record<string, unknown> | null | undefined): OwnSoundInfo | null {
  if (!data || typeof data.ms !== "number" || !(data.ms > 0 && data.ms <= OWN_MS + 1000) || !Array.isArray(data.parts)) return null;
  const parts = data.parts.filter((id): id is string => typeof id === "string" && ID.test(id));
  if (!parts.length || parts.length !== data.parts.length || parts.length > PARTS) return null;
  return { name: cleanLabel(data.name), ms: data.ms, parts, added: typeof data.added === "number" ? data.added : 0 };
}
export const partData = (data: Record<string, unknown> | null | undefined) =>
  typeof data?.data === "string" && data.data.length <= (PART_BYTES / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(data.data) ? data.data : null;

type NewRecord = { id: string; tool: "clock"; kind: string; change: () => { [key: string]: string | number | string[] } | null };
/** Everything to save for a new sound, in one step. `parts` is base64. */
export function ownSoundRecords(id: string, name: string, ms: number, parts: string[], now: number): NewRecord[] {
  const ids = parts.map((_, index) => stableId(`clock/sound/${id}/${index}`));
  return [
    { id, tool: "clock", kind: "sound", change: () => ({ name: cleanLabel(name), ms, parts: ids, added: now }) },
    ...parts.map((data, index): NewRecord => ({ id: ids[index], tool: "clock", kind: "sound-part", change: () => ({ data }) })),
  ];
}
export const dropOwnSound = (id: string, parts: string[]): NewRecord[] => [
  { id, tool: "clock", kind: "sound", change: () => null },
  ...parts.map((part): NewRecord => ({ id: part, tool: "clock", kind: "sound-part", change: () => null })),
];
/** "Morning song.mp3" as "Morning song". */
export const soundName = (file: string) => cleanLabel(file.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/_+/g, " "));
