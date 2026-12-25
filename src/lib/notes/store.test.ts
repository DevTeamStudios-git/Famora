import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sameValue } from "@/lib/notes/merge";
import { asSecret, type LocalNote, type NoteFields, type NoteSyncRequest, type NoteSyncResponse, type RefusalReason, type RemoteNote } from "@/lib/notes/records";
import { NoteStore, forgetNoteStores } from "@/lib/notes/store";
import type { NoteOp } from "@/lib/notes/organise";
import { SyncFailure } from "@/lib/tools/store";
import { textDocument, documentText } from "@/lib/workspace";
import type { NoteNode } from "@/lib/notebook";
globalThis.IDBKeyRange = IDBKeyRange;

const ME = "11111111-1111-4111-8111-111111111111";
const fields = (body: string, more: Partial<NoteFields> = {}): NoteFields =>
  ({ title: "Note", content: textDocument(body) as NoteNode, sealed: null, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {}, ...more });

/** The rules of the real server that matter to a device; it is tested itself on Postgres. */
class Server {
  pages = new Map<string, RemoteNote>();
  refuse = new Map<string, RefusalReason>();
  offline = false;
  loseAnswer = false;
  requests: NoteSyncRequest[] = [];
  personal = true;
  ops: NoteOp[] = [];
  send = async (request: NoteSyncRequest): Promise<NoteSyncResponse> => {
    if (this.offline) throw new SyncFailure("offline");
    request = structuredClone(request);
    this.requests.push(request);
    const answer: NoteSyncResponse = { scopes: { personal: this.personal ? { canCreate: true } : null, family: { canCreate: true } }, members: [], accepted: [], refused: [], notes: [], gone: [], more: false, settled: [], failed: [], here: [], groups: [], me: "" };
    for (const { id, scope, base, fields: next } of request.changes) {
      const page = this.pages.get(id);
      const reason = this.refuse.get(id) ?? (page || !base ? undefined : "gone");
      if (reason) { answer.refused.push({ id, reason, message: "No." }); continue; }
      if (page && !sameValue(page.fields, next) && page.rev !== base) continue;
      if (!page || !sameValue(page.fields, next)) this.put(id, next, { scope });
      const { rev, stamp, updatedAt } = this.pages.get(id)!;
      request.known[id] = stamp;
      answer.accepted.push({ id, rev, stamp, updatedAt });
    }
    for (const op of request.ops ?? []) { this.ops.push(op); answer.settled.push(op.key); if (op.op === "erase") this.pages.delete(op.pageId); }
    answer.notes = [...this.pages.values()].filter((page) => request.known[page.id] !== page.stamp).map((page) => structuredClone(page));
    answer.gone = Object.keys(request.known).filter((id) => !this.pages.has(id));
    if (this.loseAnswer) { this.loseAnswer = false; throw new SyncFailure("offline"); }
    return answer;
  };
  put(id: string, next: NoteFields, more: Partial<RemoteNote> = {}) {
    const old = this.pages.get(id);
    const rev = (old?.rev ?? 0) + 1;
    const role = more.role ?? old?.role ?? "owner";
    this.pages.set(id, {
      scope: "personal", canDelete: true, readable: true, isShared: false, shares: [], comments: [], createdAt: "2026-01-01T00:00:00.000Z", ...old, ...more,
      id, rev, role, stamp: `${rev}.${role}`, updatedAt: `2026-01-01T00:00:${String(rev).padStart(2, "0")}.000Z`, fields: structuredClone(next),
    });
  }
}

let server: Server;
const device = async () => {
  globalThis.indexedDB = new IDBFactory();
  const store = await NoteStore.open(ME, server.send);
  await store.sync();
  return store;
};
const only = (store: NoteStore) => { expect(store.snapshot.notes).toHaveLength(1); return store.snapshot.notes[0]; };
const textOf = (note: LocalNote) => documentText(note.data.content);
const write = (store: NoteStore, id: string, body: string) => store.edit(id, ({ data }) => ({ ...data, content: textDocument(body) as NoteNode }));
const settle = async (store: NoteStore) => { await store.sync(); await store.sync(); };

describe("notes on a device", () => {
  beforeEach(() => { server = new Server(); });

  it("saves without a connection and sends it later", async () => {
    server.offline = true;
    const store = await device();
    const { id } = await store.create("personal", fields("a"));
    await write(store, id, "ab");
    await settle(store);
    expect(store.status).toMatchObject({ sync: "offline", pending: 1 });
    server.offline = false;
    await settle(store);
    expect(store.status).toMatchObject({ sync: "idle", pending: 0, problems: 0 });
    expect(documentText(server.pages.get(id)!.fields.content)).toBe("ab");
    expect(only(store)).toMatchObject({ base: null, sent: [], dirty: false });
  });

  it("joins what two devices wrote offline, on both of them", async () => {
    const one = await device();
    const { id } = await one.create("personal", fields("shop\ncall\nread"));
    await settle(one);
    const two = await device();
    server.offline = true;
    await write(one, id, "shop\ncall mum\nread");
    await write(two, id, "shop\ncall\nread\nsleep");
    await two.edit(id, ({ data }) => ({ ...data, tags: ["home"], isPinned: true }));
    server.offline = false;
    await settle(one); await settle(two); await settle(one);
    for (const store of [one, two]) {
      expect(textOf(only(store))).toBe("shop\ncall mum\nread\nsleep");
      expect(only(store)).toMatchObject({ conflicts: 0, dirty: false, data: { tags: ["home"], isPinned: true } });
    }
  });

  it("keeps both versions of one line and says so until it was seen", async () => {
    const one = await device();
    const { id } = await one.create("personal", fields("noon"));
    await settle(one);
    const two = await device();
    server.offline = true;
    await write(one, id, "one");
    await write(two, id, "two");
    server.offline = false;
    await settle(one); await settle(two); await settle(one);
    // Whoever came second joined them, and is told.
    expect(textOf(only(one)).split("\n").sort()).toEqual(["one", "two"]);
    expect(textOf(only(two))).toBe(textOf(only(one)));
    expect(only(one).conflicts + only(two).conflicts).toBe(1);
  });

  it("does not double a note when an answer gets lost", async () => {
    const store = await device();
    server.loseAnswer = true;
    const { id } = await store.create("personal", fields("a"));
    await vi.waitFor(() => expect(store.status.sync).toBe("offline"));
    await write(store, id, "a\nb");
    await settle(store);
    expect(textOf(only(store))).toBe("a\nb");
    expect(documentText(server.pages.get(id)!.fields.content)).toBe("a\nb");
    expect(only(store)).toMatchObject({ dirty: false, conflicts: 0 });
  });

  it("loses nothing typed during a whole row of lost answers", async () => {
    const store = await device();
    const { id } = await store.create("personal", fields("0"));
    for (let line = 1; line < 6; line++) {
      server.loseAnswer = true;
      await write(store, id, Array.from({ length: line + 1 }, (_, at) => at).join("\n"));
      await settle(store);
    }
    server.loseAnswer = false;
    await settle(store);
    expect(textOf(only(store))).toBe("0\n1\n2\n3\n4\n5");
    expect(documentText(server.pages.get(id)!.fields.content)).toBe("0\n1\n2\n3\n4\n5");
  });

  it("brings back a note that was thrown away elsewhere when it was edited here", async () => {
    const store = await device();
    const { id } = await store.create("personal", fields("a"));
    await settle(store);
    server.offline = true;
    await write(store, id, "a\nnew words");
    server.put(id, fields("a", { status: "TRASHED" }));
    server.offline = false;
    await settle(store);
    expect(server.pages.get(id)!.fields).toMatchObject({ status: "ACTIVE" });
    expect(textOf(only(store))).toBe("a\nnew words");
  });

  it("saves the words as an own note when a shared one was taken away", async () => {
    const id = crypto.randomUUID();
    server.put(id, fields("theirs"), { role: "editor" });
    const store = await device();
    server.offline = true;
    await write(store, id, "theirs\nmine");
    server.pages.delete(id);
    server.offline = false;
    await settle(store);
    const copy = only(store);
    expect(copy.id).not.toBe(id);
    expect(copy).toMatchObject({ rescued: true, dirty: false, role: "owner" });
    expect(textOf(copy)).toBe("theirs\nmine");
    expect(documentText(server.pages.get(copy.id)!.fields.content)).toBe("theirs\nmine");
  });

  it("does the same when only the right to edit was taken away", async () => {
    const id = crypto.randomUUID();
    server.put(id, fields("theirs"), { role: "editor" });
    const store = await device();
    await vi.waitFor(() => expect(only(store).role).toBe("editor"));
    server.put(id, fields("theirs"), { role: "viewer" });
    server.refuse.set(id, "denied");
    await write(store, id, "theirs\nmine");
    await settle(store);
    const bodies = Object.fromEntries(store.snapshot.notes.map((note) => [note.id === id ? "original" : "copy", textOf(note)]));
    expect(bodies).toEqual({ original: "theirs", copy: "theirs\nmine" });
  });

  it("keeps a note the server will not take, and the rest still syncs", async () => {
    const store = await device();
    const bad = await store.create("personal", fields("bad"));
    await settle(store);
    server.refuse.set(bad.id, "invalid");
    await write(store, bad.id, "worse");
    const good = await store.create("personal", fields("good"));
    await settle(store);
    const saved = (await store.get(bad.id))!;
    expect(saved).toMatchObject({ dirty: true, problem: "No." });
    expect(textOf(saved)).toBe("worse");
    expect(store.status).toMatchObject({ sync: "idle", problems: 1 });
    expect(server.pages.has(good.id)).toBe(true);
    server.refuse.clear();
    await store.retry(bad.id);
    await settle(store);
    expect(store.status).toMatchObject({ pending: 0, problems: 0 });
  });

  it("keeps waiting changes while a notebook is switched off", async () => {
    const store = await device();
    const { id } = await store.create("personal", fields("a"));
    await settle(store);
    server.offline = true;
    await write(store, id, "a\nb");
    server.offline = false;
    server.personal = false;
    server.refuse.set(id, "denied");
    server.pages.delete(id);
    await settle(store);
    expect(textOf(only(store))).toBe("a\nb");
    expect(only(store).id).toBe(id);
  });

  it("asks a slow change again when the note moved on meanwhile", async () => {
    const store = await device();
    const { id } = await store.create("personal", fields("a"));
    let asked = 0;
    await store.edit(id, async ({ data }) => {
      if (!asked++) await write(store, id, "a\nquick");
      return { ...data, content: textDocument(`${documentText(data.content)}\nslow`) as NoteNode };
    });
    expect(asked).toBeGreaterThan(1);
    expect(textOf(only(store))).toBe("a\nquick\nslow");
  });

  it("works in memory when the browser refuses to save, and says so", async () => {
    globalThis.indexedDB = { open: () => { throw new Error("no"); } } as unknown as IDBFactory;
    const store = await NoteStore.open(ME, server.send);
    const { id } = await store.create("personal", fields("a"));
    await settle(store);
    expect(store.status).toMatchObject({ onDevice: false, pending: 0 });
    expect(server.pages.has(id)).toBe(true);
  });

  it("removes everything after signing out, except what was never sent", async () => {
    const store = await device();
    await store.create("personal", fields("sent"));
    await settle(store);
    server.offline = true;
    const waiting = await store.create("personal", fields("waiting"));
    await settle(store);
    store.close();
    await forgetNoteStores();
    const again = await NoteStore.open(ME, server.send);
    expect(again.snapshot.notes.map((note) => note.id)).toEqual([waiting.id]);
    server.offline = false;
    await settle(again);
    again.close();
    await forgetNoteStores();
    expect(await indexedDB.databases()).toEqual([]);
  });

  it("keeps a draft until it is dropped", async () => {
    const store = await device();
    const { id, data } = await store.create("personal", fields("a"));
    await settle(store);
    await store.setDraft(id, { opened: asSecret(data), now: { ...asSecret(data), title: "Typing" } });
    store.close();
    await forgetNoteStores();
    const again = await NoteStore.open(ME, server.send);
    expect(again.snapshot.drafts).toEqual(new Set([id]));
    expect(await again.getDraft(id)).toMatchObject({ now: { title: "Typing" } });
    await again.setDraft(id, null);
    expect(again.snapshot.drafts.size).toBe(0);
  });
});
