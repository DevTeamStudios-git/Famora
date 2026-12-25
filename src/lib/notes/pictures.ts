/** Makes pictures small enough to keep with a note. Browser only. */
import { MEDIA_LIMITS, mediaTypeOf, type MediaType } from "@/lib/notes/media-rules";

export type Picture = { mime: MediaType; bytes: Uint8Array<ArrayBuffer> };
export const NOT_A_PICTURE = "This is not a picture Famora can use.";

export function bytesOfData(address: string): Uint8Array<ArrayBuffer> {
  const text = atob(address.slice(address.indexOf(",") + 1).replace(/\s/g, ""));
  const bytes = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at++) bytes[at] = text.charCodeAt(at);
  return bytes;
}
export function dataOfBytes({ mime, bytes }: Picture) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return `data:${mime};base64,${btoa(text)}`;
}

/**
 * Photographs are drawn again, which also leaves out where they were taken.
 * Small GIFs stay as they are, or they would stop moving.
 */
export async function preparePicture(source: Uint8Array<ArrayBuffer>): Promise<Picture> {
  const type = mediaTypeOf(source);
  if (type === "image/gif" && source.length <= MEDIA_LIMITS.bytes) return { mime: type, bytes: source };
  let picture: ImageBitmap;
  try { picture = await createImageBitmap(new Blob([source], type ? { type } : {})); } catch { throw new Error(NOT_A_PICTURE); }
  try {
    for (const [side, quality] of [[MEDIA_LIMITS.side, 0.86], [MEDIA_LIMITS.side, 0.7], [1100, 0.7], [700, 0.6]]) {
      const scale = Math.min(1, side / Math.max(picture.width, picture.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(picture.width * scale));
      canvas.height = Math.max(1, Math.round(picture.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error(NOT_A_PICTURE);
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (!blob) throw new Error(NOT_A_PICTURE);
      // A browser that cannot write WebP gives a PNG.
      if (blob.size > MEDIA_LIMITS.bytes) continue;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const mime = mediaTypeOf(bytes);
      if (mime) return { mime, bytes };
    }
    throw new Error("This picture is too large.");
  } finally { picture.close(); }
}
