import type { SuiteSettings } from "@/lib/tools/settings";

/** Short sounds, made here instead of loaded, so they also work offline. */
type Pack = SuiteSettings["soundPack"];
const PACKS: Record<Pack, { type: OscillatorType; from: number; to: number; seconds: number }> = {
  soft: { type: "sine", from: 520, to: 380, seconds: 0.07 },
  click: { type: "triangle", from: 1900, to: 900, seconds: 0.025 },
  wood: { type: "sine", from: 260, to: 120, seconds: 0.05 },
  retro: { type: "square", from: 660, to: 880, seconds: 0.05 },
};
let context: AudioContext | null = null;

export function tapFeedback({ sound, soundPack, volume, haptics }: SuiteSettings, strength: "light" | "strong" = "light") {
  if (haptics) navigator.vibrate?.(strength === "strong" ? 24 : 8);
  if (!sound || volume === 0) return;
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
    const { type, from, to, seconds } = PACKS[soundPack];
    const start = context.currentTime;
    const tone = context.createOscillator();
    const level = context.createGain();
    tone.type = type;
    tone.frequency.setValueAtTime(from * (strength === "strong" ? 0.75 : 1), start);
    tone.frequency.exponentialRampToValueAtTime(to, start + seconds);
    level.gain.setValueAtTime((volume / 100) * (type === "square" ? 0.08 : 0.25), start);
    level.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    tone.connect(level).connect(context.destination);
    tone.start(start);
    tone.stop(start + seconds);
  } catch {
    // No sound output: the tool works the same without it.
  }
}
