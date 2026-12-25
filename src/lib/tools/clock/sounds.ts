import type { Sound } from "./alarms";

/** What each sound is made of; ClockSounds.kt on the phone has the same notes. */
export type Note = { freq: number; ms: number; wave: "sine" | "square" };
const notes = (wave: Note["wave"], ...list: [freq: number, ms: number][]): Note[] => list.map(([freq, ms]) => ({ freq, ms, wave }));
export const SOUND_NOTES: Record<Sound, Note[]> = {
  digital: notes("square", [880, 80], [880, 80], [880, 80]),
  classic: notes("sine", [440, 500], [550, 500]),
  gentle: notes("sine", [523, 250], [659, 250], [784, 250]),
  loud: notes("square", [1100, 100], [1100, 100], [880, 100], [1100, 100]),
};
/** Silence after each note, and before the pattern starts again. */
export const NOTE_GAP = 40;
export const LOOP_GAP: Record<Sound, number> = { digital: 600, classic: 400, gentle: 900, loud: 250 };
/** Vibration: wait, buzz, wait, buzz… over and over. */
export const VIBRATION = [0, 500, 300, 500, 900];
