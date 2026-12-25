// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolChange } from "@/lib/tools/records";

const m = vi.hoisted(() => ({ ready: true, results: [] as string[], sent: [] as { token: string; data: Record<string, string>; urgent: boolean }[], cleared: [] as unknown[], later: [] as (() => Promise<void>)[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => m.later.push(work) }));
vi.mock("@/lib/prisma/client", () => ({
  prisma: { userDevice: { findMany: async () => [{ id: "phone", pushToken: "token" }], updateMany: async (change: unknown) => m.cleared.push(change) } },
}));
vi.mock("@/server/push/fcm", () => ({
  pushReady: () => m.ready,
  sendToPhone: async (token: string, data: Record<string, string>, urgent: boolean) => { m.sent.push({ token, data, urgent }); return m.results.shift() ?? "sent"; },
}));
import { alarmMessages, tellPhones } from "@/server/tools/tell-phones";

const change = (id: string, over: Partial<ToolChange> = {}): ToolChange => ({ id, tool: "clock", kind: "alarm", data: { hour: 7, minute: 0, label: "é".repeat(30) }, base: 0, editedAt: 5, ...over });
const all = (changes: ToolChange[]) => changes.map(({ id }, index) => ({ id, rev: index + 1 }));
const tell = async (changes: ToolChange[], accepted = all(changes)) => { tellPhones("ana", changes, accepted); await Promise.all(m.later.map((work) => work())); };
beforeEach(() => Object.assign(m, { ready: true, results: [], sent: [], cleared: [], later: [] }));

describe("alarms on their way to a phone", () => {
  it("carry the record with its number, also when it was deleted", async () => {
    await tell([change("a"), change("b", { data: null })]);
    expect(m.sent).toHaveLength(1);
    expect(m.sent[0]).toMatchObject({ token: "token", urgent: true, data: { kind: "clock", to: "ana" } });
    expect(JSON.parse(m.sent[0].data.records)).toEqual([
      { id: "a", tool: "clock", kind: "alarm", data: change("a").data, editedAt: 5, rev: 1 },
      { id: "b", tool: "clock", kind: "alarm", data: null, editedAt: 5, rev: 2 },
    ]);
  });
  it("leaves out other tools, and what the server did not take", async () => {
    await tell([change("a", { tool: "calculator" }), change("b", { kind: "timer" }), change("c"), change("d")], [{ id: "a", rev: 1 }, { id: "b", rev: 2 }, { id: "d", rev: 0 }]);
    expect(m.later).toEqual([]);
  });
  it("fits many alarms into messages Firebase takes, and loses none", () => {
    const changes = Array.from({ length: 100 }, (_, index) => change(`${index}`));
    const messages = alarmMessages(changes, all(changes));
    expect(messages.flat().map((record) => record.id)).toEqual(changes.map((item) => item.id));
    expect(messages.every((message) => Buffer.byteLength(JSON.stringify(message)) <= 3000)).toBe(true);
    expect(alarmMessages([change("a", { data: { label: "x".repeat(4000) } })], [{ id: "a", rev: 1 }])).toEqual([]);
  });
  it("tries once more, and forgets an address that is dead", async () => {
    m.results = ["retry", "sent"];
    await tell([change("a")]);
    expect(m.sent).toHaveLength(2);
    Object.assign(m, { results: ["dead"], sent: [], later: [] });
    await tell([change("a")]);
    expect(m.cleared).toHaveLength(1);
  });
  it("is silent without Firebase", async () => {
    m.ready = false;
    await tell([change("a")]);
    expect(m.later).toEqual([]);
  });
});
