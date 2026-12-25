import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetToolStores, SyncFailure, ToolStore } from "@/lib/tools/store";
import { sameJson, type RecordData, type RemoteRecord, type SyncRequest, type SyncResponse } from "@/lib/tools/records";

/** The server's rules in a few lines; the real ones are tested on Postgres. */
function fakeServer() {
  const rows = new Map<string, RemoteRecord>();
  let rev = 0;
  let online = true;
  let loseAnswers = 0;
  const send = async ({ since, changes }: SyncRequest): Promise<SyncResponse> => {
    if (!online) throw new SyncFailure("offline");
    const accepted: SyncResponse["accepted"] = [];
    const conflicts: string[] = [];
    for (const { base, ...change } of changes) {
      const row = rows.get(change.id);
      if (!row && !change.data) accepted.push({ id: change.id, rev: 0 });
      else if (row && row.rev !== base) {
        if (row.editedAt === change.editedAt && sameJson(row.data, change.data)) accepted.push({ id: change.id, rev: row.rev });
        else conflicts.push(change.id);
      } else {
        rows.set(change.id, { ...change, rev: ++rev });
        accepted.push({ id: change.id, rev });
      }
    }
    if (loseAnswers-- > 0) throw new SyncFailure("offline");
    const records = [...rows.values()].filter((row) => row.rev > since || conflicts.includes(row.id));
    return { accepted, records, cursor: rev, more: false };
  };
  return { send, rows, set: (value: boolean) => (online = value), lose: (n: number) => (loseAnswers = n) };
}
const open: ToolStore[] = [];
const device = async (send: ToolStore["send" & keyof ToolStore] | ReturnType<typeof fakeServer>["send"], user = crypto.randomUUID()) => {
  const store = await ToolStore.open(user, send as never);
  open.push(store);
  return store;
};
const put = (store: ToolStore, id: string, data: RecordData | null) =>
  store.edit([{ id, tool: "clock", kind: "alarm", change: (old) => (data ? { ...old, ...data } : null) }]);
const data = async (store: ToolStore) => (await store.list("clock", "alarm")).map((row) => row.data);
afterEach(() => { while (open.length) open.pop()!.close(); });

describe("ToolStore", () => {
  it("works offline and sends everything later", async () => {
    const server = fakeServer();
    server.set(false);
    const store = await device(server.send);
    await put(store, "a", { label: "Up" });
    await store.sync();
    expect(await data(store)).toEqual([{ label: "Up" }]);
    expect(store.status).toMatchObject({ sync: "offline", pending: 1 });
    server.set(true);
    await store.sync();
    expect(store.status).toMatchObject({ sync: "idle", pending: 0 });
    expect(server.rows.get("a")?.data).toEqual({ label: "Up" });
  });
  it("keeps offline edits of both devices", async () => {
    const server = fakeServer();
    const [phone, laptop] = [await device(server.send), await device(server.send)];
    await put(phone, "a", { label: "Up", time: 7 });
    await phone.sync(); await laptop.sync();
    server.set(false);
    await put(phone, "a", { time: 6 }); await put(laptop, "a", { label: "School" }); await put(laptop, "b", { label: "New" });
    await phone.sync(); await laptop.sync();
    server.set(true);
    await phone.sync(); await laptop.sync(); await phone.sync();
    const both = [{ label: "School", time: 6 }, { label: "New" }];
    expect(await data(phone)).toEqual(both);
    expect(await data(laptop)).toEqual(both);
  });
  it("does not save twice when the answer got lost", async () => {
    const server = fakeServer();
    const store = await device(server.send);
    server.lose(1);
    await put(store, "a", { n: 1 });
    await store.sync(); await store.sync();
    expect(server.rows.get("a")).toMatchObject({ rev: 1 });
    expect(store.status.pending).toBe(0);
  });
  it("does not bring back something deleted while it was being sent", async () => {
    const server = fakeServer();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = vi.fn(async (request: SyncRequest) => { const answer = await server.send(request); await gate; return answer; });
    const store = await device(slow);
    await put(store, "a", { n: 1 });
    await vi.waitFor(() => expect(slow).toHaveBeenCalled());
    const deleting = put(store, "a", null);
    release();
    await deleting; await store.sync();
    expect(await data(store)).toEqual([]);
    expect(server.rows.get("a")?.data).toBeNull();
  });
  it("tries again when asked to while an attempt is failing", async () => {
    const server = fakeServer();
    server.set(false);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const store = await device(async (request: SyncRequest) => { try { return await server.send(request); } catch (error) { await gate; throw error; } });
    await put(store, "a", { n: 1 });
    server.set(true);
    const online = store.sync();
    release();
    await online;
    expect(store.status).toMatchObject({ sync: "idle", pending: 0 });
  });
  it("sends a long queue in parts", async () => {
    const server = fakeServer();
    server.set(false);
    const store = await device(server.send);
    await store.edit(Array.from({ length: 250 }, (_, i) => ({ id: `r${i}`, tool: "calculator", kind: "entry", change: () => ({ i }) })));
    await store.sync();
    server.set(true);
    await store.sync();
    expect(server.rows.size).toBe(250);
    expect(store.status.pending).toBe(0);
  });
  it("forgets a signed-out member, except what was never sent", async () => {
    const server = fakeServer();
    const [sent, unsent] = [crypto.randomUUID(), crypto.randomUUID()];
    const first = await ToolStore.open(sent, server.send);
    await put(first, "a", { n: 1 }); await first.sync(); first.close();
    server.set(false);
    const second = await ToolStore.open(unsent, server.send);
    await put(second, "b", { n: 2 }); await second.sync(); second.close();
    await forgetToolStores();
    const names = (await indexedDB.databases()).map((database) => database.name);
    expect(names).not.toContain(`famora-tools-${sent}`);
    expect(names).toContain(`famora-tools-${unsent}`);
  });
});
