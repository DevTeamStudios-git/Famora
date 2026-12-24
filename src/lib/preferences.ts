import type { Field } from "@/lib/workspace";
import { LOCALE_CODES } from "@/lib/i18n/config";
export const preferenceSections: Record<
  string,
  { title: string; fields: Field[]; defaults: Record<string, string | boolean> }
> = {
  appearance: {
    title: "Appearance",
    fields: [
      { name: "theme", label: "Theme", options: ["system", "light", "dark"] },
      {
        name: "density",
        label: "Density",
        options: ["comfortable", "compact"],
      },
    ],
    defaults: { theme: "system", density: "comfortable" },
  },
  accessibility: {
    title: "Accessibility",
    fields: [
      { name: "reducedMotion", label: "Reduce motion", type: "checkbox" },
      { name: "largerText", label: "Larger text", type: "checkbox" },
      { name: "highContrast", label: "Higher contrast", type: "checkbox" },
    ],
    defaults: {},
  },
  privacy: {
    title: "Privacy",
    fields: [
      {
        name: "showPresence",
        label: "Share typing activity in family chat",
        type: "checkbox",
      },
      {
        name: "shareStatus",
        label: "Share my status and when I'm online",
        type: "checkbox",
      },
      {
        name: "readReceipts",
        label: "Send read receipts in direct messages",
        type: "checkbox",
      },
    ],
    defaults: { showPresence: true, shareStatus: true, readReceipts: true },
  },
  notifications: {
    title: "Notifications",
    fields: [
      { name: "tasks", label: "Notify me about tasks", type: "checkbox" },
      { name: "announcements", label: "Notify me about announcements", type: "checkbox" },
      { name: "dms", label: "Notify me about dms", type: "checkbox" },
      { name: "games", label: "Notify me about games", type: "checkbox" },
      { name: "shared", label: "Notify me about shared posts", type: "checkbox" },
    ],
    defaults: { tasks: true, announcements: true, dms: true, games: true, shared: true },
  },
  agenda: {
    title: "Agenda & Calendar",
    fields: [
      {
        name: "defaultView",
        label: "Default calendar view",
        options: ["day", "week", "month", "year", "agenda"],
      },
    ],
    defaults: { defaultView: "month" },
  },
  chat: {
    title: "Chat & Messaging",
    fields: [
      { name: "enterToSend", label: "Enter sends a message", type: "checkbox" },
    ],
    defaults: { enterToSend: true },
  },
  files: {
    title: "Files & Uploads",
    fields: [
      { name: "sort", label: "Default sort", options: ["newest", "name"] },
    ],
    defaults: { sort: "newest" },
  },
  "family-notebook": {
    title: "Family Notebook",
    fields: [
      { name: "sort", label: "Default sort", options: ["updated", "title"] },
    ],
    defaults: { sort: "updated" },
  },
  "personal-notebook": {
    title: "Personal Notebook",
    fields: [
      { name: "sort", label: "Default sort", options: ["updated", "title"] },
    ],
    defaults: { sort: "updated" },
  },
  playroom: {
    title: "Playroom",
    fields: [
      { name: "nameMode", label: "Player names in new games", options: ["Family names", "Randomized"] },
      {
        name: "timer",
        label: "Default timer",
        options: ["Each question's own", "10 seconds", "15 seconds", "20 seconds", "30 seconds", "45 seconds", "60 seconds"],
      },
      { name: "scoring", label: "Scoring", options: ["Standard", "Classic", "Relaxed"] },
      { name: "displayMode", label: "Host screen", options: ["Standard", "Presentation"] },
      { name: "sound", label: "Sound effects", type: "checkbox" },
      { name: "animations", label: "Animations", type: "checkbox" },
    ],
    defaults: {
      nameMode: "Family names",
      timer: "Each question's own",
      scoring: "Standard",
      displayMode: "Standard",
      sound: true,
      animations: true,
    },
  },
  "family-preferences": {
    title: "Family Preferences",
    fields: [
      {
        name: "landingPage",
        label: "Starting page",
        options: ["home", "agenda", "chat", "tasks"],
      },
    ],
    defaults: { landingPage: "home" },
  },
  language: {
    title: "Language & Region",
    fields: [
      {
        name: "locale",
        label: "App language",
        options: LOCALE_CODES,
      },
      {
        name: "dateFormat",
        label: "Date format",
        options: ["locale", "yyyy-MM-dd", "dd/MM/yyyy", "MM/dd/yyyy"],
      },
    ],
    defaults: { locale: "en", dateFormat: "locale" },
  },
};

export function formatPreferredDate(
  date: Date,
  dateFormat: unknown = "locale",
) {
  if (dateFormat === "locale") return date.toLocaleDateString();
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (name: string) =>
    parts.find((p) => p.type === name)?.value ?? "";
  const year = part("year"),
    month = part("month"),
    day = part("day");
  if (dateFormat === "yyyy-MM-dd") return `${year}-${month}-${day}`;
  if (dateFormat === "MM/dd/yyyy") return `${month}/${day}/${year}`;
  return `${day}/${month}/${year}`;
}
