/**
 * The same id for the same thing on every device, so adding it twice (on two
 * devices, or by importing a file again) is still one record.
 */
export function stableId(text: string): string {
  let hex = "";
  for (const seed of [0x811c9dc5, 0x1000193, 0x9e3779b9, 0x85ebca6b]) {
    let hash = seed;
    for (let i = 0; i < text.length; i++) {
      hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
      hash ^= hash >>> 13;
    }
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    hex += ((hash ^ (hash >>> 13)) >>> 0).toString(16).padStart(8, "0");
  }
  // A UUID of version 8, the one meant for ids made in an own way.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
export const MAIN_TIMER = stableId("clock/timer/main");
export const MAIN_STOPWATCH = stableId("clock/stopwatch/main");
