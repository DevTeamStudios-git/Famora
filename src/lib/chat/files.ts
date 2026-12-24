// What Family chat and direct messages accept, shared by the web, the server
// and the Android app (scripts/shared-mobile.mjs copies this file).
// Quick checks on a device use the file's name; the server then decides from
// the stored bytes (src/lib/storage/sniff.ts).

const MB = 1024 * 1024;

export type FileKind = "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT";

export const MAX_FILES = 10;
export const MAX_BYTES: Record<FileKind, number> = {
  IMAGE: 15 * MB,
  VIDEO: 200 * MB,
  AUDIO: 25 * MB,
  DOCUMENT: 25 * MB,
};
/** Above this, a video on mobile data asks first. */
export const LARGE_ON_MOBILE_DATA = 25 * MB;
/** The preview picture a device makes for a video or a PDF. */
export const POSTER_MAX_BYTES = 1 * MB;
export const POSTER_MAX_SIDE = 640;

const OOXML = "application/vnd.openxmlformats-officedocument.";
/** Extension to the type the file is stored and served as. */
export const CHAT_FILE_TYPES: Record<string, { kind: FileKind; mime: string }> = {
  jpg: { kind: "IMAGE", mime: "image/jpeg" },
  jpeg: { kind: "IMAGE", mime: "image/jpeg" },
  png: { kind: "IMAGE", mime: "image/png" },
  webp: { kind: "IMAGE", mime: "image/webp" },
  gif: { kind: "IMAGE", mime: "image/gif" },
  mp4: { kind: "VIDEO", mime: "video/mp4" },
  m4v: { kind: "VIDEO", mime: "video/mp4" },
  webm: { kind: "VIDEO", mime: "video/webm" },
  mov: { kind: "VIDEO", mime: "video/quicktime" },
  mp3: { kind: "AUDIO", mime: "audio/mpeg" },
  wav: { kind: "AUDIO", mime: "audio/wav" },
  m4a: { kind: "AUDIO", mime: "audio/mp4" },
  aac: { kind: "AUDIO", mime: "audio/aac" },
  ogg: { kind: "AUDIO", mime: "audio/ogg" },
  oga: { kind: "AUDIO", mime: "audio/ogg" },
  opus: { kind: "AUDIO", mime: "audio/ogg" },
  weba: { kind: "AUDIO", mime: "audio/webm" },
  flac: { kind: "AUDIO", mime: "audio/flac" },
  pdf: { kind: "DOCUMENT", mime: "application/pdf" },
  txt: { kind: "DOCUMENT", mime: "text/plain" },
  md: { kind: "DOCUMENT", mime: "text/markdown" },
  doc: { kind: "DOCUMENT", mime: "application/msword" },
  docx: { kind: "DOCUMENT", mime: `${OOXML}wordprocessingml.document` },
  xls: { kind: "DOCUMENT", mime: "application/vnd.ms-excel" },
  xlsx: { kind: "DOCUMENT", mime: `${OOXML}spreadsheetml.sheet` },
  ppt: { kind: "DOCUMENT", mime: "application/vnd.ms-powerpoint" },
  pptx: { kind: "DOCUMENT", mime: `${OOXML}presentationml.presentation` },
};

export const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

const kindOfMime = (mime: string) => Object.values(CHAT_FILE_TYPES).find((type) => type.mime === mime)?.kind ?? null;

/** Names that recorders, browsers and file detectors use for the same formats. */
const ALIASES: Record<string, string> = {
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/x-flac": "audio/flac",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/mp3": "audio/mpeg",
  "audio/x-aac": "audio/aac",
  "audio/aacp": "audio/aac",
  "audio/opus": "audio/ogg",
  "video/x-m4v": "video/mp4",
};

/** One name per format: no parameters, no aliases. */
export function plainMime(mime: string): string {
  const base = mime.split(";")[0].trim().toLowerCase();
  return ALIASES[base] ?? base;
}

/**
 * The type a file seems to be, by name and then by what the device says.
 * Null when chat doesn't take it.
 */
export function chatFileType(name: string, claimed = ""): { kind: FileKind; mime: string } | null {
  const byName = CHAT_FILE_TYPES[extensionOf(name)];
  const mime = plainMime(claimed);
  const kind = kindOfMime(mime);
  // A .webm or .mp4 can hold sound only, which only the device can tell so far.
  if (byName?.kind === "VIDEO" && kind === "AUDIO") return { kind, mime };
  return byName ?? (kind ? { kind, mime } : null);
}

/** What a device or the server knows about a file beyond its bytes. */
export type FileDetails = {
  durationMs?: number;
  width?: number;
  height?: number;
  pages?: number;
  /** The first lines of a text file. */
  excerpt?: string;
};

/** How a message shows a file. */
export type FileView = "image" | "video" | "audio" | "pdf" | "text" | "file";
export function viewOf(mimeType: string): FileView {
  const mime = plainMime(mimeType);
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime === "application/pdf") return "pdf";
  return mime === "text/plain" || mime === "text/markdown" ? "text" : "file";
}

/** "DOCX", for a tile. */
export const typeLabel = (name: string) => extensionOf(name).slice(0, 4).toUpperCase();

/** 75000 as "1:15", an hour as "1:00:00". */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = String(total % 60).padStart(2, "0");
  const minutes = Math.floor(total / 60);
  return minutes < 60
    ? `${minutes}:${seconds}`
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${seconds}`;
}
