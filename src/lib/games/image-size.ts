// Reads an image's real size from its header (PNG, JPEG, GIF, WebP), without
// decoding it. Used to refuse files that would be unusable or too heavy.

export const MAX_IMAGE_SIDE = 8000;
export const MIN_IMAGE_SIDE = 16;

export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const le24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const ascii = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length < 30) return null;
  if (b[0] === 0x89 && ascii(1, 3) === "PNG") return { width: u16(16) * 65536 + u16(18), height: u16(20) * 65536 + u16(22) };
  if (ascii(0, 4) === "GIF8") return { width: le16(6), height: le16(8) };
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    if (kind === "VP8X") return { width: le24(24) + 1, height: le24(27) + 1 };
    if (kind === "VP8 ") return { width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (kind === "VP8L") {
      const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      // Start-of-frame markers carry the size; C4, C8 and CC are other tables.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: u16(i + 7), height: u16(i + 5) };
      if (marker === 0xff) i += 1;
      else i += 2 + u16(i + 2);
    }
  }
  return null;
}
