// Needs a Postgres it may write to: TOOLS_TEST_DATABASE_URL. Skipped without
// one, because the project's .env points at the live database.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

const url = process.env.TOOLS_TEST_DATABASE_URL;
if (url) vi.stubEnv("DATABASE_URL", url);

describe.skipIf(!url)("tool sync on Postgres", () => {
  let sync: typeof import("@/server/tools/sync").syncToolRecords;
  let prisma: typeof import("@/lib/prisma/client").prisma;
  const [me, other] = [randomUUID(), randomUUID()];
  const change = (id: string, data: Record<string, unknown> | null, base = 0, editedAt = 1000) => ({ id, tool: "clock", kind: "alarm", data, base, editedAt });
  beforeAll(async () => {
    ({ prisma } = await import("@/lib/prisma/client"));
    ({ syncToolRecords: sync } = await import("@/server/tools/sync"));
    await prisma.user.createMany({ data: [me, other].map((id) => ({ id, email: `${id}@example.test`, displayName: "Test" })) });
  });
  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: [me, other] } } });
    await prisma?.$disconnect();
  });

  it("saves, repeats, detects conflicts and deletes", async () => {
    const id = randomUUID();
    const first = await sync(me, { since: 0, changes: [change(id, { label: "Up", time: 7 })] });
    expect(first).toMatchObject({ accepted: [{ id, rev: 1 }], cursor: 1, more: false });
    const again = await sync(me, { since: 1, changes: [change(id, { time: 7, label: "Up" })] });
    expect(again).toMatchObject({ accepted: [{ id, rev: 1 }], records: [], cursor: 1 });
    await sync(me, { since: 1, changes: [change(id, { label: "Gym" }, 1, 2000)] });
    const late = await sync(me, { since: 2, changes: [change(id, { label: "School" }, 1, 3000)] });
    expect(late).toMatchObject({ accepted: [], records: [{ id, rev: 2, data: { label: "Gym" } }] });
    await sync(me, { since: 2, changes: [change(id, null, 2, 4000)] });
    expect((await sync(me, { since: 2, changes: [] })).records).toMatchObject([{ id, rev: 3, data: null }]);
  });
  it("keeps members apart, even with the same id", async () => {
    const id = randomUUID();
    await sync(me, { since: 0, changes: [change(id, { secret: 1 })] });
    const theirs = await sync(other, { since: 0, changes: [change(id, { mine: 2 })] });
    expect(theirs.records).toMatchObject([{ data: { mine: 2 } }]);
    expect(JSON.stringify(theirs)).not.toContain("secret");
  });
  it("never skips a change when devices sync at the same moment", async () => {
    const ids = Array.from({ length: 24 }, () => randomUUID());
    let cursor = (await sync(me, { since: 0, changes: [] })).cursor;
    const seen = new Set<string>();
    const reader = async () => {
      const answer = await sync(me, { since: cursor, changes: [] });
      cursor = answer.cursor;
      answer.records.forEach((record) => seen.add(record.id));
    };
    await Promise.all([...ids.map((id) => sync(me, { since: 0, changes: [change(id, { id })] })), (async () => { for (let i = 0; i < 10; i++) await reader(); })()]);
    await reader();
    expect(ids.every((id) => seen.has(id))).toBe(true);
  });
  it("sends large records in several answers, and forgets none", async () => {
    const start = (await sync(me, { since: 0, changes: [] })).cursor;
    const ids = Array.from({ length: 40 }, () => randomUUID());
    for (let i = 0; i < ids.length; i += 10)
      await sync(me, { since: start, changes: ids.slice(i, i + 10).map((id) => change(id, { data: "x".repeat(60_000) })) });
    const seen: string[] = [];
    let cursor = start;
    for (let round = 0; round < 20; round++) {
      const answer = await sync(me, { since: cursor, changes: [] });
      expect(JSON.stringify(answer).length).toBeLessThan(1.2 * 1024 * 1024);
      seen.push(...answer.records.map((record) => record.id));
      cursor = answer.cursor;
      if (!answer.more) break;
    }
    expect(seen).toEqual(ids);
  });
  it("refuses another tool's record, oversized and odd data", async () => {
    const id = randomUUID();
    const { accepted } = await sync(me, { since: 0, changes: [change(id, { a: 1 })] });
    await expect(sync(me, { since: 0, changes: [{ ...change(id, {}, accepted[0].rev), tool: "calculator" }] })).rejects.toThrow("another tool");
    await expect(sync(me, { since: 0, changes: [change(randomUUID(), { a: "x".repeat(70_000) })] })).rejects.toThrow();
    await expect(sync(me, { since: 0, changes: [change(randomUUID(), { a: "\u0000" })] })).rejects.toThrow();
    await expect(sync(me, { since: 0, changes: [{ ...change(id, {}), tool: "admin" }] })).rejects.toThrow();
  });
  it("starts over for a cursor from the future", async () => {
    expect((await sync(other, { since: 999_999, changes: [] })).records).toHaveLength(1);
  });
});
