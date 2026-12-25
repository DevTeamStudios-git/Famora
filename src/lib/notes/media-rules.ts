/** Pictures of notes: what both the browser and the server go by. */
export const MEDIA_LIMITS = { bytes: 2_000_000, perNotebook: 300_000_000, side: 1600 } as const;
export const MEDIA_TYPES = ["image/webp", "image/jpeg", "image/png", "image/gif"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];
/** Who sends the lock of an encrypted picture along with it. */
export const LOCK_HEADER = "x-famora-lock";

/** What the bytes really are, whatever they are said to be. */
export function mediaTypeOf(bytes: Uint8Array): MediaType | null {
  const at = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}
