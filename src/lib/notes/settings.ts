/** The notebook's own settings; they show up on the shared settings page. */
import type { SettingDefs, SettingValues } from "@/lib/tools/settings";

export const SORTS = [["updated", "Last changed"], ["created", "Date added"], ["title", "Title"], ["color", "Color"]] as const;
export const NOTEBOOK_SETTINGS = {
  notebookAutosave: {
    type: "toggle", section: "Writing", label: "Save while typing", default: true, words: "autosave automatic",
    hint: "When this is off, notes change only when you press Save. What you type is still kept on this device.",
  },
  notebookSpelling: { type: "toggle", section: "Writing", label: "Check spelling", default: true, words: "spellcheck spell" },
  notebookPages: { type: "toggle", section: "Writing", label: "Show documents as pages", default: true, words: "paged continuous a4 paper", hint: "A new page starts by itself when one is full." },
  notebookPageNumbers: { type: "toggle", section: "Writing", label: "Page numbers", default: true },
  notebookView: { type: "choice", section: "Lists of notes", label: "Show notes as", default: "grid", options: [["grid", "Grid"], ["list", "List"]], words: "cards layout" },
  notebookSort: { type: "choice", section: "Lists of notes", label: "Sort notes by", default: "updated", options: SORTS, words: "order" },
  notebookReverse: { type: "toggle", section: "Lists of notes", label: "Reverse the order", default: false, words: "ascending descending oldest" },
} as const satisfies SettingDefs;
export type NotebookSettings = SettingValues<typeof NOTEBOOK_SETTINGS>;
