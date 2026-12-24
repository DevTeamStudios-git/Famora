// Chat attachment & voice-message limits (§6, §7, §42.20).
//
// Single source of truth for both client-side UX (fast feedback, cancel
// oversized selections before uploading) and server-side validation (the
// actual security boundary — see src/server/actions/attachments.ts). Never
// duplicate these numbers elsewhere.

import { CHAT_FILE_TYPES, MAX_BYTES, MAX_FILES, chatFileType, type FileKind } from "@/lib/chat/files";

export const CHAT_MAX_ATTACHMENTS_PER_MESSAGE = MAX_FILES;
export const CHAT_IMAGE_MAX_SIZE = MAX_BYTES.IMAGE;
export const CHAT_VIDEO_MAX_SIZE = MAX_BYTES.VIDEO;
export const CHAT_AUDIO_MAX_SIZE = MAX_BYTES.AUDIO;
export const CHAT_DOCUMENT_MAX_SIZE = MAX_BYTES.DOCUMENT;
export const CHAT_VOICE_MESSAGE_MAX_SIZE = 15 * 1024 * 1024; // 15 MB (recorded voice notes)

/** Hard ceiling across every category — used for the first, cheap check. */
export const CHAT_ATTACHMENT_MAX_SIZE = CHAT_VIDEO_MAX_SIZE;

export const VOICE_MESSAGE_MAX_DURATION_SECONDS = 5 * 60; // 5 minutes

export type AttachmentCategory = FileKind;

const typesOf = (kind: FileKind) => [
  ...new Set(Object.values(CHAT_FILE_TYPES).filter((type) => type.kind === kind).map((type) => type.mime)),
];

/**
 * Allowlisted MIME types per category, from the one table in lib/chat/files.
 * The server never trusts a client-declared type: it reads the real bytes
 * (see src/lib/storage/sniff.ts) and checks that result against this table.
 * Archives are deliberately absent, so one can't pass as a "document".
 */
export const ALLOWED_MIME_TYPES: Record<AttachmentCategory, readonly string[]> = {
  IMAGE: typesOf("IMAGE"),
  VIDEO: typesOf("VIDEO"),
  AUDIO: typesOf("AUDIO"),
  DOCUMENT: typesOf("DOCUMENT"),
};

/** Voice *recordings* specifically — a strict subset of AUDIO. */
export const ALLOWED_VOICE_MIME_TYPES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
] as const;

const VOICE_VIDEO_FALLBACK_TYPES = ["video/webm", "video/mp4"] as const;
/**
 * True if a *sniffed* MIME is a valid voice-recording container.
 *
 * file-type reports WebM and MP4 as `video/webm` / `video/mp4` even for an
 * audio-only MediaRecorder clip (a `.webm`/`.mp4` recording is a real audio
 * file multiplexed into an audio/video container): the EBML/ISO-BMFF format
 * headers simply don't carry an audio-vs-video flag, so the sniffer falls
 * back to the video variant. Rejecting those would break voice messages on
 * every browser that records webm (Chrome/Firefox) or mp4 (Safari).
 *
 * Accepting the two container variants is not "any video passes": voice is
 * additionally bound by an ownership-checked path minted as `voice-message.*`
 * and a hard server-side size cap (CHAT_VOICE_MESSAGE_MAX_SIZE), so the
 * gate here stays narrow — not a blanket video allowlist.
 */
export function isVoiceRecordingMimeType(mime: string): boolean {
  const audioTypes = ALLOWED_VOICE_MIME_TYPES as readonly string[];
  return audioTypes.includes(mime) || VOICE_VIDEO_FALLBACK_TYPES.includes(
    mime as (typeof VOICE_VIDEO_FALLBACK_TYPES)[number],
  );
}

/** Picks a reasonable file extension for a recorded voice blob's MIME type. */
export function extensionForVoiceMime(mimeType: string): string {
  const base = mimeType.split(";")[0]?.trim();
  switch (base) {
    case "audio/webm":
      return "webm";
    case "audio/ogg":
      return "ogg";
    case "audio/mp4":
      return "m4a";
    case "audio/wav":
      return "wav";
    case "audio/mpeg":
      return "mp3";
    default:
      return "webm";
  }
}

/**
 * Whether a byte buffer looks like real, plausible plain text — the actual
 * security check behind the ".txt" fallback in sniff.ts. file-type has no
 * magic bytes for text (nothing to sniff), so a genuine .txt upload always
 * needs *some* fallback path — but the fallback must not just trust the
 * uploader's chosen file name, since that's fully client-controlled. This
 * validates the real bytes instead: a NUL byte is treated as a certain
 * binary signal (real text never contains one); otherwise the content must
 * be valid UTF-8 and, outside common whitespace control characters
 * (tab/LF/CR), essentially free of control bytes.
 *
 * The buffer passed in may be a prefix of a larger file (sniff.ts only reads
 * the first SNIFF_BYTES) — the UTF-8 check tolerates a multi-byte character
 * being split across that read boundary by retrying the decode with up to 3
 * trailing bytes trimmed (the longest a single UTF-8 code point can be)
 * before concluding it's genuinely invalid.
 */
export function looksLikePlainText(buffer: Uint8Array): boolean {
  if (buffer.length === 0) return true;
  if (buffer.includes(0)) return false; // NUL byte: essentially never appears in real text

  let controlBytes = 0;
  for (const byte of buffer) {
    if (byte < 0x20 && byte !== 9 && byte !== 10 && byte !== 13) controlBytes++;
  }
  if (controlBytes / buffer.length > 0.01) return false;

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const maxTrim = Math.min(3, buffer.length - 1);
  for (let trim = 0; trim <= maxTrim; trim++) {
    try {
      decoder.decode(buffer.subarray(0, buffer.length - trim));
      return true;
    } catch {
      // Might have cut a multi-byte UTF-8 sequence at the read boundary —
      // trim one more trailing byte and retry before giving up.
    }
  }
  return false;
}

export function categoryForMime(mimeType: string): AttachmentCategory | null {
  for (const [category, types] of Object.entries(ALLOWED_MIME_TYPES) as [
    AttachmentCategory,
    readonly string[],
  ][]) {
    if (types.includes(mimeType)) return category;
  }
  return null;
}

export function maxSizeForCategory(category: AttachmentCategory): number {
  return MAX_BYTES[category];
}

/** Client-side pre-check only — never the security boundary. */
export function quickValidateFile(
  file: {
    name?: string;
    type: string;
    size: number;
  },
  t: (key: string, vars?: Record<string, string | number>) => string,
): { ok: true; category: AttachmentCategory } | { ok: false; error: string } {
  const category = chatFileType(file.name ?? "", file.type)?.kind;
  if (!category) {
    return {
      ok: false,
      error: t('"{type}" isn\'t a supported file type.', {
        type: file.type || "unknown",
      }),
    };
  }
  const max = maxSizeForCategory(category);
  if (file.size > max) {
    return {
      ok: false,
      error: t("That file is too large (max {max} MB for {category}s).", {
        max: Math.round(max / (1024 * 1024)),
        category: category.toLowerCase(),
      }),
    };
  }
  return { ok: true, category };
}
