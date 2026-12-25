// Notes on a real Postgres: who may do what, and two devices that sync through
// the real server code. Needs NOTES_TEST_DATABASE_URL, a throwaway database
// with the Prisma migrations. Skipped without it, because the project's .env
// points at the live database.
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { NoteChange, NoteFields, NoteRole, NoteSyncResponse } from "@/lib/notes/records";
import type { InternalRole } from "@/lib/authorization/roles";
import type { NoteNode } from "@/lib/notebook";
import { textDocument, documentText } from "@/lib/workspace";
import { lockNote, removeLock, unlockNote } from "@/lib/notes/locked";
import { NoteStore } from "@/lib/notes/store";
import { SyncFailure } from "@/lib/tools/store";
globalThis.IDBKeyRange = IDBKeyRange;

const url = process.env.NOTES_TEST_DATABASE_URL;
if (url) vi.stubEnv("DATABASE_URL", url);
const current = vi.hoisted(() => ({ access: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ getAccessState: async () => current.access }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: () => {} }));

const doc = (body: string) => textDocument(body) as NoteNode;
const fields = (body: string, more: Partial<NoteFields> = {}): NoteFields =>
  ({ title: "Note", content: doc(body), sealed: null, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {}, ...more });
const PASS = "correct horse battery";

describe.skipIf(!url)("the notebook on Postgres", () => {
  let prisma: typeof import("@/lib/prisma/client").prisma;
  let syncNotes: typeof import("@/server/notes/sync").syncNotes;
  let actions: typeof import("@/server/actions/notebook-workspace");
  let android: typeof import("@/server/actions/workspace") & typeof import("@/server/queries/workspace") & typeof import("@/server/actions/notebook");
  type Person = { userId: string; memberId: string; familyId: string; grants: Record<string, boolean>; internalRole: InternalRole };
  const users: string[] = [];
  const families: string[] = [];
  let owner: Person, editor: Person, viewer: Person, commenter: Person, stranger: Person, outsider: Person;

  const as = (who: Person) => {
    current.access = {
      status: "authorized", user: { id: who.userId, email: `${who.userId}@example.test` }, familyId: who.familyId, memberId: who.memberId, internalRole: who.internalRole, displayRole: "MEMBER",
      membership: { ...who, membershipActive: true },
    };
  };
  const sync = async (who: Person, changes: Partial<NoteChange>[] = [], known: Record<string, string> = {}) => {
    as(who);
    return syncNotes({ changes: changes.map((change) => ({ scope: "personal", base: 0, ...change })), known });
  };
  const make = async (who: Person, body = "text", more: Partial<NoteFields> = {}, scope: "personal" | "family" = "personal") => {
    const id = randomUUID();
    const { accepted, refused } = await sync(who, [{ id, scope, fields: fields(body, more) }]);
    expect(refused).toEqual([]);
    return { id, rev: accepted[0].rev };
  };
  const share = async (id: string, to: Person, role: Exclude<NoteRole, "owner"> | null) => { as(owner); return actions.shareNote({ id, memberId: to.memberId, role }); };
  const row = (id: string) => prisma.notebookPage.findUniqueOrThrow({ where: { id }, include: { tags: true, versions: { orderBy: { createdAt: "asc" } }, shares: true } });
  const revOf = async (id: string) => (await row(id)).rev;
  const textIn = async (id: string) => documentText((await row(id)).content);
  /** Every place in the database a note's words could be. */
  const everywhere = async () => {
    const found: string[] = [];
    for (const table of ["notebooks", "notebook_pages", "notebook_page_versions", "page_tags", "shared_page_grants", "notebook_groups", "notebook_comments", "notebook_presence", "notifications", "tool_records"])
      found.push(JSON.stringify(await prisma.$queryRawUnsafe(`SELECT to_jsonb(t) AS row FROM "${table}" t`)));
    return found.join("\n");
  };

  beforeAll(async () => {
    ({ prisma } = await import("@/lib/prisma/client"));
    ({ syncNotes } = await import("@/server/notes/sync"));
    actions = await import("@/server/actions/notebook-workspace");
    android = { ...(await import("@/server/actions/workspace")), ...(await import("@/server/queries/workspace")), ...(await import("@/server/actions/notebook")) };
    const family = async () => { const id = randomUUID(); families.push(id); await prisma.family.create({ data: { id, name: "Notes test" } }); return id; };
    const person = async (familyId: string): Promise<Person> => {
      const [userId, memberId] = [randomUUID(), randomUUID()];
      users.push(userId);
      await prisma.user.create({ data: { id: userId, email: `${userId}@example.test`, displayName: "Test" } });
      await prisma.familyMember.create({ data: { id: memberId, familyId, userId, internalRole: "MEMBER", displayRole: "MEMBER", status: "ACTIVE" } });
      return { userId, memberId, familyId, grants: {}, internalRole: "MEMBER" };
    };
    const home = await family();
    owner = await person(home); editor = await person(home); viewer = await person(home); commenter = await person(home); stranger = await person(home);
    outsider = await person(await family());
  });
  afterAll(async () => {
    await prisma?.family.deleteMany({ where: { id: { in: families } } });
    await prisma?.user.deleteMany({ where: { id: { in: users } } });
    await prisma?.$disconnect();
  });

  describe("roles", () => {
    it("shows a note to its owner and those it is shared with, and to nobody else", async () => {
      const { id } = await make(owner, "private words");
      await share(id, viewer, "viewer");
      await share(id, commenter, "commenter");
      await share(id, editor, "editor");
      const roles: Record<string, NoteRole | undefined> = {};
      for (const [name, who] of Object.entries({ owner, editor, commenter, viewer, stranger, outsider })) {
        const answer = await sync(who);
        roles[name] = answer.notes.find((note) => note.id === id)?.role;
        if (!roles[name]) expect(JSON.stringify(answer)).not.toContain(id);
        if (name !== "owner") expect(answer.notes.find((note) => note.id === id)?.shares ?? []).toEqual([]);
      }
      expect(roles).toEqual({ owner: "owner", editor: "editor", commenter: "commenter", viewer: "viewer", stranger: undefined, outsider: undefined });
    });
    it("lets only owner and editor write", async () => {
      const { id } = await make(owner, "start");
      for (const [who, role] of [[viewer, "viewer"], [commenter, "commenter"], [editor, "editor"]] as const) await share(id, who, role);
      for (const who of [viewer, commenter]) {
        const answer = await sync(who, [{ id, base: await revOf(id), fields: fields("changed") }]);
        expect(answer).toMatchObject({ accepted: [], refused: [{ id, reason: "denied" }] });
        expect(answer.notes.find((note) => note.id === id)?.fields.content).toEqual(doc("start"));
      }
      expect((await sync(editor, [{ id, base: await revOf(id), fields: fields("edited") }])).accepted).toHaveLength(1);
      expect(await textIn(id)).toBe("edited");
      for (const change of [{ status: "TRASHED" }, { status: "ARCHIVED" }, { isPinned: true }] as const)
        expect((await sync(editor, [{ id, base: await revOf(id), fields: fields("edited", change) }])).refused).toMatchObject([{ reason: "denied" }]);
    });
    it("answers the same for a stranger's note as for one that does not exist", async () => {
      const { id } = await make(owner, "secret");
      const before = await row(id);
      const missing = randomUUID();
      const strip = ({ refused, accepted }: NoteSyncResponse, own: string) => JSON.stringify({ refused, accepted }).replaceAll(own, "ID");
      for (const who of [stranger, outsider]) {
        for (const base of [1, before.rev, 5])
          expect(strip(await sync(who, [{ id, base, fields: fields("mine") }]), id)).toBe(strip(await sync(who, [{ id: missing, base, fields: fields("mine") }]), missing));
        expect((await sync(who, [{ id, base: 0, fields: fields("mine") }])).refused).toMatchObject([{ reason: "gone" }]);
        // Asking about it as if it were known gives nothing away either.
        const { notes, gone } = await sync(who, [], { [id]: "1.owner", [missing]: "1.owner" });
        expect(notes).toEqual([]);
        expect(gone.sort()).toEqual([id, missing].sort());
        as(who);
        for (const call of [() => actions.getNoteHistory("personal", id), () => actions.getNoteHistory("family", id), () => actions.readableVersions(id), () => actions.shareNote({ id, memberId: who.memberId, role: "editor" }), () => actions.sealVersions(id, [])])
          expect((await call()).error).toBeTruthy();
      }
      expect(await row(id)).toEqual(before);
    });
    it("stops at once when sharing ends", async () => {
      const { id } = await make(owner, "x");
      await share(id, editor, "editor");
      const stamp = (await sync(editor)).notes.find((note) => note.id === id)!.stamp;
      await share(id, editor, null);
      const answer = await sync(editor, [{ id, base: await revOf(id), fields: fields("late") }], { [id]: stamp });
      expect(answer).toMatchObject({ refused: [{ id, reason: "gone" }], gone: [id] });
      expect(await textIn(id)).toBe("x");
    });
    it("tells a device when only the role changed", async () => {
      const { id } = await make(owner, "x");
      await share(id, editor, "editor");
      const { stamp } = (await sync(editor)).notes.find((note) => note.id === id)!;
      await share(id, editor, "viewer");
      expect((await sync(editor, [], { [id]: stamp })).notes.find((note) => note.id === id)?.role).toBe("viewer");
    });
    it("shares only with active members of the same family, and only by the owner", async () => {
      const { id } = await make(owner, "x");
      expect((await share(id, outsider, "viewer")).error).toBeTruthy();
      expect((await share(id, owner, "viewer")).error).toBeTruthy();
      await share(id, editor, "editor");
      as(editor);
      expect((await actions.shareNote({ id, memberId: stranger.memberId, role: "viewer" })).error).toBeTruthy();
      as(owner);
      expect((await actions.shareNote({ id, memberId: stranger.memberId, role: "owner" as never })).error).toBeTruthy();
      expect((await row(id)).shares).toHaveLength(1);
    });
    it("shows a shared note's history to those who edit it, not to those who read it", async () => {
      const { id } = await make(owner, "before sharing");
      await sync(owner, [{ id, base: await revOf(id), fields: fields("after") }]);
      await share(id, viewer, "viewer"); await share(id, editor, "editor");
      as(viewer);
      expect((await actions.getNoteHistory("personal", id)).error).toBeTruthy();
      as(editor);
      expect((await actions.getNoteHistory("personal", id)).data).toHaveLength(1);
    });
    it("follows the family's permissions for the family notebook", async () => {
      const { id } = await make(owner, "ours", {}, "family");
      const reader = { ...stranger, grants: { "notebook.family_update": false, "notebook.family_create": false } };
      expect((await sync(reader)).notes.find((note) => note.id === id)).toMatchObject({ role: "viewer", canDelete: false });
      expect((await sync(reader, [{ id, scope: "family", base: 1, fields: fields("no") }])).refused).toMatchObject([{ reason: "denied" }]);
      expect((await sync(reader, [{ id: randomUUID(), scope: "family", fields: fields("no") }])).refused).toMatchObject([{ reason: "denied" }]);
      expect((await sync(editor, [{ id, scope: "family", base: 1, fields: fields("ours", { status: "TRASHED" }) }])).refused).toMatchObject([{ reason: "denied" }]);
      const shut = { ...stranger, grants: { "notebook.family_read": false } };
      expect((await sync(shut)).scopes.family).toBeNull();
      expect((await sync(shut)).notes.some((note) => note.scope === "family")).toBe(false);
      expect((await sync(outsider)).notes.some((note) => note.id === id)).toBe(false);
      // Naming the other notebook does not open a side door.
      expect((await sync(outsider, [{ id, scope: "personal", base: 1, fields: fields("no") }])).refused).toMatchObject([{ reason: "gone" }]);
    });
    it("refuses everything while the notebook is switched off", async () => {
      await prisma.familyFeature.create({ data: { familyId: outsider.familyId, key: "notebook", enabled: false } });
      expect(await sync(outsider, [{ id: randomUUID(), fields: fields("x") }])).toMatchObject({ scopes: { personal: null, family: null }, notes: [], refused: [{ reason: "denied" }] });
      await prisma.familyFeature.deleteMany({ where: { familyId: outsider.familyId } });
    });
  });

  describe("what the server takes", () => {
    it("refuses unknown content, wrong types and too much, one note at a time", async () => {
      const bad = (change: unknown) => ({ id: randomUUID(), fields: { ...fields("x"), ...(change as object) } });
      const good = randomUUID();
      const big = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(200_001) }] }] };
      const { accepted, refused } = await sync(owner, [
        bad({ content: { type: "doc", content: [{ type: "image", attrs: { src: "x" } }] } }), bad({ content: big }), bad({ title: "" }), bad({ title: 5 }), bad({ status: "DELETED" }),
        bad({ isPinned: "yes" }), bad({ ownerId: stranger.userId }), bad({ tags: Array(21).fill("x").map((tag, at) => tag + at) }), { id: good, fields: fields("a\u0000b \ud83d") },
      ]);
      expect(accepted.map((item) => item.id)).toEqual([good]);
      expect(refused).toHaveLength(8);
      expect(new Set(refused.map((item) => item.reason))).toEqual(new Set(["invalid"]));
      expect(await textIn(good)).toBe("ab \ufffd");
      await expect(sync(owner, [], { "not-an-id": "x" })).rejects.toThrow();
    });
    it("takes a repeated change once and never overwrites a newer note", async () => {
      const { id } = await make(owner, "one");
      const change = { id, base: 1, fields: fields("two") };
      const first = await sync(owner, [change]);
      const again = await sync(owner, [change]);
      expect(again.accepted[0].rev).toBe(first.accepted[0].rev);
      expect((await row(id)).versions).toHaveLength(1);
      const late = await sync(owner, [{ id, base: 1, fields: fields("three") }]);
      expect(late).toMatchObject({ accepted: [], refused: [] });
      expect(late.notes.find((note) => note.id === id)?.fields.content).toEqual(doc("two"));
      expect(await textIn(id)).toBe("two");
    });
    it("takes only one of two edits made at the same moment", async () => {
      const { id } = await make(owner, "start");
      const answers = await Promise.all(["a", "b", "c", "d"].map((body) => sync(owner, [{ id, base: 1, fields: fields(body) }])));
      expect(answers.filter((answer) => answer.accepted.length)).toHaveLength(1);
      expect((await row(id)).versions.map((version) => documentText(version.content))).toEqual(["start"]);
    });
    it("leaves a note alone that it cannot read in full", async () => {
      const { id } = await make(owner, "x");
      const future = { type: "doc", content: [{ type: "table2030", content: [{ type: "text", text: "cell" }] }] };
      await prisma.notebookPage.update({ where: { id }, data: { content: future } });
      const note = (await sync(owner)).notes.find((item) => item.id === id)!;
      expect(note.readable).toBe(false);
      expect((await sync(owner, [{ id, base: note.rev, fields: { ...note.fields, content: doc("oops") } }])).refused).toMatchObject([{ reason: "invalid" }]);
      expect((await sync(owner, [{ id, base: note.rev, fields: { ...note.fields, isPinned: true } }])).accepted).toHaveLength(1);
      expect((await row(id)).content).toEqual(future);
    });
  });

  /** A browser of its own for this member, on the real server code. */
  const device = async (who: Person) => {
    globalThis.indexedDB = new IDBFactory();
    const line = { up: true };
    const store = await NoteStore.open(who.userId, async (request) => {
      if (!line.up) throw new SyncFailure("offline");
      as(who);
      return syncNotes(JSON.parse(JSON.stringify(request)));
    });
    await store.sync();
    return { store, line };
  };
  const versionsOf = (who: Person) => ({
    readable: async (id: string) => { as(who); return (await actions.readableVersions(id)).data!; },
    comments: async (id: string, comments: Parameters<typeof actions.replaceComments>[1]) => { as(who); expect((await actions.replaceComments(id, comments)).error).toBeUndefined(); },
    media: async (id: string) => { as(who); return (await actions.listMedia(id)).data!; },
    seal: async (id: string, versions: Parameters<typeof actions.sealVersions>[1]) => { as(who); expect((await actions.sealVersions(id, versions)).error).toBeUndefined(); },
  });

  it("keeps what two devices wrote offline", async () => {
    const [one, two] = [await device(owner), await device(owner)];
    const { id } = await one.store.create("personal", fields("shop\ncall\nread"));
    await one.store.sync(); await two.store.sync();
    one.line.up = two.line.up = false;
    const write = (store: NoteStore, body: string) => store.edit(id, ({ data }) => ({ ...data, content: doc(body) }));
    await write(one.store, "shop\ncall mum\nread\nsame A");
    await write(two.store, "shop\ncall\nread\nsame B");
    one.line.up = two.line.up = true;
    for (const { store } of [one, two, one]) { await store.sync(); await store.sync(); }
    const body = await textIn(id);
    expect(body.split("\n").sort()).toEqual(["call mum", "read", "same A", "same B", "shop"]);
    for (const { store } of [one, two]) expect(documentText((await store.get(id))!.data.content)).toBe(body);
    one.store.close(); two.store.close();
  });

  it("leaves no readable word of a locked note in the database, and gives all of it back", async () => {
    const { store } = await device(owner);
    const { id } = await store.create("personal", fields("zebrafish one", { title: "zebrafish title", tags: ["zebrafish tag"] }));
    for (const body of ["zebrafish two", "zebrafish three"]) await store.edit(id, ({ data }) => ({ ...data, content: doc(body) }));
    await store.sync();
    await store.edit(id, ({ data }) => ({ ...data, content: doc("zebrafish four") }), { keep: true });
    await store.sync(); await store.sync();
    expect(await everywhere()).toContain("zebrafish");
    // Without its versions encrypted, the server does not call it locked.
    const { data } = (await store.get(id))!;
    const early = { ...data, title: "Locked", tags: [], content: null, sealed: { v: 1 as const, kdf: "PBKDF2-SHA256" as const, rounds: 600_000, salt: "A".repeat(22) + "==", iv: "A".repeat(16), data: "AAAA" } };
    expect((await sync(owner, [{ id, base: await revOf(id), fields: early }])).refused).toMatchObject([{ reason: "versions" }]);

    expect(await lockNote(store, id, PASS, "Locked note", versionsOf(owner))).toBe(true);
    expect(await everywhere()).not.toContain("zebrafish");
    expect(JSON.stringify(store.snapshot)).not.toContain("zebrafish");
    expect((await share(id, viewer, "viewer")).error).toBeTruthy();

    // The Android app, as installed today.
    as(owner);
    const item = (await android.loadWorkspace("personal")).items.find((note) => note.id === id)!;
    expect(item).toMatchObject({ title: "Locked note", canEdit: false });
    const form = new FormData();
    form.set("title", "x"); form.set("body", "overwrite");
    expect((await android.saveWorkspaceItem("personal", id, form)).error).toContain("locked");
    expect(await android.fetchNoteHistory(id, true)).toEqual([]);

    const { keys, secret } = await unlockNote(store, id, PASS);
    expect(secret).toEqual({ title: "zebrafish title", tags: ["zebrafish tag"], content: doc("zebrafish four") });
    as(owner);
    const old = (await actions.getNoteHistory("personal", id)).data!;
    const texts = await Promise.all(old.map(async (version) => documentText((await keys.open(id, version.sealed!)).content)));
    expect(texts).toContain("zebrafish three");
    await removeLock(store, id, keys, versionsOf(owner));
    await store.sync(); await store.sync();
    expect((await row(id))).toMatchObject({ title: "zebrafish title", sealed: null, content: doc("zebrafish four"), tags: [{ name: "zebrafish tag" }] });
    store.close();
  });

  it("will not lock a shared note or one of someone else", async () => {
    const { id } = await make(owner, "x");
    await share(id, editor, "editor");
    const sealed = { v: 1 as const, kdf: "PBKDF2-SHA256" as const, rounds: 600_000, salt: "A".repeat(22) + "==", iv: "A".repeat(16), data: "AAAA" };
    const change = async () => ({ id, base: await revOf(id), fields: { ...fields("x"), content: null, sealed } });
    expect((await sync(owner, [await change()])).refused).toMatchObject([{ reason: "invalid" }]);
    expect((await sync(editor, [await change()])).refused).toMatchObject([{ reason: "denied" }]);
    expect((await sync(owner, [{ id: randomUUID(), scope: "family", fields: { ...fields("x"), content: null, sealed } }])).refused).toMatchObject([{ reason: "invalid" }]);
  });

  describe("folders, comments, pictures and versions", () => {
    const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const run = async (who: Person, ...ops: object[]) => { as(who); return syncNotes({ changes: [], known: {}, ops: ops.map((op) => ({ key: randomUUID(), ...op })) }); };
    const seen = async (who: Person, id: string) => (await sync(who)).notes.find((note) => note.id === id);
    const say = (pageId: string, body: string, more: object = {}) => ({ op: "comment", id: randomUUID(), pageId, parentId: null, text: { body, anchor: null }, sealed: null, ...more });
    const media = async (method: "GET" | "PUT", who: Person, id: string, note = "", more: { body?: Uint8Array; type?: string; as?: string } = {}) => {
      as(who);
      const route = await import("@/app/api/notebook/media/[id]/route");
      const { NextRequest } = await import("next/server");
      const request = new NextRequest(`http://localhost/api/notebook/media/${id}?note=${note}`, { method, headers: { "x-famora-user": more.as ?? who.userId, "content-type": more.type ?? "image/png" }, ...(method === "PUT" ? { body: Buffer.from(more.body ?? PNG) } : {}) });
      return route[method](request, { params: Promise.resolve({ id }) });
    };

    it("keeps folders to their owner, and family folders to those who may edit", async () => {
      const group = { op: "group", id: randomUUID(), scope: "personal", kind: "folder", name: "Mine", color: "#0078d4", removed: false };
      expect((await run(owner, group)).groups).toMatchObject([{ id: group.id, name: "Mine" }]);
      expect((await run(stranger)).groups).toEqual([]);
      expect((await run(stranger, { ...group, name: "Stolen" })).failed).toHaveLength(1);
      expect((await run(stranger, { ...group, removed: true })).failed).toHaveLength(1);
      expect((await run(owner)).groups).toMatchObject([{ name: "Mine" }]);
      const reader = { ...viewer, grants: { "notebook.family_update": false } };
      expect((await run(reader, { ...group, id: randomUUID(), scope: "family" })).failed).toHaveLength(1);
      expect((await run(owner, { ...group, removed: true })).groups).toEqual([]);
    });
    it("lets commenters comment, viewers only read and strangers nothing", async () => {
      const { id } = await make(owner, "text");
      await share(id, commenter, "commenter"); await share(id, viewer, "viewer");
      const comment = say(id, "well said");
      expect((await run(commenter, comment)).failed).toEqual([]);
      // Sent twice because the first answer got lost.
      await run(commenter, comment);
      expect((await run(viewer, say(id, "no"))).failed).toHaveLength(1);
      await run(stranger, say(id, "never")); await run(outsider, say(id, "never"));
      expect((await seen(viewer, id))!.comments).toMatchObject([{ text: { body: "well said" }, mine: false }]);
      expect(await seen(stranger, id)).toBeUndefined();
      const answer = say(id, "thanks", { parentId: comment.id });
      await run(owner, answer);
      expect((await run(viewer, { op: "comment-state", id: comment.id, pageId: id, removed: true })).failed).toHaveLength(1);
      expect((await run(commenter, { op: "comment-state", id: answer.id, pageId: id, removed: true })).failed).toHaveLength(1);
      await run(owner, { op: "comment-state", id: comment.id, pageId: id, resolved: true });
      expect((await seen(owner, id))!.comments.find((one) => one.id === comment.id)!.resolved).toBe(true);
      await run(commenter, { op: "comment-state", id: comment.id, pageId: id, removed: true });
      expect((await seen(owner, id))!.comments).toEqual([]);
    });
    it("gives a picture only to those who see its note, and takes it only from those who edit it", async () => {
      const { id } = await make(owner);
      const other = await make(stranger);
      await share(id, viewer, "viewer"); await share(id, editor, "editor");
      const picture = randomUUID();
      expect((await media("PUT", viewer, picture, id)).status).toBe(403);
      expect((await media("PUT", stranger, picture, id)).status).toBe(404);
      expect((await media("PUT", editor, picture, id)).status).toBe(200);
      const got = await media("GET", viewer, picture);
      expect(got.status).toBe(200);
      expect(Buffer.from(await got.arrayBuffer()).equals(PNG)).toBe(true);
      expect(got.headers.get("content-security-policy")).toContain("sandbox");
      for (const who of [stranger, outsider]) expect((await media("GET", who, picture)).status).toBe(404);
      // Not even by moving it into a note of their own, or with someone else's name.
      expect((await media("PUT", stranger, picture, other.id)).status).toBe(403);
      expect((await media("GET", stranger, picture, "", { as: owner.userId })).status).toBe(401);
      expect((await media("PUT", owner, randomUUID(), id, { body: Buffer.from("<svg onload=alert(1)>") })).status).toBe(400);
      expect((await media("PUT", owner, randomUUID(), id, { type: "image/svg+xml", body: Buffer.from("<svg/>") })).status).toBe(400);
      await share(id, viewer, null);
      expect((await media("GET", viewer, picture)).status).toBe(404);
    });
    it("does not keep a version for every few words, but always before much is lost", async () => {
      const long = "one two three four five six seven eight nine ten";
      const { id } = await make(owner, long);
      const write = async (body: string, keep = false) => expect((await sync(owner, [{ id, base: await revOf(id), fields: fields(body), ...(keep ? { keep } : {}) }])).refused).toEqual([]);
      for (const more of [" a", " a b", " a b c", " a b c d"]) await write(long + more);
      const few = (await row(id)).versions.length;
      expect(few).toBeLessThan(3);
      await write("gone");
      expect((await row(id)).versions.map((version) => documentText(version.content))).toContain(`${long} a b c d`);
      await write("gone again", true);
      expect((await row(id)).versions).toHaveLength(few + 2);
      await run(owner, { op: "version", pageId: id, name: "Before the trip" });
      expect((await row(id)).versions.at(-1)).toMatchObject({ name: "Before the trip" });
    });
    it("tells who else has a shared note open, and nobody about a private one", async () => {
      const look = async (who: Person, open: string) => { as(who); return (await syncNotes({ changes: [], known: {}, open })).here.map((one) => one.id); };
      const { id } = await make(owner);
      expect(await look(owner, id)).toEqual([]);
      await share(id, editor, "editor");
      await look(owner, id);
      expect(await look(editor, id)).toEqual([owner.memberId]);
      expect(await look(stranger, id)).toEqual([]);
      expect(await look(owner, id)).toEqual([editor.memberId]);
    });
    it("deletes for good only what is in the trash, and only for its owner", async () => {
      const { id } = await make(owner);
      await share(id, editor, "editor");
      expect((await run(owner, { op: "erase", pageId: id })).failed).toHaveLength(1);
      await sync(owner, [{ id, base: await revOf(id), fields: fields("text", { status: "TRASHED" }) }]);
      await run(editor, { op: "erase", pageId: id });
      expect(await prisma.notebookPage.count({ where: { id } })).toBe(1);
      expect((await run(owner, { op: "erase", pageId: id })).failed).toEqual([]);
      expect(await prisma.notebookPage.count({ where: { id } })).toBe(0);
    });
    it("lets only the owner move, color or remind, and keeps settings it does not know", async () => {
      const { id } = await make(owner, "text", { props: { color: "red", later: "x" } });
      await share(id, editor, "editor");
      const change = async (who: Person, props: NoteFields["props"]) => (await sync(who, [{ id, base: await revOf(id), fields: fields("text", { props }) }])).refused;
      expect(await change(editor, { color: "blue", later: "x" })).toHaveLength(1);
      expect(await change(editor, { color: "red", later: "x", landscape: true })).toEqual([]);
      expect((await row(id)).props).toEqual({ color: "red", later: "x", landscape: true });
    });
    it("will not lock while a picture or comment can still be read", async () => {
      const sealed = { v: 1 as const, kdf: "PBKDF2-SHA256" as const, rounds: 600_000, salt: "A".repeat(22) + "==", iv: "A".repeat(16), data: "AAAA" };
      const lock = async (id: string) => (await sync(owner, [{ id, base: await revOf(id), fields: { ...fields("x"), content: null, sealed } }])).refused;
      const one = await make(owner), two = await make(owner);
      expect((await media("PUT", owner, randomUUID(), one.id)).status).toBe(200);
      await run(owner, say(two.id, "readable"));
      expect(await lock(one.id)).toMatchObject([{ reason: "versions" }]);
      expect(await lock(two.id)).toMatchObject([{ reason: "versions" }]);
    });
  });

  describe("the installed Android app", () => {
    const save = (id: string, body: string, rev?: string) => {
      as(owner);
      const form = new FormData();
      form.set("title", "Note"); form.set("body", body.replaceAll("\n", "\r\n"));
      if (rev) form.set("rev", rev);
      return android.saveWorkspaceItem("personal", id, form);
    };
    const rich: NoteNode = { type: "doc", content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Trip" }] },
      { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "Tickets" }] }] }] },
      { type: "paragraph", content: [{ type: "text", text: "Bring", marks: [{ type: "bold" }] }] },
      { type: "paragraph", content: [{ type: "text", text: "last" }] },
    ] };
    it("edits a line and keeps all formatting", async () => {
      const { id } = await make(owner, "", { content: rich });
      const item = (await android.loadWorkspace("personal")).items.find((note) => note.id === id)!;
      expect(await save(id, String(item.values.body).replace("last", "final"), String(item.values.rev))).toMatchObject({ success: expect.anything() });
      expect((await row(id)).content).toEqual({ ...rich, content: [...rich.content!.slice(0, 3), { type: "paragraph", content: [{ type: "text", text: "final" }] }] });
    });
    it("does not undo what the web wrote since it opened the note", async () => {
      const { id } = await make(owner, "a\nb\nc");
      const item = (await android.loadWorkspace("personal")).items.find((note) => note.id === id)!;
      await sync(owner, [{ id, base: await revOf(id), fields: fields("a\nb\nc", { isPinned: true }) }]);
      await sync(owner, [{ id, base: await revOf(id), fields: fields("a web\nb\nc\nd", { isPinned: true }) }]);
      await save(id, "a\nb phone\nc", String(item.values.rev));
      expect(await textIn(id)).toBe("a web\nb phone\nc\nd");
      expect((await row(id)).isPinned).toBe(true);
    });
    it("works as before without a rev or with a wrong one", async () => {
      const { id } = await make(owner, "a\nb");
      await save(id, "a\nc");
      expect(await textIn(id)).toBe("a\nc");
      await save(id, "a\nd", "nonsense");
      expect(await textIn(id)).toBe("a\nd");
    });
    it("reaches web devices like any other change", async () => {
      const { store } = await device(owner);
      const { id } = await store.create("personal", fields("a"));
      await store.sync();
      await save(id, "a\nphone");
      await store.sync();
      expect(documentText((await store.get(id))!.data.content)).toBe("a\nphone");
      as(owner);
      await android.deleteWorkspaceItem("personal", id);
      await store.sync();
      expect((await store.get(id))!.data.status).toBe("TRASHED");
      store.close();
    });
  });

  it("sends a large notebook in parts that fit", async () => {
    const reader = stranger;
    const long = Array.from({ length: 40 }, () => "word ".repeat(900)).join("\n");
    for (let at = 0; at < 20; at++) await make(reader, long);
    let known: Record<string, string> = {};
    let rounds = 0;
    for (;;) {
      const answer = await sync(reader, [], known);
      expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThan(4_400_000);
      known = { ...known, ...Object.fromEntries(answer.notes.map((note) => [note.id, note.stamp])) };
      rounds++;
      if (!answer.more) break;
    }
    expect(rounds).toBeGreaterThan(1);
    expect(Object.keys(known).length).toBeGreaterThanOrEqual(20);
  });
});
