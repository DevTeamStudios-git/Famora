/**
 * Gets a member's old notes out of NotePad Pro.
 *
 * It must run on the old app's address while the app itself does NOT: opening
 * the app empties its first document. So the member runs it on another page of
 * the same address, or puts the page below next to the old app. It reads only
 * the keys in this list. The app also kept a password for an AI service there;
 * that one is left out on purpose and must never be added.
 */
export const NOTEPAD_KEYS = [
  "notepad-all-documents", "notepad-next-id", "np-quick-notes", "np-quick-folders", "np-quick-trash", "np-quick-labels", "np-versions",
  "np-word-goal", "np-custom-template", "np-custom-ext", "theme", "autoCreatePages", "np-autosave", "np-spellcheck", "np-setup-complete",
] as const;
export type NotepadKey = (typeof NOTEPAD_KEYS)[number];
export const EXPORT_FORMAT = "notepad-pro-export";

export type ExportTexts = {
  title: string; intro: string; button: string;
  /** With {documents} and {notes}. */
  done: string; none: string;
  blank: string; running: string;
};
/** Text inside a script: no "</script>" and no line ends JavaScript does not know. */
const quote = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** To paste in the browser's console. Gives back what to tell the member. */
export function exportScript(texts: ExportTexts) {
  return `(() => {
  const texts = ${quote({ done: texts.done, none: texts.none, blank: texts.blank, running: texts.running })};
  // The app itself is open here, and has already changed its storage.
  const running = typeof saveAllDocuments === "function";
  const data = {};
  for (const key of ${JSON.stringify(NOTEPAD_KEYS)}) {
    const value = localStorage.getItem(key);
    if (value !== null) data[key] = value;
  }
  const list = (key) => { try { const value = JSON.parse(data[key] || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } };
  const documents = list("notepad-all-documents");
  const notes = list("np-quick-notes").length + list("np-quick-trash").length;
  if (!documents.length && !notes) { alert(texts.none); return texts.none; }
  const file = JSON.stringify({ format: ${quote(EXPORT_FORMAT)}, version: 1, exportedAt: new Date().toISOString(), data });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([file], { type: "application/json" }));
  link.download = "notepad-pro-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.append(link);
  link.click();
  link.remove();
  const first = documents[0];
  const empty = first && !(Array.isArray(first.pages) ? first.pages : []).join("").replace(/<[^>]*>|&nbsp;|\\s/g, "");
  const say = [texts.done.replace("{documents}", documents.length).replace("{notes}", notes), running ? texts.running : "", empty ? texts.blank : ""].filter(Boolean).join("\\n\\n");
  alert(say);
  return say;
})()`;
}

const escape = (value: string) => value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);
/** The same as a page of its own, to put next to the old app's index.html. */
export const exportPage = (texts: ExportTexts) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(texts.title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:36em;margin:10vh auto;padding:0 20px}button{font:inherit;min-height:48px;padding:0 24px;border-radius:24px;border:0;background:#0b57d0;color:#fff;cursor:pointer}</style></head>
<body><h1>${escape(texts.title)}</h1><p>${escape(texts.intro)}</p><button id="go">${escape(texts.button)}</button><p id="said" role="status"></p>
<script>
document.getElementById("go").addEventListener("click", () => {
  document.getElementById("said").textContent = ${exportScript(texts)};
});
</script></body></html>
`;
