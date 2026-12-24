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

export const TABLE_CUES = {
  move: [{ freq: 392, ms: 70, gain: 0.1, type: "triangle" }],
  capture: [{ freq: 294, ms: 60, type: "triangle" }, { freq: 392, ms: 90, at: 60, type: "triangle" }],
  check: [{ freq: 740, ms: 90 }, { freq: 932, ms: 160, at: 90 }],
} satisfies Record<string, Tone[]>;
export type TableCue = keyof typeof TABLE_CUES;

/** The sound of a chess move, from its notation. */
export function chessCue(san: string): TableCue {
  return /[+#]$/.test(san) ? "check" : san.includes("x") ? "capture" : "move";
}

/** The sound of what just happened at an UNO table. */
export function unoCue(types: readonly string[]): TableCue {
  return types.includes("UNO") || types.includes("CAUGHT") ? "check" : types.includes("PLAY") ? "capture" : "move";
}
