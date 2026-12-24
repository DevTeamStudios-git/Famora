import "server-only";

// Decides whether an uploaded file really is what its name says. It reads the
// whole file, never the type the uploader's device claimed.

import { fileTypeFromBuffer } from "file-type";
import { maxBytes, sharedFileType, type SharedPreview } from "@/lib/shared/config";
import { looksLikePlainText } from "@/lib/validation/attachments";

export type FileCheck =
  | { ok: true; type: "DOCUMENT" | "CODE"; mime: string; preview: SharedPreview }
  | { ok: false; error: string };

export const UNSUPPORTED_FILE = "Use a PDF, Word, ODT, RTF, TXT, MD, HTML, CSS or JS file.";
export const WRONG_CONTENT = "This file's content doesn't match its name.";
export const TOO_LARGE = { DOCUMENT: "Documents must be 10 MB or smaller.", CODE: "Code files must be 2 MB or smaller." };
export const EMPTY_FILE = "This file is empty.";

const EXCERPT_LINES = 8;
const EXCERPT_LINE_LENGTH = 160;

const SNIFFED: Record<string, string[]> = {
  pdf: ["application/pdf"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  odt: ["application/vnd.oasis.opendocument.text"],
  rtf: ["application/rtf", "text/rtf"],
};

export async function checkSharedFile(fileName: string, bytes: Uint8Array): Promise<FileCheck> {
  const file = sharedFileType(fileName);
  if (!file) return { ok: false, error: UNSUPPORTED_FILE };
  if (!bytes.length) return { ok: false, error: EMPTY_FILE };
  if (bytes.length > maxBytes(file.type)) return { ok: false, error: TOO_LARGE[file.type] };

  if (file.text) {
    // Old Windows notes are often not UTF-8; code always has to be.
    const read = readText(bytes, file.type === "DOCUMENT");
    if (!read) return { ok: false, error: WRONG_CONTENT };
    return {
      ok: true,
      type: file.type,
      mime: file.mime,
      preview: { excerpt: excerptOf(read.text), encoding: read.encoding },
    };
  }

  const ext = file.label.toLowerCase();
  const real =
    ext === "doc"
      ? isWordBinary(bytes)
      : SNIFFED[ext].includes((await fileTypeFromBuffer(bytes).catch(() => undefined))?.mime ?? "");
  return real ? { ok: true, type: file.type, mime: file.mime, preview: {} } : { ok: false, error: WRONG_CONTENT };
}

function excerptOf(text: string): string {
  return text
    .slice(0, 20_000)
    .split(/\r\n|\r|\n/)
    .slice(0, EXCERPT_LINES)
    .map((line) => line.slice(0, EXCERPT_LINE_LENGTH))
    .join("\n")
    .trimEnd();
}

/** The file's text, or null when any part of it isn't text. */
export function readText(
  bytes: Uint8Array,
  allowLegacy: boolean,
): { text: string; encoding: NonNullable<SharedPreview["encoding"]> } | null {
  if (allowLegacy && bytes.length % 2 === 0) {
    const encoding =
      bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null;
    if (encoding) {
      const text = decode(bytes, encoding);
      return text !== null && !hasControls(text) ? { text, encoding } : null;
    }
  }
  const text = decode(bytes, "utf-8");
  if (text !== null) return looksLikePlainText(bytes) ? { text, encoding: "utf-8" } : null;
  if (!allowLegacy) return null;
  // Bytes Windows-1252 leaves undefined mean this isn't really that encoding.
  if (bytes.some((b) => b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d)) return null;
  const legacy = decode(bytes, "windows-1252");
  return legacy !== null && !hasControls(legacy) ? { text: legacy, encoding: "windows-1252" } : null;
}

function decode(bytes: Uint8Array, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

const hasControls = (text: string) => /[\u0000-\u0008\u000b\u000e-\u001f]/.test(text);

const STREAMS: Record<string, "doc" | "xls" | "ppt"> = {
  WordDocument: "doc",
  Workbook: "xls",
  Book: "xls",
  "PowerPoint Document": "ppt",
};

export const isWordBinary = (bytes: Uint8Array) => officeBinary(bytes) === "doc";

/**
 * Old Office files share their container with each other and with Windows
 * installers. The stream at the top level tells them apart ("WordDocument" is
 * Word), so this walks the container's root folder.
 * Format: [MS-CFB], Compound File Binary File Format.
 */
export function officeBinary(bytes: Uint8Array): "doc" | "xls" | "ppt" | null {
  const MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (bytes.length < 1536 || MAGIC.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const shift = view.getUint16(30, true);
  if (shift !== 9 && shift !== 12) return null;
  const size = 1 << shift;
  const offset = (sector: number) => (sector + 1) * size;
  const u32 = (at: number) => (at >= 0 && at + 4 <= bytes.length ? view.getUint32(at, true) : 0xffffffff);
  const next = (sector: number) => {
    const index = Math.floor(sector / (size / 4));
    if (index >= 109) return 0xffffffff; // beyond what the header maps
    return u32(offset(u32(76 + index * 4)) + (sector % (size / 4)) * 4);
  };

  const folder: number[] = [];
  const seen = new Set<number>();
  for (let sector = u32(48); sector < 0xfffffffa && !seen.has(sector) && seen.size < 2048; sector = next(sector)) {
    if (offset(sector) + size > bytes.length) break;
    seen.add(sector);
    for (let at = 0; at < size; at += 128) folder.push(offset(sector) + at);
  }
  if (!folder.length) return null;

  const nameAt = (at: number) => {
    const length = Math.min(view.getUint16(at + 64, true), 64);
    let name = "";
    for (let i = 0; i + 2 < length; i += 2) name += String.fromCharCode(view.getUint16(at + i, true));
    return name;
  };
  const queue = [u32(folder[0] + 76)];
  const visited = new Set<number>();
  while (queue.length) {
    const id = queue.pop()!;
    if (id >= folder.length || visited.has(id)) continue;
    visited.add(id);
    const at = folder[id];
    const kind = bytes[at + 66] === 2 ? STREAMS[nameAt(at)] : undefined;
    if (kind) return kind;
    queue.push(u32(at + 68), u32(at + 72));
  }
  return null;
}
