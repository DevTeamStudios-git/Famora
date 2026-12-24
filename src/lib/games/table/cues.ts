// Short original tones for the game tables, as numbers: the browser plays them
// with WebAudio, the Android app with its own small synthesizer.
export type Tone = {
  freq: number;
  ms: number;
  /** Start, in milliseconds after the cue. */
  at?: number;
  type?: "sine" | "triangle" | "square";
  gain?: number;
};

/** A chess piece knocked off the board: a crack, then a thud. */
const TAKE: Tone[] = [
  { freq: 1240, ms: 35, type: "square", gain: 0.05 },
  { freq: 330, ms: 70, at: 15, type: "triangle", gain: 0.2 },
  { freq: 165, ms: 130, at: 60, type: "triangle", gain: 0.22 },
];

export const TABLE_CUES = {
  move: [{ freq: 392, ms: 70, gain: 0.1, type: "triangle" }],
  capture: [{ freq: 294, ms: 60, type: "triangle" }, { freq: 392, ms: 90, at: 60, type: "triangle" }],
  check: [{ freq: 740, ms: 90 }, { freq: 932, ms: 160, at: 90 }],
  take: TAKE,
  takeCheck: [...TAKE, { freq: 740, ms: 90, at: 170 }, { freq: 932, ms: 160, at: 260 }],
  strike: [
    ...TAKE,
    { freq: 1800, ms: 50, at: 60, type: "square", gain: 0.05 },
    { freq: 1100, ms: 60, at: 95, type: "square", gain: 0.06 },
    { freq: 620, ms: 90, at: 140, type: "square", gain: 0.06 },
    { freq: 110, ms: 520, at: 170, type: "triangle", gain: 0.22 },
    { freq: 73, ms: 700, at: 230, type: "triangle", gain: 0.22 },
  ],
} satisfies Record<string, Tone[]>;
export type TableCue = keyof typeof TABLE_CUES;

/** The sound of a chess move, from its notation. Taking the queen thunders for whoever took her. */
export function chessCue(san: string, tookQueen = false): TableCue {
  if (tookQueen) return "strike";
  const check = /[+#]$/.test(san);
  if (san.includes("x")) return check ? "takeCheck" : "take";
  return check ? "check" : "move";
}

/** The sound of what just happened at an UNO table. */
export function unoCue(types: readonly string[]): TableCue {
  return types.includes("UNO") || types.includes("CAUGHT") ? "check" : types.includes("PLAY") ? "capture" : "move";
}
