"use client";

// Short original tones made with WebAudio (no audio files). Every call is a
// no-op unless the game's sound setting allows it, and browsers only start
// audio after a user gesture, so the first tone may be skipped silently.

type Tone = { freq: number; ms: number; at?: number; type?: OscillatorType; gain?: number };

const CUES = {
  join: [{ freq: 660, ms: 90 }, { freq: 880, ms: 120, at: 90 }],
  start: [{ freq: 523, ms: 120 }, { freq: 659, ms: 120, at: 120 }, { freq: 784, ms: 200, at: 240 }],
  tick: [{ freq: 1200, ms: 40, gain: 0.05, type: "square" }],
  submit: [{ freq: 740, ms: 80 }],
  correct: [{ freq: 659, ms: 110 }, { freq: 988, ms: 220, at: 110 }],
  incorrect: [{ freq: 330, ms: 160, type: "triangle" }, { freq: 262, ms: 220, at: 150, type: "triangle" }],
  reveal: [{ freq: 587, ms: 140 }, { freq: 740, ms: 180, at: 130 }],
  finish: [{ freq: 523, ms: 140 }, { freq: 659, ms: 140, at: 140 }, { freq: 784, ms: 140, at: 280 }, { freq: 1047, ms: 320, at: 420 }],
  move: [{ freq: 392, ms: 70, gain: 0.1, type: "triangle" }],
  capture: [{ freq: 294, ms: 60, type: "triangle" }, { freq: 392, ms: 90, at: 60, type: "triangle" }],
  check: [{ freq: 740, ms: 90 }, { freq: 932, ms: 160, at: 90 }],
} satisfies Record<string, Tone[]>;

export type Cue = keyof typeof CUES;

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  context ??= new Ctor();
  if (context.state === "suspended") void context.resume();
  return context;
}

export function playCue(cue: Cue, enabled: boolean) {
  if (!enabled) return;
  if (document.documentElement.dataset.reducedMotion === "true") return;
  const ctx = audio();
  if (!ctx || ctx.state !== "running") return;
  const start = ctx.currentTime;
  for (const tone of CUES[cue] as Tone[]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = start + (tone.at ?? 0) / 1000;
    const t1 = t0 + tone.ms / 1000;
    osc.type = tone.type ?? "sine";
    osc.frequency.value = tone.freq;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(tone.gain ?? 0.12, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  }
}

/** Call from a click handler so later cues are allowed to play. */
export function unlockAudio() {
  audio();
}
