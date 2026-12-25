/** What a new note can start with. Words are message keys; {date} is today. */
import type { NoteNode } from "@/lib/notebook";
import { textDocument } from "@/lib/workspace";

type Say = (key: string, values?: Record<string, string>) => string;
type Template = { key: string; title: string; kind: "both" | "document"; build: (t: Say, date: string) => NoteNode[] };
const text = (value: string, ...marks: string[]): NoteNode => ({ type: "text", text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: NoteNode[]): NoteNode => ({ type: "paragraph", ...(content.length ? { content } : {}) });
const h = (value: string): NoteNode => ({ type: "heading", attrs: { level: 2 }, content: [text(value)] });
const bullets = (...rows: string[]): NoteNode => ({ type: "bulletList", content: rows.map((row) => ({ type: "listItem", content: [row ? p(text(row)) : p()] })) });
const tasks = (...rows: string[]): NoteNode => ({ type: "taskList", content: rows.map((row) => ({ type: "taskItem", attrs: { checked: false }, content: [p(text(row))] })) });
const field = (label: string, value = "") => p(text(`${label} `, "bold"), ...(value ? [text(value)] : []));
const lines = (body: string) => (t: Say) => textDocument(body.split("\n").map((line) => (line.trim() ? t(line) : "")).join("\n")).content as NoteNode[];

export const NOTE_TEMPLATES: readonly Template[] = [
  { key: "blank", title: "Blank note", kind: "both", build: () => [p()] },
  { key: "meeting", title: "Meeting notes", kind: "both", build: (t, date) => [h(t("Meeting notes")), field(t("Date:"), date), field(t("Attendees:")), field(t("Agenda:")), bullets(""), field(t("Action items:")), tasks(t("First task"))] },
  { key: "todo", title: "To-do list", kind: "both", build: (t, date) => [h(t("To-do list")), field(t("Date:"), date), tasks(t("First task"), t("Second task"))] },
  { key: "journal", title: "Journal", kind: "both", build: (t, date) => [h(`${t("Journal")} — ${date}`), p(text(t("Today I…"), "italic")), p(), field(t("Grateful for:")), p()] },
  { key: "family", title: "Family meeting", kind: "both", build: lines("Family meeting\nDate:\n\nWhat went well\n\nTopics to discuss\n\nDecisions\n\nNext steps") },
  { key: "week", title: "Weekly plan", kind: "both", build: lines("This week\n\nPriorities\n\nMonday\nTuesday\nWednesday\nThursday\nFriday\nWeekend\n\nRemember") },
  { key: "travel", title: "Travel checklist", kind: "both", build: lines("Trip plan\nDestination:\nDates:\n\nBefore we leave\n\nPacking\n\nReservations\n\nEmergency contacts") },
];
export const buildTemplate = (key: string, t: Say, date: string): NoteNode => {
  const template = NOTE_TEMPLATES.find((one) => one.key === key) ?? NOTE_TEMPLATES[0];
  return { type: "doc", content: template.build(t, date) };
};
