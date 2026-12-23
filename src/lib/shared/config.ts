// The Shared section's limits and accepted types. Used by the screens for
// quick feedback and by the server, whose checks are the ones that count.

export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const CODE_MAX_BYTES = 2 * 1024 * 1024;
export const LINK_MAX_LENGTH = 2000;
export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 2000;
export const TAGS_MAX = 5;
export const TAG_MAX_LENGTH = 30;
export const FILES_PER_BATCH = 10;
/** How long deleted posts and replaced files can be recovered. */
export const KEEP_DAYS = 30;

export const SHARED_CATEGORIES = ["DOCUMENTS", "SCHOOL", "HOME", "PROJECTS", "FUN", "OTHER"] as const;
/** Text keys. "Home" alone already means the app's home page. */
export const SHARED_CATEGORY_LABELS: Record<(typeof SHARED_CATEGORIES)[number], string> = {
  DOCUMENTS: "Documents",
  SCHOOL: "School",
  HOME: "Home (category)",
  PROJECTS: "Projects",
  FUN: "Fun",
  OTHER: "Other",
};
export const SHARED_SORTS = ["newest", "oldest", "title"] as const;
export type SharedSort = (typeof SHARED_SORTS)[number];

export type SharedFileType = {
  type: "DOCUMENT" | "CODE";
  mime: string;
  /** Readable as text, so it gets an excerpt and a reading view. */
  text: boolean;
  label: string;
};

export const SHARED_FILE_TYPES: Record<string, SharedFileType> = {
  pdf: { type: "DOCUMENT", mime: "application/pdf", text: false, label: "PDF" },
  doc: { type: "DOCUMENT", mime: "application/msword", text: false, label: "DOC" },
  docx: {
    type: "DOCUMENT",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    text: false,
    label: "DOCX",
  },
  odt: { type: "DOCUMENT", mime: "application/vnd.oasis.opendocument.text", text: false, label: "ODT" },
  rtf: { type: "DOCUMENT", mime: "application/rtf", text: false, label: "RTF" },
  txt: { type: "DOCUMENT", mime: "text/plain", text: true, label: "TXT" },
  md: { type: "DOCUMENT", mime: "text/markdown", text: true, label: "MD" },
  html: { type: "CODE", mime: "text/html", text: true, label: "HTML" },
  css: { type: "CODE", mime: "text/css", text: true, label: "CSS" },
  js: { type: "CODE", mime: "text/javascript", text: true, label: "JS" },
};

/** For file pickers. The server decides what is really accepted. */
export const SHARED_ACCEPT = Object.keys(SHARED_FILE_TYPES)
  .map((ext) => `.${ext}`)
  .join(",");

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}

export function sharedFileType(fileName: string): SharedFileType | null {
  const ext = extensionOf(fileName);
  return Object.hasOwn(SHARED_FILE_TYPES, ext) ? SHARED_FILE_TYPES[ext] : null;
}

export const maxBytes = (type: "DOCUMENT" | "CODE") => (type === "CODE" ? CODE_MAX_BYTES : DOCUMENT_MAX_BYTES);

/**
 * The type a file is stored under. Never its real one, except PDF: that way
 * Storage can't serve an uploaded HTML or JS file as a page or script.
 */
export const storedContentType = (fileName: string) =>
  extensionOf(fileName) === "pdf" ? "application/pdf" : "application/octet-stream";

/** What a card shows. Everything here is plain text or a checked id. */
export type SharedPreview = {
  /** First lines of a text or code file. */
  excerpt?: string;
  encoding?: "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
  /** A YouTube video's id. */
  youtubeId?: string;
};
