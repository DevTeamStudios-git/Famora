/**
 * What a note remembers besides its text: where it is filed, its colour, its
 * reminder and how its pages look. Kept as a flat list of small values that
 * are joined one by one, so a newer version's settings survive an older one.
 */
import { z } from "zod";
import { storableText } from "@/lib/notebook";

export const NOTE_KINDS = ["document", "quick"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export const NOTE_COLORS = [
  ["default", "Default"], ["red", "Red"], ["orange", "Orange"], ["yellow", "Yellow"], ["green", "Green"], ["teal", "Teal"],
  ["blue", "Blue"], ["navy", "Navy"], ["purple", "Purple"], ["pink", "Pink"], ["brown", "Brown"],
] as const;
export type NoteColor = (typeof NOTE_COLORS)[number][0];

const value = z.union([z.string().max(300).transform(storableText), z.number().finite(), z.boolean()]);
export const notePropsSchema = z.record(z.string().regex(/^[a-z][A-Za-z]{0,30}$/), value)
  .refine((props) => Object.keys(props).length <= 40, "Invalid note.");
export type NoteProps = z.infer<typeof notePropsSchema>;

export const MARGINS = [["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]] as const;
export const SPACINGS = [1, 1.15, 1.5, 2] as const;
export type NoteSettings = {
  color: NoteColor;
  folder: string | null;
  /** Milliseconds since 1970. */
  remind: number | null;
  /** The reminder that was already shown and put away. */
  reminded: number | null;
  margins: (typeof MARGINS)[number][0];
  landscape: boolean;
  spacing: (typeof SPACINGS)[number];
  code: boolean;
  track: boolean;
  goal: number;
};
const UUID = /^[0-9a-f-]{36}$/i;
const oneOf = <T>(options: readonly T[], given: unknown, fallback: T) => (options.includes(given as T) ? (given as T) : fallback);

/** The settings this version knows, always valid. */
export function readProps(props: NoteProps): NoteSettings {
  const { remind, reminded, goal, folder } = props;
  return {
    color: oneOf(NOTE_COLORS.map(([color]) => color), props.color, "default"),
    folder: typeof folder === "string" && UUID.test(folder) ? folder : null,
    remind: typeof remind === "number" && Math.abs(remind) < 8.6e15 ? remind : null,
    reminded: typeof reminded === "number" ? reminded : null,
    margins: oneOf(MARGINS.map(([margins]) => margins), props.margins, "normal"),
    landscape: props.landscape === true,
    spacing: oneOf(SPACINGS, props.spacing, 1.5),
    code: props.code === true,
    track: props.track === true,
    goal: typeof goal === "number" && goal > 0 ? Math.min(1_000_000, Math.round(goal)) : 0,
  };
}
/** Changes some settings; the default value of a setting is not stored. */
export function writeProps(props: NoteProps, change: Partial<NoteSettings>): NoteProps {
  const next: NoteProps = { ...props };
  const defaults = readProps({});
  for (const [key, given] of Object.entries(change)) {
    if (given === undefined || given === null || given === defaults[key as keyof NoteSettings]) delete next[key];
    else next[key] = given;
  }
  return next;
}
/** Where a note is kept is its owner's business, also when it is shared. */
export const ORGANIZING: readonly string[] = ["color", "folder", "remind", "reminded"];
