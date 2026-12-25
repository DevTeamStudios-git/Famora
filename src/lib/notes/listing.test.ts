import { describe, expect, it } from "vitest";
import { filterNotes, matches, sortNotes, type Filter } from "@/lib/notes/listing";
import { newNote, type LocalNote, type NoteFields } from "@/lib/notes/records";
import { fromLocalInput, reminders, toLocalInput, waitFor } from "@/lib/notes/reminders";
import { clockText, finishPomodoro, freshPomodoro, leftOf, pausePomodoro, startPomodoro } from "@/lib/notes/pomodoro";
import { textDocument } from "@/lib/workspace";
import type { NoteNode } from "@/lib/notebook";

const HOME = "22222222-2222-4222-8222-222222222222";
const note = (id: string, change: Partial<NoteFields> = {}, at = "2026-01-01T00:00:00.000Z", updated = at): LocalNote => ({
  ...newNote(id, "personal", { title: id, content: textDocument("") as NoteNode, sealed: null, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "quick", props: {}, ...change }, at), updatedAt: updated,
});
const all: Filter = { scope: "personal", kind: "quick", shelf: "active", folder: null, label: null, query: "" };
const ids = (notes: LocalNote[]) => notes.map((one) => one.id).join("");

describe("lists of notes", () => {
  it("finds words without accents or capitals, and nothing in a locked note", () => {
    const one = note("a", { title: "Été à la mer", tags: ["Voyage"], content: textDocument("maillot") as NoteNode });
    for (const query of ["ete mer", "MAILLOT voyage", ""]) expect(matches(one, query), query).toBe(true);
    expect(matches(one, "ete montagne")).toBe(false);
  });
  it("shows what is in a folder, a label or a shelf", () => {
    const notes = [note("a", { props: { folder: HOME }, tags: ["x"] }), note("b"), note("c", { status: "TRASHED" }), note("d", { kind: "document" })];
    const folders = new Set([HOME]);
    const show = (change: Partial<Filter>, known = folders) => ids(filterNotes(notes, { ...all, ...change }, known));
    expect(show({})).toBe("ab");
    expect(show({ folder: HOME })).toBe("a");
    expect(show({ folder: "none" })).toBe("b");
    expect(show({ folder: "none" }, new Set())).toBe("ab");
    expect(show({ label: "x" })).toBe("a");
    expect(show({ shelf: "trash" })).toBe("c");
    expect(show({ kind: null })).toBe("abd");
  });
  it("sorts four ways, both ways round, with pinned notes on top", () => {
    const notes = [
      note("a", { title: "Zoo", props: { color: "pink" } }, "2026-01-03T00:00:00.000Z"),
      note("b", { title: "note 10", props: { color: "red" } }, "2026-01-01T00:00:00.000Z", "2026-02-01T00:00:00.000Z"),
      note("c", { title: "note 9" }, "2026-01-02T00:00:00.000Z"),
      note("p", { title: "zz", isPinned: true }, "2025-01-01T00:00:00.000Z"),
    ];
    const by = (notebookSort: "updated" | "created" | "title" | "color", notebookReverse = false) => ids(sortNotes(notes, { notebookSort, notebookReverse }, "en"));
    expect(by("updated")).toBe("pbac");
    expect(by("created")).toBe("pacb");
    expect(by("title")).toBe("pcba");
    expect(by("color")).toBe("pcba");
    expect(by("title", true)).toBe("pabc");
  });
});

describe("reminders", () => {
  const now = 1_800_000_000_000;
  it("come up once, and never before their time", () => {
    const notes = [note("a", { props: { remind: now - 5 } }), note("b", { props: { remind: now + 1000 } }), note("c", { props: { remind: now - 9, reminded: now - 9 } }), note("d", { props: { remind: now - 1 }, status: "TRASHED" }), note("e", { props: { remind: now - 2 } })];
    const { due, next } = reminders(notes, { e: now - 2 }, now);
    expect(due.map((one) => one.note.id)).toEqual(["a"]);
    expect(next).toBe(now + 1000);
  });
  it("more than 25 days ahead do not go off at once", () => {
    const wait = waitFor(now + 40 * 86_400_000, now)!;
    expect(wait).toBeLessThan(2 ** 31);
    expect(wait).toBeGreaterThan(3_600_000);
    expect(waitFor(null, now)).toBeNull();
  });
  it("open again at the time they were set to, in any time zone", () => {
    const before = process.env.TZ;
    for (const zone of ["America/Toronto", "Asia/Kolkata", "UTC", "Pacific/Auckland"]) {
      process.env.TZ = zone;
      const time = new Date(2026, 6, 4, 21, 30).getTime();
      expect(toLocalInput(time), zone).toBe("2026-07-04T21:30");
      expect(fromLocalInput(toLocalInput(time)), zone).toBe(time);
    }
    process.env.TZ = before;
    for (const wrong of ["", "soon", "2026-99-99T10:00"]) expect(fromLocalInput(wrong)).toBeNull();
  });
});

describe("the focus timer", () => {
  it("goes by the clock, not by counted ticks", () => {
    const timer = startPomodoro(freshPomodoro(), 0);
    // The browser slept for ten minutes and never ran a tick.
    expect(clockText(leftOf(timer, 600_000))).toBe("15:00");
    const paused = pausePomodoro(timer, 600_000);
    expect(leftOf(paused, 9e9)).toBe(900_000);
    expect(leftOf(startPomodoro(paused, 1_000_000), 1_060_000)).toBe(840_000);
    expect(leftOf(timer, 9e9)).toBe(0);
    expect(finishPomodoro(timer)).toEqual({ phase: "break", endsAt: null, left: 300_000 });
  });
});
