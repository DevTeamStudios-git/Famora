// @vitest-environment node
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { editNote, newNote, receiveNote, type NoteFields, type RemoteNote } from "@/lib/notes/records";
import { KeyRing, SEAL_ROUNDS, WrongPassphrase, deriveNoteKey, openSealed, sealNote, sealedSchema, type NoteSecret } from "@/lib/notes/seal";
import { lockNote, removeLock, saveNoteEdit, unlockNote } from "@/lib/notes/locked";
import { NoteStore } from "@/lib/notes/store";
import { SyncFailure } from "@/lib/tools/store";
import { documentText, textDocument } from "@/lib/workspace";
import type { NoteNode } from "@/lib/notebook";
globalThis.IDBKeyRange = IDBKeyRange;

const PASS = "correct horse battery";
const ID = "33333333-3333-4333-8333-333333333333";
const now = "2026-01-01T00:00:00.000Z";
const secret = (body: string, title = "Bank"): NoteSecret => ({ title, tags: ["money"], content: textDocument(body) as NoteNode });
const locked = async (body: string, key: Awaited<ReturnType<typeof deriveNoteKey>>): Promise<NoteFields> =>
  ({ title: "Locked note", content: null, tags: [], sealed: await sealNote(key, ID, secret(body)), status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {} });

describe("a lock", () => {
  it("gives back exactly what was locked, and only with the passphrase", async () => {
    const key = await deriveNoteKey(PASS);
    const sealed = await sealNote(key, ID, secret("pin 1234"));
    expect(sealedSchema.parse(sealed)).toEqual(sealed);
    expect(sealed.rounds).toBe(SEAL_ROUNDS);
    expect(await openSealed(await deriveNoteKey(PASS, sealed), ID, sealed)).toEqual(secret("pin 1234"));
    await expect(new KeyRing().open(ID, sealed, "correct horse batterY")).rejects.toThrow(WrongPassphrase);
    await expect(crypto.subtle.exportKey("raw", key.key)).rejects.toThrow();
  });
  it("cannot be changed or passed off as another note", async () => {
    const key = await deriveNoteKey(PASS);
    const sealed = await sealNote(key, ID, secret("x"));
    await expect(openSealed(key, "44444444-4444-4444-8444-444444444444", sealed)).rejects.toThrow(WrongPassphrase);
    const data = (sealed.data[0] === "A" ? "B" : "A") + sealed.data.slice(1);
    await expect(openSealed(key, ID, { ...sealed, data })).rejects.toThrow(WrongPassphrase);
  });
  it("never encrypts twice alike and hides small differences in length", async () => {
    const key = await deriveNoteKey(PASS);
    const [a, b, c] = await Promise.all([sealNote(key, ID, secret("x")), sealNote(key, ID, secret("x")), sealNote(key, ID, secret("xyz"))]);
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
    expect(a.data.length).toBe(c.data.length);
  });
});

/** A note on this device with an own edit, while `remote` waits on the server. */
async function meeting(base: NoteFields, local: NoteFields, remote: NoteFields) {
  globalThis.indexedDB = new IDBFactory();
  const page: RemoteNote = { id: ID, scope: "personal", rev: 2, stamp: "2", role: "owner", canDelete: true, readable: true, isShared: false, shares: [], createdAt: now, updatedAt: now, comments: [], fields: remote };
  const store = await NoteStore.open("u", async () => { throw new SyncFailure("offline"); });
  const note = receiveNote(editNote({ ...newNote(ID, "personal", base, now), rev: 1, dirty: false }, local, now), page);
  const created = await store.create("personal", base);
  await store["backend"].run("readwrite", async ({ notes }) => { notes.delete(created.id); notes.put(ID, note); });
  return store;
}
describe("a locked note that changed twice", () => {
  it("waits for the passphrase and then keeps both edits", async () => {
    const key = await deriveNoteKey(PASS);
    const store = await meeting(await locked("a\nb", key), await locked("a1\nb", key), await locked("a\nb\nc", key));
    expect((await store.get(ID))!.blocked).not.toBeNull();
    const before = await store.get(ID);
    await expect(unlockNote(store, ID, "something else")).rejects.toThrow(WrongPassphrase);
    expect(await store.get(ID)).toEqual(before);
    const { secret: open } = await unlockNote(store, ID, PASS);
    expect(documentText(open.content)).toBe("a1\nb\nc");
    const after = (await store.get(ID))!;
    expect(after).toMatchObject({ blocked: null, rev: 2, dirty: true, data: { content: null, tags: [] } });
    expect((await openSealed(key, ID, after.data.sealed!)).content).toEqual(open.content);
  });
  it("joins readable words with a note that was locked meanwhile, and stays locked", async () => {
    const key = await deriveNoteKey(PASS);
    const plain = (body: string): NoteFields => ({ title: "Bank", content: textDocument(body) as NoteNode, sealed: null, tags: ["money"], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {} });
    const store = await meeting(plain("a"), plain("a\nmine"), await locked("a", key));
    await unlockNote(store, ID, PASS);
    const after = (await store.get(ID))!;
    expect(JSON.stringify(after)).not.toMatch(/mine|Bank|money/);
    expect(documentText((await openSealed(key, ID, after.data.sealed!)).content)).toBe("a\nmine");
  });
});

describe("locking a note", () => {
  it("encrypts earlier versions first and leaves nothing readable on the device", async () => {
    globalThis.indexedDB = new IDBFactory();
    const steps: string[] = [];
    let stored: NoteFields | null = null;
    let rev = 0;
    const store = await NoteStore.open("u", async ({ changes }) => {
      for (const change of changes) { stored = structuredClone(change.fields); rev++; steps.push(stored.sealed ? "locked" : "saved"); }
      return { scopes: { personal: { canCreate: true }, family: null }, members: [], refused: [], notes: [], gone: [], more: false, settled: [], failed: [], here: [], groups: [], me: "", accepted: changes.map(({ id }) => ({ id, rev, stamp: String(rev), updatedAt: now })) };
    });
    const { id } = await store.create("personal", { title: "Bank", content: textDocument("pin 1234") as NoteNode, sealed: null, tags: ["money"], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {} });
    await store.sync();
    let old: { id: string; content: unknown }[] = [{ id: crypto.randomUUID(), content: textDocument("pin 0000") }];
    expect(await lockNote(store, id, PASS, "Locked note", { readable: async () => old, seal: async (_, versions) => { steps.push("versions"); expect(JSON.stringify(versions)).not.toContain("pin"); old = []; }, comments: async () => {}, media: async () => [] })).toBe(true);
    expect(steps).toEqual(["saved", "versions", "locked"]);
    const everything = await store["backend"].run("readonly", async ({ notes, drafts, meta }) => JSON.stringify([await notes.all(), await drafts.all(), await meta.all()]));
    for (const place of [everything, JSON.stringify(stored), JSON.stringify(store.snapshot)]) expect(place).not.toMatch(/pin|1234|Bank|money/);

    const { keys, secret: open } = await unlockNote(store, id, PASS);
    expect(open).toEqual(secret("pin 1234"));
    await saveNoteEdit(store, id, open, { ...open, content: textDocument("pin 5678") as NoteNode }, keys);
    expect(JSON.stringify(await store.get(id))).not.toContain("5678");
    await expect(saveNoteEdit(store, id, open, open)).rejects.toThrow("locked on another device");
    await removeLock(store, id, keys, { comments: async () => {}, media: async () => [] });
    expect((await store.get(id))!.data).toMatchObject({ title: "Bank", tags: ["money"], sealed: null, content: textDocument("pin 5678") });
  });
  it("needs a connection", async () => {
    globalThis.indexedDB = new IDBFactory();
    const store = await NoteStore.open("u", async () => { throw new SyncFailure("offline"); });
    const { id } = await store.create("personal", { title: "x", content: textDocument("y") as NoteNode, sealed: null, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {} });
    await expect(lockNote(store, id, PASS, "Locked", { readable: async () => [], seal: async () => {}, comments: async () => {}, media: async () => [] })).rejects.toThrow("connection");
  });
});
