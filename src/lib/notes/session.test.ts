// An open note: autosave, drafts, and changes that arrive while typing.
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteStore } from "@/lib/notes/store";
import { NoteSession, readDraftKey, type SessionOptions } from "@/lib/notes/session";
import { asSecret, type LocalNote } from "@/lib/notes/records";
import { KeyRing, deriveNoteKey, sealNote } from "@/lib/notes/seal";
import { plainText } from "@/lib/notes/text";
import { SyncFailure } from "@/lib/tools/store";
import { textDocument } from "@/lib/workspace";
import type { NoteNode } from "@/lib/notebook";
globalThis.IDBKeyRange = IDBKeyRange;

const ME = "11111111-1111-4111-8111-111111111111";
const auto: SessionOptions = { autosave: true, untitled: "Untitled" };
const manual: SessionOptions = { autosave: false, untitled: "Untitled" };
const doc = (text: string) => textDocument(text) as NoteNode;
let store: NoteStore;
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  store = await NoteStore.open(ME, async () => { throw new SyncFailure("offline"); });
});
afterEach(() => store.close());
const make = (text: string, title = "T") => store.create("personal", { title, content: doc(text), sealed: null, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {} });
const open = async (note: LocalNote, options = auto) => NoteSession.open(store, (await store.get(note.id))!, asSecret(note.data), undefined, options);
const saved = async (id: string) => plainText((await store.get(id))!.data.content);
/** Another tab or device changes the note. */
const elsewhere = (id: string, text: string) => store.edit(id, ({ data }) => ({ ...data, content: doc(text) }));

describe("an open note", () => {
  it("saves by itself, and a new note only once something is written", async () => {
    const session = NoteSession.fresh(store, { scope: "personal", kind: "quick", props: { color: "red" } }, auto);
    await session.close();
    expect(store.snapshot.notes).toEqual([]);
    const second = NoteSession.fresh(store, { scope: "personal", kind: "quick", props: { color: "red" } }, auto);
    second.write(() => doc("milk"));
    await vi.waitFor(async () => expect(await saved(second.id)).toBe("milk"), { timeout: 4000 });
    expect((await store.get(second.id))!.data).toMatchObject({ title: "Untitled", kind: "quick", props: { color: "red" } });
    await vi.waitFor(() => expect([...store.snapshot.drafts]).toEqual([]));
    expect(second.state.unsaved).toBe(false);
    await second.close();
  });
  it("saves on the way out without waiting for its timer", async () => {
    const note = await make("a");
    const session = await open(note);
    session.write(() => doc("b"));
    await session.close();
    expect(await saved(note.id)).toBe("b");
  });
  it("saves what a closed page left behind without another key being pressed", async () => {
    const note = await make("a");
    const session = await open(note, manual);
    session.write(() => doc("b"));
    await session.close();
    const again = await open(note, auto);
    await vi.waitFor(async () => expect(await saved(note.id)).toBe("b"), { timeout: 4000 });
    expect(again.state.unsaved).toBe(false);
    await again.close();
    // The same when saving is turned on while the note is open.
    const third = await open((await store.get(note.id))!, manual);
    third.write(() => doc("c"));
    third.setOptions(auto);
    await vi.waitFor(async () => expect(await saved(note.id)).toBe("c"), { timeout: 4000 });
    await third.close();
  });
  it("keeps the last key pressed when the page closes before anything else can finish", async () => {
    const note = await make("a");
    const session = await open(note, manual);
    session.write(() => doc("b"));
    // The browser stops the page here: nothing asynchronous of it happens any more.
    vi.spyOn(session, "keep").mockReturnValue(new Promise(() => {}));
    session.leave();
    store.close();
    store = await NoteStore.open(ME, async () => { throw new SyncFailure("offline"); });
    expect(Object.keys(localStorage)).toEqual([]);
    const again = await open(note, manual);
    expect(plainText(again.getContent())).toBe("b");
    await again.discard();
  });
  it("leaves no draft behind when closing right after saving", async () => {
    const note = await make("a");
    const session = await open(note, manual);
    session.write(() => doc("b"));
    void session.save();
    await session.close();
    expect(await saved(note.id)).toBe("b");
    expect([...store.snapshot.drafts]).toEqual([]);
  });
  it("keeps typing that never pauses", async () => {
    const note = await make("a");
    const session = await open(note, manual);
    for (let at = 0; at < 12; at++) { session.write(() => doc(`b${at}`)); await new Promise((next) => setTimeout(next, 100)); }
    expect([...store.snapshot.drafts]).toEqual([note.id]);
    await session.discard();
  });
  it("never writes a locked note down readable when the page closes", async () => {
    const key = await deriveNoteKey("correct horse battery");
    const id = crypto.randomUUID();
    const secret = { title: "wizard", tags: [], content: doc("wizard") };
    const note = await store.create("personal", { title: "Locked", content: null, sealed: await sealNote(key, id, secret), tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "quick", props: {} }, { id });
    const ring = new KeyRing();
    await ring.open(id, note.data.sealed!, "correct horse battery");
    const session = await NoteSession.open(store, note, secret, ring, manual);
    session.write(() => doc("wizard two"));
    const wrote = vi.spyOn(Storage.prototype, "setItem");
    session.leave();
    expect(wrote).not.toHaveBeenCalled();
    wrote.mockRestore();
    await session.discard();
  }, 20_000);
  it("can be written in as soon as its owner allows it", async () => {
    const note = await make("a");
    await store.replace(note.id, async (now) => ({ ...now, role: "viewer" }));
    const session = await open(note);
    expect(session.canEdit).toBe(false);
    const told = vi.fn();
    session.subscribe(told);
    await store.replace(note.id, async (now) => ({ ...now, role: "editor" }));
    await vi.waitFor(() => expect(told).toHaveBeenCalled());
    expect(session.canEdit).toBe(true);
    await session.close();
  });
  it("with saving off changes the note only when asked, and keeps what was typed", async () => {
    const note = await make("a");
    const session = await open(note, manual);
    session.write(() => doc("b"));
    await session.close();
    expect(await saved(note.id)).toBe("a");
    expect([...store.snapshot.drafts]).toEqual([note.id]);
    const again = await open(note, manual);
    expect(again.state.restored).toBe(true);
    expect(plainText(again.getContent())).toBe("b");
    expect(await again.save()).toBe(true);
    expect(await saved(note.id)).toBe("b");
    expect([...store.snapshot.drafts]).toEqual([]);
    await again.close();
  });
  it("can throw away what was typed", async () => {
    const note = await make("a");
    const session = await open(note, manual);
    session.write(() => doc("b"));
    session.setTitle("other");
    await session.keep();
    await session.discard();
    expect(plainText(session.getContent())).toBe("a");
    expect(session.state).toMatchObject({ title: "T", unsaved: false });
    expect([...store.snapshot.drafts]).toEqual([]);
    await session.close();
  });
  it("joins a change from elsewhere with what is being typed", async () => {
    const note = await make("one\ntwo\nthree");
    const session = await open(note);
    session.write(() => doc("ONE\ntwo\nthree"));
    await elsewhere(note.id, "one\ntwo\nTHREE");
    await vi.waitFor(() => expect(plainText(session.getContent())).toBe("ONE\ntwo\nTHREE"));
    expect(session.state.shown).toBe(1);
    await session.close();
    expect(await saved(note.id)).toBe("ONE\ntwo\nTHREE");
  });
  it("shows a change from elsewhere when nothing is being typed", async () => {
    const note = await make("one");
    const session = await open(note);
    await elsewhere(note.id, "two");
    await vi.waitFor(() => expect(plainText(session.getContent())).toBe("two"));
    expect(session.state.unsaved).toBe(false);
    await session.close();
  });
  it("keeps words that cannot be saved, and says why", async () => {
    const note = await make("a");
    const session = await open(note);
    session.write(() => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(200_001) }] }] }));
    expect(await session.save()).toBe(false);
    expect(session.state.problem).toBe("Notes can contain up to 200,000 characters.");
    await session.close();
    expect(await saved(note.id)).toBe("a");
    expect(plainText(((await store.getDraft(note.id))!.now as { content: NoteNode }).content)).toHaveLength(200_001);
  });
  it("does not save an emptied title", async () => {
    const note = await make("a", "Name");
    const session = await open(note);
    session.setTitle("  ");
    await session.save();
    expect((await store.get(note.id))!.data.title).toBe("Name");
    expect(session.state.title).toBe("  ");
    await session.close();
  });
  it("leaves nothing readable of a locked note on the device", async () => {
    const id = crypto.randomUUID();
    const sealed = await sealNote(await deriveNoteKey("a long passphrase"), id, { title: "T", tags: [], content: doc("secret plan") });
    const note = await store.create("personal", { title: "Locked", content: null, sealed, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {} }, { id });
    const keys = new KeyRing();
    const secret = await keys.open(note.id, sealed, "a long passphrase");
    const session = await NoteSession.open(store, (await store.get(note.id))!, secret, keys, manual);
    session.write(() => doc("secret plan two"));
    await session.keep();
    expect(JSON.stringify(await store.getDraft(note.id))).not.toContain("secret");
    await session.save();
    const now = (await store.get(note.id))!;
    expect(JSON.stringify(now)).not.toContain("secret");
    expect(plainText((await keys.open(note.id, now.data.sealed!)).content)).toBe("secret plan two");
    await session.close();
  });
  it("closes the text when the note gets locked elsewhere", async () => {
    const note = await make("a");
    const session = await open(note);
    const sealed = await sealNote(await deriveNoteKey("a long passphrase"), note.id, asSecret(note.data));
    await store.edit(note.id, ({ data }) => ({ ...data, title: "Locked", content: null, sealed }));
    await vi.waitFor(() => expect(session.state.shut).toBe(true));
    expect(session.canEdit).toBe(false);
    await session.close();
  });
  it("goes on with a new note that was not saved", async () => {
    const session = NoteSession.fresh(store, { scope: "family", kind: "document" }, manual);
    session.write(() => doc("half"));
    await session.close();
    const [key] = store.snapshot.drafts;
    expect(readDraftKey(key)).toEqual({ scope: "family", kind: "document", id: session.id });
    expect(readDraftKey("new:personal")).toEqual({ scope: "personal", kind: "document", id: null });
    expect(readDraftKey(session.id)).toBeNull();
    const again = (await NoteSession.draft(store, key, manual))!;
    expect(plainText(again.getContent())).toBe("half");
    await again.save();
    expect(await saved(session.id)).toBe("half");
    expect([...store.snapshot.drafts]).toEqual([]);
    await again.close();
  });
});
