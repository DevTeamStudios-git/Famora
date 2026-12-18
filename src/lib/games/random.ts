// Randomness helpers. `secureRandomInt` uses the Web Crypto API (available in
// Node 20+, browsers and Hermes with a polyfill) with rejection sampling so
// results are unbiased. `createSeededRandom` is a deterministic PRNG for
// reproducible shuffles in tests; production shuffles seed it securely.

export type RandomSource = () => number; // uniform in [0, 1)

export function secureRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > 2 ** 32)
    throw new RangeError("maxExclusive must be an integer in (0, 2^32].");
  const limit = Math.floor(2 ** 32 / maxExclusive) * maxExclusive;
  const buffer = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buffer);
    if (buffer[0] < limit) return buffer[0] % maxExclusive;
  }
}

export function secureSeed(): number {
  return secureRandomInt(2 ** 32);
}

/** mulberry32 — small, fast, good enough for shuffling a quiz. */
export function createSeededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function secureRandomSource(): RandomSource {
  return createSeededRandom(secureSeed());
}

export function randomIndex(length: number, random: RandomSource): number {
  return Math.min(length - 1, Math.floor(random() * length));
}

/** Fisher–Yates; returns a new array and never mutates the input. */
export function shuffle<T>(items: readonly T[], random: RandomSource): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
