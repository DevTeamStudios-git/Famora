/**
 * Turns a NotePad Pro export into notes. Nothing in the file is trusted: every
 * part may be missing, damaged or hostile, and one bad part never stops the
 * others. What could not be taken over is always reported.
 *
 * Every old document and note gets the same id each time it is imported, so
 * importing twice does nothing twice.
 */
import { noteTitleSchema, noteTagsSchema, normalizeNoteContent, storableText, type NoteNode, type NotebookScope } from "@/lib/notebook";
import { htmlToNote, type FoundPicture } from "@/lib/notes/html";
import { EXPORT_FORMAT, NOTEPAD_KEYS, type NotepadKey } from "@/lib/notes/notepad-pro-export";
import { GROUP_COLORS, type NoteGroup } from "@/lib/notes/organise";
import { NOTE_COLORS, writeProps, type NoteKind, type NoteProps } from "@/lib/notes/props";
import type { NoteFields } from "@/lib/notes/records";
import { plainText } from "@/lib/notes/text";

export type ImportNote = {
  id: string;
  /** Where it goes when this device already has a changed `id`. */
  otherId: string;
  /** Says which old text this is; "locked" when that must not be told. */
  source: string;
  kind: NoteKind;
  title: string;
  tags: string[];
  content: NoteNode;
  props: NoteProps;
  status: NoteFields["status"];
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  /** Had a PIN in the old app. Its text was readable there all the same. */
  locked: boolean;
  pictures: FoundPicture[];
  comments: { quote: string; body: string }[];
  /** An earlier version from the old app's history. */
  version: boolean;
};
export type ImportPlan = {
  notes: ImportNote[];
  groups: NoteGroup[];
  settings: { theme?: "light" | "dark"; autosave?: boolean; spellcheck?: boolean; pages?: boolean; template?: { text: string; extension: string } };
  problems: ImportProblem[];
  /** Shared with people by e-mail in the old app; they have to be invited again. */
  shared: number;
  /** The first document is empty, which the old app does by itself when reopened. */
  firstBlank: boolean;
};
export type ImportProblem = { what: "unreadable" | "damaged" | "too-long"; name: string };

const encoder = new TextEncoder();
async function digest(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
/** A UUID made from a text, the same every time. */
async function idOf(text: string) {
  const hex = await digest(text);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
const CLOCK = 8.64e15;
const timeOf = (value: unknown, fallback: number) => (typeof value === "number" && value > 0 && value < CLOCK ? Math.min(value, Date.now()) : fallback);
const titleOf = (value: string, fallback: string) => noteTitleSchema.safeParse(value.slice(0, 1000).trim().slice(0, 200)).data ?? fallback;

/** The export file, or null when it is something else. */
export function readExport(file: string): Partial<Record<NotepadKey, string>> | null {
  let parsed: unknown;
  try { parsed = JSON.parse(file); } catch { return null; }
  if (!isRow(parsed) || parsed.format !== EXPORT_FORMAT || !isRow(parsed.data)) return null;
  const data = parsed.data;
  // Only the known keys, also when someone added others to the file.
  return Object.fromEntries(NOTEPAD_KEYS.flatMap((key) => (typeof data[key] === "string" ? [[key, data[key]]] : [])));
}

const hidden = (value: string | null) => (value ?? "").trim();
/** The old app marked everything with styles and its own classes; this says it in plain HTML. */
function plainHtml(html: string, wiki: (id: string) => string | undefined, comments: { quote: string; body: string }[]): string {
  const page = new DOMParser().parseFromString(html, "text/html");
  for (const element of page.querySelectorAll(".image-toolbar, .resize-handle, .code-lang")) element.remove();
  const swap = (element: Element, name: string, attributes: Record<string, string>, text?: string) => {
    const next = page.createElement(name);
    for (const [key, value] of Object.entries(attributes)) next.setAttribute(key, value);
    if (text === undefined) next.append(...element.childNodes); else next.textContent = text;
    element.replaceWith(next);
    return next;
  };
  for (const wrapper of page.querySelectorAll(".image-wrapper")) {
    const image = wrapper.querySelector("img");
    if (!image) { wrapper.replaceWith(...wrapper.childNodes); continue; }
    const turn = image.style.transform;
    const width = parseInt(image.style.width, 10);
    if (width >= 40) image.setAttribute("data-width", String(Math.min(2000, width)));
    const degrees = Number(/rotate\((-?\d+)deg\)/.exec(turn)?.[1] ?? 0);
    if (degrees) image.setAttribute("data-rotate", String((((Math.round(degrees / 90) * 90) % 360) + 360) % 360));
    if (/scaleX\(-1\)/.test(turn)) image.setAttribute("data-flip-x", "true");
    if (/scaleY\(-1\)/.test(turn)) image.setAttribute("data-flip-y", "true");
    wrapper.replaceWith(image);
  }
  for (const block of page.querySelectorAll(".code-block")) {
    for (const br of block.querySelectorAll("br")) br.replaceWith("\n");
    for (const line of block.querySelectorAll("div, p")) line.append("\n");
    const code = page.createElement("code");
    const language = block.getAttribute("data-lang") ?? "plain";
    if (/^[\w+#-]{1,30}$/.test(language)) code.className = `language-${language}`;
    code.textContent = block.textContent;
    const pre = page.createElement("pre");
    pre.append(code);
    block.replaceWith(pre);
  }
  for (const quote of page.querySelectorAll(".block-quote")) swap(quote, "blockquote", {});
  for (const link of page.querySelectorAll(".wiki-link, .wiki-link-broken"))
    swap(link, "span", { "data-wiki": wiki(link.getAttribute("data-target-id") ?? "") ?? "" }, (link.textContent ?? "").replace(/^\[\[|\]\]$/g, ""));
  for (const note of page.querySelectorAll("sup[title]")) if (hidden(note.textContent) === "[*]") swap(note, "sup", { "data-footnote": note.getAttribute("title")!.slice(0, 2000) }, "");
  for (const span of page.querySelectorAll<HTMLElement>("span[title^='Comment: ']")) {
    comments.push({ quote: hidden(span.textContent).slice(0, 500), body: span.title.slice(9) });
    span.replaceWith(...span.childNodes);
  }
  for (const box of page.querySelectorAll<HTMLElement>("div[style*='border']")) if (box.style.padding === "15px") swap(box, "div", { "data-box": "true" });
  return page.body.innerHTML;
}

const paragraph = (text: string): NoteNode => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
/** "[ ] milk" lines become a checklist. */
export function quickBody(body: string): NoteNode {
  const content: NoteNode[] = [];
  for (const row of storableText(body).split(/\r\n?|\n/)) {
    const box = /^\s*\[([ xX]?)\]\s?(.*)$/.exec(row);
    if (!box) { content.push(paragraph(row)); continue; }
    const item: NoteNode = { type: "taskItem", attrs: { checked: box[1].toLowerCase() === "x" }, content: [paragraph(box[2])] };
    const last = content.at(-1);
    if (last?.type === "taskList") last.content!.push(item);
    else content.push({ type: "taskList", content: [item] });
  }
  return { type: "doc", content };
}

/** Longer than one note may be: in as many notes as it takes. */
function inParts(content: NoteNode): NoteNode[] {
  try { return [normalizeNoteContent(content)]; } catch {
    const blocks = content.content ?? [];
    if (blocks.length < 2) {
      const words = plainText(content);
      if (words.length <= 100_000) return [normalizeNoteContent({ type: "doc", content: words.split("\n").map(paragraph) })];
      return words.match(/[^]{1,100000}/g)!.map((part) => normalizeNoteContent({ type: "doc", content: part.split("\n").slice(0, 5000).map(paragraph) }));
    }
    const half = Math.ceil(blocks.length / 2);
    return [...inParts({ type: "doc", content: blocks.slice(0, half) }), ...inParts({ type: "doc", content: blocks.slice(half) })];
  }
}

export type ImportWords = { untitled: string; locked: string; versions: string; version: (title: string, date: Date) => string; part: (title: string, number: number) => string };

export async function planImport(data: Partial<Record<NotepadKey, string>>, userId: string, words: ImportWords, now = Date.now()): Promise<ImportPlan> {
  const scope: NotebookScope = "personal";
  const plan: ImportPlan = { notes: [], groups: [], settings: {}, problems: [], shared: 0, firstBlank: false };
  const own = (key: string) => idOf(`${userId}:notepad-pro:${key}`);
  function list(key: NotepadKey): Row[] {
    const raw = data[key];
    if (raw === undefined) return [];
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { plan.problems.push({ what: "unreadable", name: key }); return []; }
    // A cloud copy could turn a list into an object with numbers as names.
    const rows = Array.isArray(parsed) ? parsed : isRow(parsed) ? Object.values(parsed) : null;
    if (!rows) { plan.problems.push({ what: "unreadable", name: key }); return []; }
    const bad = rows.filter((row) => !isRow(row)).length;
    if (bad) plan.problems.push({ what: "damaged", name: `${key} (${bad})` });
    return rows.filter(isRow);
  }
  async function add(key: string, raw: unknown, note: Omit<ImportNote, "id" | "otherId" | "source">) {
    const hash = (await digest(JSON.stringify(raw) ?? "")).slice(0, 16);
    const parts = note.content.type === "doc" ? inParts(note.content) : [note.content];
    if (parts.length > 1) plan.problems.push({ what: "too-long", name: note.title });
    for (const [index, content] of parts.entries()) {
      const name = index ? `${key}:part${index + 1}` : key;
      const kept = new Set(JSON.stringify(content).match(/"media":"[0-9a-f-]{36}"/g)?.map((found) => found.slice(9, -1)) ?? []);
      plan.notes.push({
        ...note, content, title: index ? titleOf(words.part(note.title, index + 1), note.title) : note.title,
        id: await own(name), otherId: await own(`${name}:${hash}`), source: note.locked ? "np:locked" : `np:${hash}`,
        pictures: note.pictures.filter((picture) => kept.has(picture.id)),
        comments: note.comments.filter(({ quote }) => (parts.findIndex((part) => plainText(part).includes(quote)) + parts.length) % parts.length === index),
      });
    }
  }

  /* ---------------------------------------------------- documents */
  const documents = list("notepad-all-documents");
  const wikiIds = new Map<string, string>();
  for (const document of documents) wikiIds.set(textOf(document.id), await own(`doc:${textOf(document.id)}`));
  const goal = Math.round(Number(data["np-word-goal"])) || 0;
  const pagesOf = (row: Row) => (Array.isArray(row.pages) ? row.pages : isRow(row.pages) ? Object.values(row.pages) : []).filter((page) => typeof page === "string") as string[];
  function read(row: Row) {
    const content: NoteNode[] = [];
    const pictures: FoundPicture[] = [];
    const comments: { quote: string; body: string }[] = [];
    for (const [index, page] of pagesOf(row).entries()) {
      const found = htmlToNote(plainHtml(page, (id) => wikiIds.get(id), comments), { lines: true, any: true });
      if (index) content.push({ type: "pageBreak" });
      content.push(...found.content.content!);
      pictures.push(...found.pictures);
    }
    return { content: { type: "doc", content: content.length ? content : [paragraph("")] }, pictures, comments };
  }
  const seen = new Set<string>();
  const written = (row: Row) => JSON.stringify([textOf(row.title), pagesOf(row)]);
  const isBlank = (html: string[]) => !html.join("").replace(/<(?!img)[^>]*>|&nbsp;|\s/g, "");
  const ids = new Set<string>();
  for (const [index, document] of documents.entries()) {
    const name = titleOf(textOf(document.title), words.untitled);
    const blank = isBlank(pagesOf(document));
    if (!index && blank) plan.firstBlank = true;
    // Nothing in it, not even a name of its own.
    if (blank && ["", "Untitled Document"].includes(textOf(document.title).trim())) continue;
    seen.add(written(document));
    try {
      const { content, pictures, comments } = read(document);
      // Two documents could end up with one number; both are kept.
      const number = textOf(document.id);
      const key = ids.has(number) ? `doc:${number}:${index}` : `doc:${number}`;
      ids.add(number);
      await add(key, document, { kind: "document", title: name, tags: [], content, props: writeProps({}, { goal: Math.max(0, goal) }), status: "ACTIVE", isPinned: false, createdAt: new Date(now).toISOString(), updatedAt: new Date(now - index * 1000).toISOString(), locked: false, pictures, comments, version: false });
    } catch { plan.problems.push({ what: "damaged", name }); }
  }

  /* -------------------------------------------- folders and labels */
  const folders = new Map<string, string>();
  const group = async (kind: NoteGroup["kind"], key: string, name: string, color: unknown) => {
    const id = await own(`${kind}:${key}`);
    plan.groups.push({ id, scope, kind, name: titleOf(name, words.untitled).slice(0, 60).trim(), color: typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : GROUP_COLORS[0] });
    return id;
  };
  for (const folder of list("np-quick-folders")) folders.set(textOf(folder.id), await group("folder", textOf(folder.id), textOf(folder.name), folder.color));
  const labels = new Map<string, string>();
  for (const label of list("np-quick-labels")) {
    const name = noteTagsSchema.safeParse([textOf(label.name).slice(0, 40)]).data?.[0];
    if (!name) continue;
    labels.set(textOf(label.id), name);
    if (!plan.groups.some((one) => one.kind === "label" && one.name === name)) await group("label", textOf(label.id), name, label.color);
  }

  /* --------------------------------------------------- versions */
  // The old app kept one list for all documents and could restore a version
  // into the wrong one, so they come as notes of their own, filed away.
  const versions = list("np-versions").filter((version) => !isBlank(pagesOf(version)) && !seen.has(written(version)) && seen.add(written(version)));
  if (versions.length) {
    const folder = await group("folder", "versions", words.versions, "#546e7a");
    for (const version of versions) {
      const when = timeOf(version.timestamp, now);
      const name = titleOf(textOf(version.title), words.untitled);
      try {
        const { content, pictures, comments } = read(version);
        await add(`version:${textOf(version.timestamp)}:${(await digest(written(version))).slice(0, 12)}`, version, { kind: "document", title: titleOf(words.version(name, new Date(when)), name), tags: [], content, props: writeProps({}, { folder }), status: "ARCHIVED", isPinned: false, createdAt: new Date(when).toISOString(), updatedAt: new Date(when).toISOString(), locked: false, pictures, comments, version: true });
      } catch { plan.problems.push({ what: "damaged", name }); }
    }
  }

  /* ------------------------------------------------- quick notes */
  for (const [key, trashed] of [["np-quick-notes", false], ["np-quick-trash", true]] as const)
    for (const [index, note] of list(key).entries()) {
      const body = textOf(note.body) || textOf(note.lockedBody);
      const first = body.split("\n").find((row) => row.trim())?.replace(/^\s*\[[ xX]?\]\s?/, "") ?? "";
      const locked = note.encrypted === true;
      const title = titleOf(textOf(note.title), titleOf(first.slice(0, 80), words.untitled));
      const picture = textOf(note.image);
      try {
        const { content: image, pictures } = picture ? htmlToNote(`<img src="${picture.replace(/["<>&]/g, "")}">`) : { content: null, pictures: [] };
        const created = timeOf(note.createdAt, now);
        const color = NOTE_COLORS.find(([name]) => `nc-${name}` === note.color)?.[0] ?? "default";
        const remind = typeof note.reminder === "number" && note.reminder > 0 && note.reminder < CLOCK ? note.reminder : null;
        if (isRow(note.collaborators) && Object.keys(note.collaborators).length) plan.shared++;
        const tags = Array.isArray(note.labels) ? note.labels.flatMap((label) => labels.get(textOf(label)) ?? []) : [];
        await add(`note:${textOf(note.id) || index}`, note, {
          kind: "quick", title, tags: [...new Set(tags)].sort().slice(0, 20),
          content: { type: "doc", content: [...(image && pictures.length + (image.content![0].type === "image" ? 1 : 0) ? image.content! : []), ...quickBody(body).content!] },
          props: writeProps({}, { color, folder: folders.get(textOf(note.folderId)) ?? null, remind, reminded: remind && (note.reminderFired === true || remind < now) ? remind : null }),
          status: trashed ? "TRASHED" : note.archived === true ? "ARCHIVED" : "ACTIVE", isPinned: note.pinned === true,
          createdAt: new Date(created).toISOString(), updatedAt: new Date(timeOf(note.updatedAt, created)).toISOString(), locked, pictures, comments: [], version: false,
        });
      } catch { plan.problems.push({ what: "damaged", name: locked ? words.locked : title }); }
    }

  /* ---------------------------------------------------- settings */
  const { settings } = plan;
  if (data.theme === "light" || data.theme === "dark") settings.theme = data.theme;
  if (data["np-autosave"] === "0" || data["np-autosave"] === "1") settings.autosave = data["np-autosave"] === "1";
  if (data["np-spellcheck"] === "0" || data["np-spellcheck"] === "1") settings.spellcheck = data["np-spellcheck"] === "1";
  if (data.autoCreatePages === "true" || data.autoCreatePages === "false") settings.pages = data.autoCreatePages === "true";
  const template = data["np-custom-template"];
  if (template?.trim()) settings.template = { text: storableText(template).slice(0, 20_000), extension: (data["np-custom-ext"] ?? ".txt").slice(0, 12) };
  return plan;
}
