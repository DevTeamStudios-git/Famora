/**
 * The sound of an uploaded file, for the web. ClockTones.kt has the same steps
 * for the phone; tests compare the two with sound-cases.json.
 */
const STEPS = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230,
  253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327,
  3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];
const MOVES = [-1, -1, -1, -1, 2, 4, 6, 8];
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** What both directions share: where the wave is after a code of 4 bits (IMA ADPCM). */
function follower() {
  let value = 0;
  let index = 0;
  return {
    get value() { return value; },
    get step() { return STEPS[index]; },
    take(code: number) {
      const step = STEPS[index];
      let change = step >> 3;
      if (code & 4) change += step;
      if (code & 2) change += step >> 1;
      if (code & 1) change += step >> 2;
      value = clamp(code & 8 ? value - change : value + change, -32768, 32767);
      index = clamp(index + MOVES[code & 7], 0, STEPS.length - 1);
      return value;
    },
  };
}
/** Two samples in each byte, the first in the low half. */
export function encodeSound(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length >> 1);
  const wave = follower();
  for (let i = 0; i < bytes.length * 2; i++) {
    let gap = Math.round(clamp(samples[i], -1, 1) * 32767) - wave.value;
    let { step } = wave;
    let code = 0;
    if (gap < 0) { code = 8; gap = -gap; }
    for (const bit of [4, 2, 1]) {
      if (gap >= step) { code |= bit; gap -= step; }
      step >>= 1;
    }
    wave.take(code);
    bytes[i >> 1] |= i & 1 ? code << 4 : code;
  }
  return bytes;
}
export function decodeSound(bytes: Uint8Array): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(bytes.length * 2);
  const wave = follower();
  bytes.forEach((byte, i) => {
    samples[i * 2] = wave.take(byte & 15) / 32768;
    samples[i * 2 + 1] = wave.take(byte >> 4) / 32768;
  });
  return samples;
}

/** Makes a quiet recording as loud as an alarm has to be, without breaking up; and starts and ends softly. False for silence. */
export function levelSound(samples: Float32Array, rate: number): boolean {
  let peak = 0;
  let loudest = 0;
  for (let start = 0; start < samples.length; start += rate) {
    const end = Math.min(samples.length, start + rate);
    let power = 0;
    for (let i = start; i < end; i++) { peak = Math.max(peak, Math.abs(samples[i])); power += samples[i] ** 2; }
    loudest = Math.max(loudest, Math.sqrt(power / (end - start)));
  }
  if (peak < 0.002) return false;
  const gain = Math.min(20, Math.max(0.95 / peak, 0.35 / loudest));
  const edge = Math.min(rate * 0.02, samples.length / 2);
  for (let i = 0; i < samples.length; i++) {
    const wave = samples[i] * gain;
    const over = Math.abs(wave) - 0.7;
    samples[i] = (over > 0 ? Math.sign(wave) * (0.7 + 0.25 * Math.tanh(over / 0.25)) : wave) * Math.min(1, i / edge, (samples.length - i) / edge);
  }
  return true;
}

export function toParts(bytes: Uint8Array, size: number): string[] {
  const parts: string[] = [];
  for (let start = 0; start < bytes.length; start += size) {
    let text = "";
    for (const byte of bytes.subarray(start, start + size)) text += String.fromCharCode(byte);
    parts.push(btoa(text));
  }
  return parts;
}
export const fromParts = (parts: string[]) => Uint8Array.from(atob(parts.join("")), (char) => char.charCodeAt(0));
