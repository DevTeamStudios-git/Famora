/** Files going out and coming in. Browser only. */
import type { NoteNode } from "@/lib/notebook";
import { exportNote, fileName, type ExportFormat, type ExportNote } from "@/lib/notes/export";
import { FILE_CHARS, htmlToNote, type FoundPicture } from "@/lib/notes/html";
import { markdownToNote } from "@/lib/notes/markdown";
import { textDocument } from "@/lib/workspace";

export function download(name: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export function saveAs(format: ExportFormat, note: ExportNote) {
  const { text, mime, extension } = exportNote(format, note);
  download(fileName(note.title, extension), text, mime);
}

/** Prints only the note, laid out by the browser on the chosen paper. "Save as PDF" is in its print window. */
export function printNote(note: ExportNote) {
  document.getElementById("famora-print")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "famora-print";
  frame.title = note.title;
  // No scripts in there, whatever the note says.
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", width: "0", height: "0", border: "0", right: "0", bottom: "0" });
  frame.srcdoc = exportNote("html", note).text;
  return new Promise<void>((resolve) => {
    frame.addEventListener("load", async () => {
      const page = frame.contentDocument!;
      await Promise.race([Promise.all([...page.images].map((image) => image.decode().catch(() => {}))), new Promise((done) => setTimeout(done, 4000))]);
      frame.contentWindow!.addEventListener("afterprint", () => setTimeout(() => frame.remove(), 500));
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
      resolve();
    }, { once: true });
    document.body.append(frame);
  });
}

export const OPENABLE = ".html,.htm,.txt,.md,.markdown,text/html,text/plain,text/markdown";
/** Null when it is not a file this can read. */
export async function readFile(file: File): Promise<{ title: string; content: NoteNode; pictures: FoundPicture[] } | null> {
  if (!/\.(html?|txt|md|markdown)$/i.test(file.name) || file.size > FILE_CHARS) return null;
  const text = await file.text();
  // A picture or program that was only renamed.
  if (text.includes("\0")) return null;
  const title = file.name.replace(/\.[^.]+$/, "").trim().slice(0, 200) || "Document";
  if (/\.html?$/i.test(file.name)) return { title, ...htmlToNote(text) };
  return { title, content: /\.txt$/i.test(file.name) ? (textDocument(text.replace(/\r\n?/g, "\n")) as NoteNode) : markdownToNote(text), pictures: [] };
}
