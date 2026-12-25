/** When notes have to be brought up again. */
import type { LocalNote } from "@/lib/notes/records";
import { readProps } from "@/lib/notes/props";
import { shownOf } from "@/lib/notes/listing";

export type Reminder = { note: LocalNote; at: number };
/** Those put away on this device: the note's id and the time that was shown. */
export type PutAway = Record<string, number>;

export function reminders(notes: LocalNote[], away: PutAway, now: number): { due: Reminder[]; next: number | null } {
  const due: Reminder[] = [];
  let next: number | null = null;
  for (const note of notes) {
    const fields = shownOf(note);
    const { remind, reminded } = readProps(fields.props);
    if (remind === null || fields.status === "TRASHED" || reminded === remind || away[note.id] === remind) continue;
    if (remind <= now) due.push({ note, at: remind });
    else if (next === null || remind < next) next = remind;
  }
  return { due: due.sort((a, b) => a.at - b.at), next };
}
/** Browsers fire a timer at once when it is set further ahead than 24.8 days. */
export const waitFor = (next: number | null, now: number) => (next === null ? null : Math.max(0, Math.min(next - now, 12 * 3_600_000)));

export const isPast = (time: number) => time < Date.now();

const two = (value: number) => String(value).padStart(2, "0");
/** For a date and time field, in the member's own time zone. */
export function toLocalInput(time: number) {
  const date = new Date(time);
  return `${String(date.getFullYear()).padStart(4, "0")}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}
export function fromLocalInput(value: string): number | null {
  // Without a zone this is read as local time.
  const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? time : null;
}
