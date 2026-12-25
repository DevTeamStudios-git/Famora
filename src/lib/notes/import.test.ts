// Putting an old app's notes into the notebook: complete, repeatable, and never a locked note in the open.
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyImport, type ImportChoices } from "@/lib/notes/import";
import { unlockNote } from "@/lib/notes/locked";
import { planImport, type ImportWords } from "@/lib/notes/notepad-pro";
import { NoteStore } from "@/lib/notes/store";
import { plainText } from "@/lib/notes/text";
import { SyncFailure } from "@/lib/tools/store";
globalThis.IDBKeyRange = IDBKeyRange;

const ME = "11111111-1111-4111-8111-111111111111";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const words: ImportWords = { untitled: "Untitled", locked: "Locked note", versions: "Earlier versions", version: (title) => `${title} (earlier)`, part: (title, number) => `${title} (${number})` };
const data = (body = "milk and eggs") => ({
  "np-quick-notes": JSON.stringify([
    { id: "n_1", title: "Shopping", body, color: "nc-yellow", pinned: true, folderId: "f_1", labels: [], image: PNG, createdAt: 1700000000000, updatedAt: 1700000001000 },
    { id: "n_2", title: "Bank words", body: "the wizard sings", encrypted: true, pinHash: "7c9e", lockedBody: "the wizard sings", labels: [], createdAt: 1700000000000, updatedAt: 1700000001000 },
  ]),
  "np-quick-folders": JSON.stringify([{ id: "f_1", name: "Home", color: "#5c2b29" }]),
});
const choices: ImportChoices = { passphrase: null, lockedName: "Locked note", versions: true, prepare: async (bytes) => ({ mime: "image/png", bytes }) };
let store: NoteStore;
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  store = await NoteStore.open(ME, async () => { throw new SyncFailure("offline"); });
});
afterEach(() => store.close());

/** Every byte the browser keeps, as text. */
async function everything() {
  let all = "";
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((done, fail) => { const request = indexedDB.open(name!); request.onsuccess = () => done(request.result); request.onerror = () => fail(request.error); });
    for (const table of db.objectStoreNames) all += JSON.stringify(await new Promise((done, fail) => { const request = db.transaction(table).objectStore(table).getAll(); request.onsuccess = () => done(request.result); request.onerror = () => fail(request.error); }));
    db.close();
  }
  return all;
}

describe("adding imported notes", () => {
  it("brings the words, the folder, the pin and the picture", async () => {
    const plan = await planImport(data(), ME, words);
    const done = await applyImport(store, plan, choices);
    expect(done).toMatchObject({ added: 1, leftLocked: 1, lostPictures: 0, failed: [] });
    const [note] = store.snapshot.notes;
    expect(plainText(note.data.content)).toContain("milk and eggs");
    expect(note.data).toMatchObject({ title: "Shopping", isPinned: true, kind: "quick" });
    const folder = store.snapshot.ops.find((op) => op.op === "group" && op.kind === "folder" && op.name === "Home");
    expect(folder).toBeDefined();
    expect(note.data.props.folder).toBe((folder as { id: string }).id);
    const media = JSON.stringify(note.data.content).match(/"media":"([^"]+)"/)![1];
    expect((await store.getMedia(note.id, media))!.bytes.length).toBeGreaterThan(50);
  });
  it("can be repeated without doubling anything, also after a note was edited in Famora", async () => {
    await applyImport(store, await planImport(data(), ME, words), choices);
    const [note] = store.snapshot.notes;
    await store.edit(note.id, ({ data: now }) => ({ ...now, title: "Mine now" }));
    expect(await applyImport(store, await planImport(data(), ME, words), choices)).toMatchObject({ added: 0, same: 1 });
    expect(store.snapshot.notes.map((one) => one.data.title)).toEqual(["Mine now"]);
    expect(store.snapshot.ops.filter((op) => op.op === "group" && op.name === "Home")).toHaveLength(1);
  });
  it("adds a changed old note as a second copy, once", async () => {
    await applyImport(store, await planImport(data(), ME, words), choices);
    const changed = await planImport(data("milk, eggs and bread"), ME, words);
    expect(await applyImport(store, changed, choices)).toMatchObject({ added: 1, copies: 1 });
    expect(await applyImport(store, changed, choices)).toMatchObject({ added: 0, copies: 0 });
    expect(store.snapshot.notes).toHaveLength(2);
  });
  it("never writes a locked note readable, and adds it later when a passphrase is given", async () => {
    await applyImport(store, await planImport(data(), ME, words), choices);
    expect(await everything()).not.toContain("wizard");
    expect(await applyImport(store, await planImport(data(), ME, words), { ...choices, passphrase: "correct horse battery" })).toMatchObject({ added: 1, same: 1, leftLocked: 0 });
    const all = await everything();
    expect(all).not.toContain("wizard");
    expect(all).not.toContain("Bank words");
    expect(all).not.toContain("7c9e");
    const locked = store.snapshot.notes.find((one) => one.data.sealed)!;
    expect(locked.data.title).toBe("Locked note");
    const { secret } = await unlockNote(store, locked.id, "correct horse battery");
    expect(secret.title).toBe("Bank words");
    expect(plainText(secret.content)).toContain("the wizard sings");
  }, 20_000);
  it("keeps the note when one of its pictures is damaged", async () => {
    const done = await applyImport(store, await planImport(data(), ME, words), { ...choices, prepare: async () => { throw new Error("bad"); } });
    expect(done).toMatchObject({ added: 1, lostPictures: 1 });
    expect(JSON.stringify(store.snapshot.notes[0].data.content)).not.toContain("media");
  });
});
