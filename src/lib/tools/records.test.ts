import { describe, expect, it } from "vitest";
import { acceptRecord, editRecord, mergeData, receiveRecord, sameJson, toChange, type LocalRecord, type RemoteRecord } from "@/lib/tools/records";

const what = { id: "a", tool: "clock", kind: "alarm" } as const;
const clean = (data: LocalRecord["data"], rev = 3): LocalRecord => ({ ...what, data, rev, base: null, dirty: 0, editedAt: 100 });
const remote = (data: RemoteRecord["data"], rev: number, editedAt = 200): RemoteRecord => ({ ...what, data, rev, editedAt });

describe("sameJson", () => {
  it("ignores the order of keys but not of lists", () => {
    expect(sameJson({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 })).toBe(true);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
    expect(sameJson({ a: 1 }, { b: 1 })).toBe(false);
    expect(sameJson({}, [])).toBe(false);
  });
});

describe("a record on two devices", () => {
  it("remembers the server's data through several local edits", () => {
    const once = editRecord(clean({ on: true }), { ...what, data: { on: false } }, 100);
    const twice = editRecord(once, { ...what, data: { on: false, label: "Up" } }, 100);
    expect(twice).toMatchObject({ rev: 3, base: { on: true }, dirty: 1 });
    expect(twice.editedAt).toBeGreaterThan(once.editedAt);
  });
  it("keeps edits of different fields from both sides", () => {
    const local = editRecord(clean({ time: "7:00", label: "Up" }), { ...what, data: { time: "6:30", label: "Up" } }, 300);
    const merged = receiveRecord(local, remote({ time: "7:00", label: "School" }, 4));
    expect(merged).toMatchObject({ data: { time: "6:30", label: "School" }, rev: 4, dirty: 1 });
    expect(toChange(merged).base).toBe(4);
  });
  it("lets the later edit win when both changed the same field", () => {
    const base = { time: "7:00" };
    expect(mergeData(base, { time: "6:00" }, { time: "8:00" }, true)).toEqual({ time: "6:00" });
    expect(mergeData(base, { time: "6:00" }, { time: "8:00" }, false)).toEqual({ time: "8:00" });
  });
  it("carries removed fields over", () => {
    expect(mergeData({ a: 1, b: 2 }, { a: 1 }, { a: 5, b: 2 }, false)).toEqual({ a: 5 });
  });
  it("never lets a deletion beat an edit", () => {
    const edited = editRecord(clean({ label: "Up" }), { ...what, data: { label: "Gym" } }, 300);
    expect(receiveRecord(edited, remote(null, 4))).toMatchObject({ data: { label: "Gym" }, rev: 4, dirty: 1 });
    const deleted = editRecord(clean({ label: "Up" }), { ...what, data: null }, 300);
    expect(receiveRecord(deleted, remote({ label: "Gym" }, 4))).toMatchObject({ data: { label: "Gym" }, dirty: 0 });
  });
  it("ignores what it already knows", () => {
    const local = editRecord(clean({ on: true }), { ...what, data: { on: false } }, 300);
    expect(receiveRecord(local, remote({ on: true }, 3))).toBe(local);
  });
  it("keeps an edit made while the previous one was being sent", () => {
    const first = editRecord(undefined, { ...what, data: { n: 1 } }, 10);
    const sent = toChange(first);
    expect(acceptRecord(first, sent, 1)).toMatchObject({ rev: 1, dirty: 0, base: null });
    const second = editRecord(first, { ...what, data: { n: 2 } }, 10);
    expect(acceptRecord(second, sent, 1)).toMatchObject({ rev: 1, dirty: 1, base: { n: 1 }, data: { n: 2 } });
  });
});
