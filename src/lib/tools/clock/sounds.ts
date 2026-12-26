/** The built-in sounds. ClockTones.kt on the phone makes the same ones; tests compare both with sound-cases.json. */
export const SOUND_NAMES = [
  ["digital", "Digital"], ["classic", "Classic"], ["gentle", "Gentle"], ["loud", "Loud"], ["siren", "Siren"], ["bell", "Bell"],
  ["chime", "Chime"], ["marimba", "Marimba"], ["birds", "Birds"], ["pulse", "Pulse"], ["sunrise", "Sunrise"], ["telephone", "Telephone"],
] as const;
export type BuiltInSound = (typeof SOUND_NAMES)[number][0];
/** One a member uploaded: "own:" and the id of its record. */
export type OwnSound = `own:${string}`;
export type Sound = BuiltInSound | OwnSound;
export const SOUNDS: readonly BuiltInSound[] = SOUND_NAMES.map(([sound]) => sound);
const OWN = /^own:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isOwnSound = (value: unknown): value is OwnSound => typeof value === "string" && OWN.test(value);
export const readSound = (value: unknown): Sound =>
  isOwnSound(value) || (SOUNDS as readonly unknown[]).includes(value) ? (value as Sound) : "digital";

/** How much of each multiple of the note is in it. A phone's speaker hardly plays low notes, so few are pure. */
const VOICES = {
  sine: [[1, 1]],
  warm: [[1, 0.6], [2, 0.25], [3, 0.15]],
  bell: [[1, 0.5], [2, 0.2], [2.76, 0.2], [5.4, 0.1]],
  wood: [[1, 0.75], [4, 0.25]],
  /** Full strength all the time: the loudest there is. */
  square: [],
} as const satisfies Record<string, readonly (readonly [multiple: number, share: number])[]>;
export type Pattern = {
  voice: keyof typeof VOICES;
  /** How strong a note still is at its end. Little means soft, and quiet. */
  fade: number;
  /** Silence in ms after each note, and after the last one. */
  rest: number;
  pause: number;
  /** Hertz (0 is silence), ms, and the hertz it slides to. */
  notes: readonly (readonly [freq: number, ms: number, to?: number])[];
};
const trill = Array.from({ length: 20 }, (_, i) => [i % 2 ? 1250 : 1000, 40] as const);
export const PATTERNS: Record<BuiltInSound, Pattern> = {
  digital: { voice: "square", fade: 0.8, rest: 50, pause: 450, notes: [[880, 110], [880, 110], [880, 110]] },
  classic: { voice: "warm", fade: 0.6, rest: 40, pause: 300, notes: [[880, 450], [1100, 450]] },
  gentle: { voice: "warm", fade: 0.12, rest: 40, pause: 800, notes: [[523, 350], [659, 350], [784, 500]] },
  loud: { voice: "square", fade: 1, rest: 30, pause: 120, notes: [[1100, 120], [1100, 120], [880, 120], [1100, 120]] },
  siren: { voice: "warm", fade: 1, rest: 0, pause: 0, notes: [[700, 600, 1500], [1500, 600, 700]] },
  bell: { voice: "bell", fade: 0.03, rest: 0, pause: 200, notes: [[660, 1500], [660, 1500]] },
  chime: { voice: "bell", fade: 0.08, rest: 20, pause: 700, notes: [[1319, 350], [1047, 350], [1175, 350], [784, 900]] },
  marimba: { voice: "wood", fade: 0.05, rest: 10, pause: 500, notes: [[523, 180], [659, 180], [784, 180], [1047, 280], [784, 180], [1047, 400]] },
  birds: { voice: "sine", fade: 0.5, rest: 15, pause: 700, notes: [[2600, 90, 3400], [3400, 70, 2800], [0, 90], [2900, 60, 3600], [2900, 60, 3600], [2900, 60, 3600]] },
  pulse: { voice: "warm", fade: 1, rest: 90, pause: 500, notes: [[740, 180], [740, 180]] },
  sunrise: { voice: "warm", fade: 0.2, rest: 20, pause: 700, notes: [[392, 300], [494, 300], [587, 300], [784, 800]] },
  telephone: { voice: "warm", fade: 1, rest: 0, pause: 1200, notes: [...trill, [0, 200], ...trill] },
};
const STRENGTH = 0.95;

/** One round of a sound with the silence after it, played as a loop: no timer has to be on time. */
export function renderPattern({ voice, fade, rest, pause, notes }: Pattern, rate: number): Float32Array<ArrayBuffer> {
  const frames = (ms: number) => Math.floor((ms * rate) / 1000);
  const samples = new Float32Array(notes.reduce((sum, [, ms]) => sum + frames(ms) + frames(rest), frames(pause)));
  const edge = rate * 0.004;
  let start = 0;
  for (const [freq, ms, to = freq] of notes) {
    const length = frames(ms);
    for (let i = 0; freq && i < length; i++) {
      const turns = (i / rate) * (freq + ((to - freq) * i) / (2 * length));
      let wave = 0;
      if (voice === "square") wave = turns % 1 < 0.5 ? 1 : -1;
      else for (const [multiple, share] of VOICES[voice]) wave += share * Math.sin(2 * Math.PI * multiple * turns);
      // Soft edges, or it clicks.
      samples[start + i] = STRENGTH * wave * Math.min(1, i / edge, (length - i) / edge) * fade ** (i / length);
    }
    start += length + frames(rest);
  }
  return samples;
}
/** Vibration: wait, buzz, wait, buzz… over and over. */
export const VIBRATION = [0, 500, 300, 500, 900];
