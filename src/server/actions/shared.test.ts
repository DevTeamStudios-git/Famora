// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// The real actions and queries run against a small in-memory database that
// understands the Prisma filters they use, so these tests check who can do
// what, not how a filter is written.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const m = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  files: new Map<string, Uint8Array>(),
  viewer: "",
  after: [] as (() => unknown)[],
  db: {} as Record<string, any>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: (job: () => unknown) => m.after.push(job) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error(to), { digest: `NEXT_REDIRECT;${to}` });
  },
}));
vi.mock("@/lib/prisma/client", () => ({ prisma: m.db }));
vi.mock("@/lib/auth/session", () => ({
  getAccessState: async () => {
    const member = m.tables.familyMember.find((row) => row.id === m.viewer);
    if (!member) return { status: "unauthenticated" };
    if (member.status !== "ACTIVE") return { status: "denied" };
    return {
      status: "authorized",
      familyId: member.familyId,
      memberId: member.id,
      user: { id: member.userId, email: `${member.id}@example.test` },
      internalRole: member.internalRole,
      membership: {
        internalRole: member.internalRole,
        membershipActive: true,
        grants: Object.fromEntries(member.grants.map((g: Row) => [g.permission, g.granted])),
      },
    };
  },
}));
vi.mock("@/lib/storage/shared-files", () => ({
  SHARED_BUCKET: "shared",
  newSharedPath: (family: string, name: string) => `${family}/${crypto.randomUUID()}.${name.split(".").pop()!.toLowerCase()}`,
  signSharedUpload: async (path: string) => ({ token: `token:${path}`, signedUrl: `https://storage.test/${path}` }),
  sharedObjectSize: async (path: string) => m.files.get(path)?.length ?? null,
  readSharedObject: async (path: string) => m.files.get(path)!,
  moveSharedObject: async (from: string, to: string) => {
    if (!m.files.has(from)) throw new Error("missing");
    m.files.set(to, m.files.get(from)!);
    m.files.delete(from);
  },
  storeSharedImage: async (path: string, bytes: Uint8Array) => void m.files.set(path, bytes),
  signSharedFile: async (path: string, _name: string, mode: string) => `https://storage.test/${mode}/${path}`,
  signSharedImages: async (paths: string[]) => new Map(paths.map((path) => [path, `https://storage.test/${path}`])),
  removeSharedObjects: async (paths: string[]) => paths.forEach((path) => m.files.delete(path)),
  discardSharedObjects: async (paths: string[]) => paths.forEach((path) => m.files.delete(path)),
}));
vi.mock("@/server/shared/link-preview", () => ({ fetchLinkPreview: async () => ({ title: "A page", image: null }) }));

import {
  cancelSharedDraft,
  checkSharedUpload,
  createSharedLink,
  createSharedUpload,
  deleteShared,
  openSharedFile,
  publishShared,
  replaceSharedFile,
  restoreShared,
  setSharedPinned,
  updateShared,
} from "@/server/actions/shared";
import { listAuditEntries } from "@/server/queries/audit";
import { getShared, listDeletedShared, listShared, listSharedAudience, searchShared } from "@/server/queries/shared";
import { cleanUpShared } from "@/server/shared/cleanup";

// --- The in-memory database ----------------------------------------------------

/** Relations: [table, how a related row matches this one, many?]. */
const RELATIONS: Record<string, Record<string, [string, (row: Row, other: Row) => boolean, boolean]>> = {
  sharedPost: {
    author: ["familyMember", (p, o) => o.id === p.authorMemberId, false],
    members: ["sharedPostAudience", (p, o) => o.postId === p.id, true],
    versions: ["sharedPostVersion", (p, o) => o.postId === p.id, true],
    blob: ["fileBlob", (p, o) => o.id === p.blobId, false],
    image: ["fileBlob", (p, o) => o.id === p.imageBlobId, false],
  },
  sharedPostAudience: { member: ["familyMember", (a, o) => o.id === a.memberId, false] },
  sharedPostVersion: {
    post: ["sharedPost", (v, o) => o.id === v.postId, false],
    blob: ["fileBlob", (v, o) => o.id === v.blobId, false],
  },
  auditLog: { actor: ["familyMember", (a, o) => o.id === a.actorMemberId, false] },
};
const DEFAULTS: Record<string, Row> = {
  sharedPost: { deletedAt: null, pinnedAt: null, moderated: false, url: null, blobId: null, imageBlobId: null, deletedByMemberId: null },
  sharedPostVersion: { replacedAt: new Date() },
  notification: { groupKey: null, readAt: null },
  sharedDraft: { checkedAt: null, storagePath: null, finalPath: null, imagePath: null, url: null, fileName: null },
};
const rank = (value: any) => (value instanceof Date ? value.getTime() : value);

function matches(table: string, row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (want === undefined) return true;
    if (key === "AND") return [want].flat().every((w: Row) => matches(table, row, w));
    if (key === "OR") return want.some((w: Row) => matches(table, row, w));
    const relation = RELATIONS[table]?.[key];
    if (relation) {
      const related = m.tables[relation[0]].filter((other) => relation[1](row, other));
      return related.some((other) => matches(relation[0], other, relation[2] ? want.some : want));
    }
    if (!(key in row)) throw new Error(`The fake database has no ${table}.${key}`);
    const value = row[key];
    if (want === null || typeof want !== "object" || want instanceof Date) return rank(value) === rank(want);
    return Object.entries(want).every(([op, x]: [string, any]) => {
      if (op === "mode") return true;
      if (op === "in") return x.includes(value);
      if (op === "notIn") return !x.includes(value);
      if (op === "not") return value !== x;
      if (op === "gt") return value !== null && rank(value) > rank(x);
      if (op === "lt") return value !== null && rank(value) < rank(x);
      if (op === "has") return value.includes(x);
      if (op === "contains") return value !== null && value.toLowerCase().includes(x.toLowerCase());
      throw new Error(`The fake database can't do ${op}`);
    });
  });
}
function pick(table: string, row: Row, select?: Row): Row {
  if (!select) return { ...row };
  return Object.fromEntries(
    Object.entries(select).map(([key, want]) => {
      const relation = RELATIONS[table]?.[key];
      if (!relation) return [key, row[key]];
      const found = m.tables[relation[0]].filter((o) => relation[1](row, o) && matches(relation[0], o, want.where));
      const picked = found.map((o) => pick(relation[0], o, want.select));
      return [key, relation[2] ? picked : (picked[0] ?? null)];
    }),
  );
}
function insert(table: string, data: Row): Row {
  const row: Row = { id: crypto.randomUUID(), createdAt: new Date(), ...DEFAULTS[table] };
  const later: (() => void)[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value?.connect) row[`${key}${key === "family" ? "Id" : "MemberId"}`] = value.connect.id;
    else if (value?.create && Array.isArray(value.create))
      later.push(() => value.create.forEach((child: Row) => insert("sharedPostAudience", { postId: row.id, ...child })));
    else if (value?.create) row[`${key}${key === "image" ? "BlobId" : "Id"}`] = insert("fileBlob", value.create).id;
    else row[key] = value;
  }
  m.tables[table].push(row);
  later.forEach((run) => run());
  return row;
}
function write(row: Row, data: Row) {
  for (const [key, value] of Object.entries(data)) {
    if (value?.deleteMany) {
      m.tables.sharedPostAudience = m.tables.sharedPostAudience.filter((a) => a.postId !== row.id);
      value.create.forEach((child: Row) => insert("sharedPostAudience", { postId: row.id, ...child }));
    } else row[key] = value;
  }
}
for (const table of [
  "familyMember", "familyFeature", "sharedPost", "sharedPostAudience", "sharedPostVersion", "sharedDraft", "fileBlob",
  "notification", "userNotificationPreference", "auditLog",
]) {
  const rows = (args: Row = {}) => {
    const where = args.where?.familyId_key ?? args.where;
    let found = m.tables[table].filter((row) => matches(table, row, where));
    for (const order of [args.orderBy ?? []].flat().reverse()) {
      const [key, how] = Object.entries(order)[0] as [string, any];
      if (typeof how === "object" && !how.sort) continue;
      const sign = (how.sort ?? how) === "desc" ? -1 : 1;
      found = [...found].sort((a, b) => {
        if (a[key] === null || b[key] === null) return Number(a[key] === null) - Number(b[key] === null);
        return rank(a[key]) < rank(b[key]) ? -sign : rank(a[key]) > rank(b[key]) ? sign : 0;
      });
    }
    return found.slice(args.skip ?? 0, args.take ? (args.skip ?? 0) + args.take : undefined);
  };
  const first = async (args: Row) => {
    const [row] = rows(args);
    return row ? pick(table, row, args.select) : null;
  };
  m.db[table] = {
    findMany: async (args: Row) => rows(args).map((row) => pick(table, row, args.select)),
    findFirst: first,
    findUnique: first,
    count: async (args: Row) => rows(args).length,
    create: async ({ data, select }: Row) => pick(table, insert(table, data), select),
    createMany: async ({ data }: Row) => ({ count: data.map((row: Row) => insert(table, row)).length }),
    update: async ({ where, data }: Row) => {
      const [row] = rows({ where });
      if (!row) throw new Error("Record not found");
      write(row, data);
      return { ...row };
    },
    updateMany: async ({ where, data }: Row) => {
      const found = rows({ where });
      found.forEach((row) => write(row, data));
      return { count: found.length };
    },
    deleteMany: async ({ where }: Row) => {
      const found = rows({ where });
      m.tables[table] = m.tables[table].filter((row) => !found.includes(row));
      return { count: found.length };
    },
  };
}
m.db.$transaction = async (work: any) => {
  if (Array.isArray(work)) return Promise.all(work);
  const before = structuredClone(m.tables);
  try {
    return await work(m.db);
  } catch (error) {
    for (const key of Object.keys(before)) m.tables[key] = before[key];
    throw error;
  }
};

// --- The family ------------------------------------------------------------------

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FAMILY = uuid(1);
const ids = { chief: uuid(11), coChief: uuid(12), hidden: uuid(13), ana: uuid(14), ben: uuid(15), cleo: uuid(16), stranger: uuid(17) };
type Who = keyof typeof ids;
const ROLES: Record<Who, string> = {
  chief: "FAMILY_CHIEF", coChief: "CO_FAMILY_CHIEF", hidden: "HIDDEN_ADMIN", ana: "MEMBER", ben: "MEMBER", cleo: "MEMBER", stranger: "FAMILY_CHIEF",
};
const EVERYONE = Object.keys(ids) as Who[];
const HIDDEN_NAME = "Name of hidden";

beforeEach(() => {
  for (const key of Object.keys(m.db)) if (key !== "$transaction") m.tables[key] = [];
  m.files.clear();
  m.after.length = 0;
  m.tables.familyMember = EVERYONE.map((who) => ({
    id: ids[who],
    userId: `user-${who}`,
    familyId: who === "stranger" ? uuid(2) : FAMILY,
    status: "ACTIVE",
    internalRole: ROLES[who],
    grants: [],
    user: { displayName: `Name of ${who}`, avatarUrl: null, language: "en", settings: null },
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const as = <T>(who: Who, run: () => Promise<T>): Promise<T> => {
  m.viewer = ids[who];
  return run();
};
async function ok<T>(result: Promise<{ ok: true; data: T } | { ok: false; error: string }>): Promise<T> {
  const value = await result;
  if (!value.ok) throw new Error(value.error);
  return value.data;
}
const bytes = (text: string) => new TextEncoder().encode(text);
async function upload(fileName = "notes.txt", content: Uint8Array = bytes("Hello")) {
  const ticket = await ok(createSharedUpload({ fileName, size: content.length }));
  m.files.set(ticket.path, content);
  return ticket;
}
async function draft(fileName?: string, content?: Uint8Array) {
  return ok(checkSharedUpload((await upload(fileName, content)).draftId));
}
const share = (who: Who, settings: Row = {}, fileName?: string, content?: Uint8Array) =>
  as(who, async () => {
    const { draftId } = await draft(fileName, content);
    return (await ok(publishShared({ draftId, title: "Secret plan", ...settings }))).id;
  });
const only = (...who: Who[]) => ({ audience: "MEMBERS", memberIds: who.map((w) => ids[w]) });
const post = (id: string) => m.tables.sharedPost.find((row) => row.id === id)!;
const grant = (who: Who, permission: string, granted: boolean) =>
  m.tables.familyMember.find((row) => row.id === ids[who])!.grants.push({ permission, granted });

describe("deleting and restoring", () => {
  it("lets a member delete only their own posts", async () => {
    for (const author of ["chief", "coChief", "hidden", "cleo"] as const) {
      const id = await share(author);
      expect(await as("ben", () => deleteShared(id))).toEqual({ ok: false, error: "You can only delete your own posts." });
      expect(post(id).deletedAt).toBeNull();
    }
    const mine = await share("ben");
    expect(await as("ben", () => deleteShared(mine))).toMatchObject({ ok: true });
    expect(post(mine)).toMatchObject({ moderated: false });
    expect(m.tables.auditLog).toEqual([]);
  });

  it("lets chiefs and hidden admins delete and restore others' posts, on the record", async () => {
    for (const who of ["chief", "coChief", "hidden"] as const) {
      const id = await share("ana");
      await as(who, () => ok(deleteShared(id)));
      expect(post(id).deletedAt).toBeInstanceOf(Date);
      expect(await as("ana", () => listShared())).toMatchObject({ items: [] });
      await as(who, () => ok(restoreShared(id)));
      expect(post(id)).toMatchObject({ deletedAt: null, moderated: false, deletedByMemberId: null });
      expect(m.tables.auditLog.splice(0).map((row) => [row.action, row.actorMemberId, row.targetId])).toEqual([
        ["shared.delete", ids[who], id],
        ["shared.restore", ids[who], id],
      ]);
      post(id).deletedAt = new Date(0);
    }
  });

  it("lets an author restore what they deleted, not what an administrator removed", async () => {
    const id = await share("ana", only("ben"));
    await as("ana", () => ok(deleteShared(id)));
    expect((await as("ben", () => restoreShared(id))).ok).toBe(false);
    await as("ana", () => ok(restoreShared(id)));

    const open = await share("ana");
    await as("chief", () => ok(deleteShared(open)));
    expect(await as("ana", listDeletedShared)).toMatchObject([{ id: open, mine: true, byAdministrator: true, canRestore: false }]);
    expect((await as("ana", () => restoreShared(open))).ok).toBe(false);
  });

  it("stops restoring after 30 days, then purges the post and its files", async () => {
    const id = await share("ana");
    const path = m.tables.fileBlob[0].storagePath;
    await as("ana", () => ok(deleteShared(id)));
    post(id).deletedAt = new Date(Date.now() - 30 * 86_400_000 - 1000);
    expect((await as("chief", () => restoreShared(id))).ok).toBe(false);
    expect(await as("chief", listDeletedShared)).toEqual([]);
    await cleanUpShared(FAMILY);
    expect(m.files.has(path)).toBe(true); // an hour's margin
    post(id).deletedAt = new Date(Date.now() - 31 * 86_400_000);
    const kept = await share("ana");
    await cleanUpShared(FAMILY);
    expect(m.tables.sharedPost.map((row) => row.id)).toEqual([kept]);
    expect(m.files.has(path)).toBe(false);
    expect(m.tables.fileBlob).toHaveLength(1);
  });

  it("follows per-family overrides", async () => {
    const id = await share("chief");
    grant("ben", "shared.delete_any", true);
    await as("ben", () => ok(deleteShared(id)));
    const other = await share("ana");
    grant("coChief", "shared.delete_any", false);
    expect((await as("coChief", () => deleteShared(other))).ok).toBe(false);
  });
});

describe("audience", () => {
  it("hides a restricted post from everyone outside it, chiefs included", async () => {
    const id = await share("ana", { ...only("ben"), description: "Hidden words", tags: ["#Surprise"] });
    for (const who of ["chief", "coChief", "hidden", "cleo", "stranger"] as const) {
      expect((await as(who, () => listShared())).items, who).toEqual([]);
      for (const query of ["secret", "hidden words", "surprise"]) {
        expect(await as(who, () => searchShared(query)), who).toEqual([]);
        expect((await as(who, () => listShared({ search: query }))).items).toEqual([]);
      }
      await expect(as(who, () => getShared(id))).rejects.toThrow("This post isn't available.");
      for (const action of <(() => Promise<{ ok: boolean }>)[]>[
        () => openSharedFile({ id }),
        () => openSharedFile({ id, mode: "download" }),
        () => deleteShared(id),
        () => setSharedPinned(id, true),
        () => updateShared(id, { title: "x" }),
      ])
        expect((await as(who, action)).ok, who).toBe(false);
      // The duplicate warning must not give it away either.
      expect((await as(who, () => draft())).duplicate, who).toBeNull();
    }
    expect(m.tables.notification.map((n) => n.userId)).toEqual(["user-ben"]);
    expect(post(id)).toMatchObject({ deletedAt: null, pinnedAt: null, title: "Secret plan" });

    for (const who of ["ana", "ben"] as const) {
      expect((await as(who, () => listShared())).items).toMatchObject([{ id, restricted: true }]);
      expect(await as(who, () => searchShared("surprise"))).toEqual([{ id, title: "Secret plan" }]);
      expect((await as(who, () => openSharedFile({ id }))).ok).toBe(true);
      expect((await as(who, () => draft())).duplicate).toEqual({ id, title: "Secret plan" });
    }
    await as("ana", () => ok(deleteShared(id)));
    expect(await as("chief", listDeletedShared)).toEqual([]);
    expect((await as("chief", () => restoreShared(id))).ok).toBe(false);
  });

  it("tells only the author who can see a post", async () => {
    const id = await share("ana", only("ben"));
    expect((await as("ana", () => getShared(id))).audience).toEqual([{ id: ids.ben, name: "Name of ben" }]);
    expect((await as("ben", () => getShared(id))).audience).toBeNull();
  });

  it("takes back the notification when someone loses access or the post goes", async () => {
    const id = await share("ana");
    expect(m.tables.notification).toHaveLength(5);
    await as("ana", () => ok(updateShared(id, { title: "Secret plan", ...only("ben") })));
    expect(m.tables.notification.map((n) => n.userId)).toEqual(["user-ben"]);
    expect((await as("cleo", () => listShared())).items).toEqual([]);
    await as("ana", () => ok(deleteShared(id)));
    expect(m.tables.notification).toEqual([]);
  });

  it("notifies nobody when asked, nor anyone who can't open the section", async () => {
    await share("ana", { notify: false });
    expect(m.tables.notification).toEqual([]);
    grant("cleo", "shared.read", false);
    await share("ana");
    expect(m.tables.notification.map((n) => n.userId)).not.toContain("user-cleo");
    await expect(as("cleo", () => listShared())).rejects.toThrow("You don't have permission to do this.");
    expect(await as("cleo", () => searchShared("secret"))).toEqual([]);
  });

  it("only accepts real members as an audience", async () => {
    const { draftId } = await as("ana", () => draft());
    for (const audience of [only(), only("ana"), only("stranger"), only("hidden"), { audience: "MEMBERS", memberIds: [uuid(99)] }])
      expect((await as("ana", () => publishShared({ draftId, title: "x", ...audience }))).ok).toBe(false);
    expect(m.tables.sharedPost).toEqual([]);
  });

  it("closes completely when the section is turned off", async () => {
    const id = await share("ana");
    m.tables.familyFeature.push({ familyId: FAMILY, key: "shared", enabled: false });
    await expect(as("ana", () => listShared())).rejects.toThrow("turned off");
    expect(await as("ana", () => searchShared("secret"))).toEqual([]);
    for (const action of <(() => Promise<{ ok: boolean }>)[]>[() => openSharedFile({ id }), () => deleteShared(id), () => createSharedLink("https://example.com")])
      expect((await as("ana", action)).ok).toBe(false);
  });
});

describe("hidden admins", () => {
  it("leave no trace in anything other people receive", async () => {
    const id = await share("ana");
    await as("hidden", () => ok(setSharedPinned(id, true)));
    await as("hidden", () => ok(deleteShared(id)));
    await as("hidden", () => ok(restoreShared(id)));
    const removed = await share("ana");
    await as("hidden", () => ok(deleteShared(removed)));
    const seen: unknown[] = [m.tables.notification];
    for (const who of ["chief", "coChief", "ana", "ben"] as const)
      seen.push(
        await as(who, () => listShared()),
        await as(who, () => getShared(id)),
        await as(who, listDeletedShared),
        await as(who, listSharedAudience),
        await as(who, () => listAuditEntries(FAMILY)),
      );
    const text = JSON.stringify(seen);
    for (const clue of [HIDDEN_NAME, ids.hidden, "HIDDEN", "hidden admin", "FAMILY_CHIEF"]) expect(text).not.toContain(clue);
    expect(text).toContain("A family administrator");
    // The stored entry must not name the role either.
    expect(m.tables.auditLog.every((row) => !("actorRole" in row))).toBe(true);
  });

  it("post like any member, without a role", async () => {
    const id = await share("hidden");
    const seen = await as("ana", () => getShared(id));
    expect(seen.author).toEqual({ name: HIDDEN_NAME, avatarUrl: null });
    expect(JSON.stringify(seen)).not.toMatch(/role|admin|chief/i);
  });

  it("describe a chief's moderation the same way as a hidden admin's", async () => {
    for (const who of ["chief", "coChief", "hidden"] as const) await as(who, async () => ok(deleteShared(await share("ana").then((id) => ((m.viewer = ids[who]), id)))));
    const actors = (await as("chief", () => listAuditEntries(FAMILY))).map((entry) => entry.actor);
    expect(new Set(actors)).toEqual(new Set(["A family administrator"]));
  });
});

describe("uploading", () => {
  it("refuses a bad file, deletes it and never lets it be posted", async () => {
    await as("ana", async () => {
      const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]);
      for (const name of ["virus.js", "virus.pdf", "virus.doc", "virus.txt"]) {
        const ticket = await upload(name, exe);
        expect(await checkSharedUpload(ticket.draftId)).toEqual({ ok: false, error: "This file's content doesn't match its name." });
        expect(m.files.size).toBe(0);
        expect((await publishShared({ draftId: ticket.draftId, title: "x" })).ok).toBe(false);
      }
      expect((await createSharedUpload({ fileName: "a.exe", size: 5 })).ok).toBe(false);
      expect((await createSharedUpload({ fileName: "a.js", size: 3 * 1024 * 1024 })).ok).toBe(false);
      // The declared size was a lie.
      const big = await ok(createSharedUpload({ fileName: "a.js", size: 5 }));
      m.files.set(big.path, new Uint8Array(3 * 1024 * 1024).fill(97));
      expect(await checkSharedUpload(big.draftId)).toEqual({ ok: false, error: "Code files must be 2 MB or smaller." });
    });
    expect(m.tables.sharedPost).toEqual([]);
  });

  it("posts exactly the bytes it checked, even if the address is used again", async () => {
    const ticket = await as("ana", () => upload("a.js", bytes("good()")));
    await as("ana", () => ok(checkSharedUpload(ticket.draftId)));
    m.files.set(ticket.path, new Uint8Array([0x4d, 0x5a, 0, 0]));
    await as("ana", () => ok(checkSharedUpload(ticket.draftId))); // a repeat changes nothing
    const { id } = await as("ana", () => ok(publishShared({ draftId: ticket.draftId, title: "Code" })));
    const file = await as("ben", () => ok(openSharedFile({ id })));
    expect(file.url).not.toContain(ticket.path);
    expect(new TextDecoder().decode(m.files.get(m.tables.fileBlob[0].storagePath))).toBe("good()");
  });

  it("keeps drafts private, single-use and short-lived", async () => {
    const { draftId } = await as("ana", () => draft());
    for (const action of <(() => Promise<{ ok: boolean }>)[]>[() => publishShared({ draftId, title: "x" }), () => checkSharedUpload(draftId), () => cancelSharedDraft(draftId)])
      expect((await as("ben", action)).ok).toBe(false);
    expect((await as("ana", () => publishShared({ draftId, title: "x" }))).ok).toBe(true);
    expect((await as("ana", () => publishShared({ draftId, title: "x" }))).ok).toBe(false);
    expect(m.tables.sharedPost).toHaveLength(1);

    const cancelled = await as("ana", () => draft());
    await as("ana", () => ok(cancelSharedDraft(cancelled.draftId)));
    expect((await as("ana", () => publishShared({ draftId: cancelled.draftId, title: "x" }))).ok).toBe(false);
    expect(m.files.size).toBe(1);

    await as("ana", () => draft());
    for (const row of m.tables.sharedDraft) row.createdAt = new Date(Date.now() - 25 * 3_600_000);
    await cleanUpShared(FAMILY);
    expect(m.tables.sharedDraft).toEqual([]);
    expect(m.files.size).toBe(1); // only the posted file is left
  });

  it("needs a checked draft and limits how many can be opened", async () => {
    const ticket = await as("ana", () => upload());
    expect(await as("ana", () => publishShared({ draftId: ticket.draftId, title: "x" }))).toMatchObject({ ok: false });
    for (let i = 0; i < 59; i++) await as("ana", () => ok(createSharedLink("https://example.com")));
    expect(await as("ana", () => createSharedLink("https://example.com"))).toEqual({ ok: false, error: "Too many at once. Please wait a few minutes." });
    expect((await as("ben", () => createSharedLink("https://example.com"))).ok).toBe(true);
  });

  it("rejects dangerous links and unusual settings", async () => {
    await as("ana", async () => {
      for (const url of ["javascript:alert(1)", "data:text/html,x", "file:///x", "", null, {}]) expect((await createSharedLink(url)).ok).toBe(false);
      const { draftId, title } = await ok(createSharedLink("https://example.com/a"));
      expect(title).toBe("A page");
      for (const bad of [{ title: " " }, { title: "x".repeat(201) }, { description: "x".repeat(2001) }, { tags: ["a", "b", "c", "d", "e", "f"] }, { category: "NOPE" }])
        expect((await publishShared({ draftId, title: "x", ...bad })).ok).toBe(false);
      const { id } = await ok(publishShared({ draftId, title: " Page ", tags: ["#School", "school", " "] }));
      expect(post(id)).toMatchObject({ title: "Page", tags: ["school"], type: "LINK", url: "https://example.com/a" });
      expect((await openSharedFile({ id })).ok).toBe(false);
    });
  });
});

describe("editing", () => {
  it("is for the author alone", async () => {
    const id = await share("ana");
    for (const who of ["chief", "coChief", "hidden", "ben"] as const) {
      expect(await as(who, () => updateShared(id, { title: "Changed" }))).toEqual({ ok: false, error: "Only the author can change this post." });
      const { draftId } = await as(who, () => draft());
      expect((await as(who, () => replaceSharedFile(id, draftId))).ok).toBe(false);
    }
    expect(post(id).title).toBe("Secret plan");
    await as("ana", () => ok(updateShared(id, { title: "Changed" })));
    expect(post(id).title).toBe("Changed");
  });

  it("keeps the replaced file for 30 days, for the author and chiefs", async () => {
    const id = await share("ana");
    const { draftId } = await as("ana", () => draft("new.md", bytes("# New")));
    await as("ana", () => ok(replaceSharedFile(id, draftId)));
    const [version] = (await as("ana", () => getShared(id))).versions;
    expect(version).toMatchObject({ name: "notes.txt", canOpen: true });
    expect((await as("ana", () => ok(openSharedFile({ id })))).name).toBe("new.md");
    for (const who of ["ana", "chief"] as const)
      expect((await as(who, () => ok(openSharedFile({ id, versionId: version.id })))).name).toBe("notes.txt");
    expect((await as("ben", () => openSharedFile({ id, versionId: version.id }))).ok).toBe(false);
    expect((await as("ben", () => getShared(id))).versions).toMatchObject([{ name: "", canOpen: false }]);
    // A version id only opens through its own post.
    const other = await share("ana");
    expect((await as("ana", () => openSharedFile({ id: other, versionId: version.id }))).ok).toBe(false);

    const code = await as("ana", () => draft("a.js", bytes("x()")));
    expect((await as("ana", () => replaceSharedFile(id, code.draftId))).ok).toBe(false);

    m.tables.sharedPostVersion[0].expiresAt = new Date(0);
    expect((await as("ana", () => openSharedFile({ id, versionId: version.id }))).ok).toBe(false);
    await cleanUpShared(FAMILY);
    expect(m.tables.sharedPostVersion).toEqual([]);
    expect((await as("ana", () => openSharedFile({ id }))).ok).toBe(true);
  });

  it("respects turned-off downloads", async () => {
    const id = await share("ana", { allowDownload: false });
    expect((await as("ben", () => listShared())).items[0].can.download).toBe(false);
    expect((await as("ben", () => openSharedFile({ id, mode: "download" }))).ok).toBe(false);
    expect((await as("ben", () => openSharedFile({ id }))).ok).toBe(true); // it can still be read
    expect((await as("ana", () => openSharedFile({ id, mode: "download" }))).ok).toBe(true);
    const rtf = await share("ana", { allowDownload: false }, "a.rtf", bytes("{\\rtf1 Hi}"));
    expect((await as("ben", () => openSharedFile({ id: rtf }))).ok).toBe(false); // nothing to show in the app
  });
});

describe("the list", () => {
  it("pins for chiefs only and puts pinned posts first", async () => {
    const first = await share("ana", { title: "B" });
    const second = await share("ana", { title: "A" });
    post(first).createdAt = new Date(1000);
    expect((await as("ana", () => setSharedPinned(first, true))).ok).toBe(false);
    const order = async (sort: string) => (await as("ben", () => listShared({ sort }))).items.map((item) => item.id);
    expect(await order("newest")).toEqual([second, first]);
    expect(await order("oldest")).toEqual([first, second]);
    expect(await order("title")).toEqual([second, first]);
    await as("coChief", () => ok(setSharedPinned(first, true)));
    for (const sort of ["newest", "title"]) expect((await order(sort))[0]).toBe(first);
  });

  it("filters, searches and splits into pages", async () => {
    await share("ana", { title: "Code", category: "SCHOOL" }, "a.js", bytes("x()"));
    for (let i = 0; i < 24; i++) await share("ana", { title: `Note ${i}` });
    const list = (filter: Row) => as("ben", () => listShared(filter));
    expect((await list({ type: "CODE" })).items).toHaveLength(1);
    expect((await list({ category: "SCHOOL" })).items).toHaveLength(1);
    expect((await list({ search: "note 1" })).items).toHaveLength(11);
    expect(await list({})).toMatchObject({ hasMore: true, page: 1 });
    expect((await list({ page: 2 })).items).toHaveLength(1);
    expect((await list({ type: "nonsense", page: "-4" })).items).toHaveLength(24);
  });

  it("shows each person only the actions they may take", async () => {
    await share("ana");
    const can = async (who: Who) => (await as(who, () => listShared())).items[0].can;
    expect(await can("ana")).toEqual({ edit: true, delete: true, pin: false, download: true });
    expect(await can("ben")).toEqual({ edit: false, delete: false, pin: false, download: true });
    for (const who of ["chief", "coChief", "hidden"] as const)
      expect(await can(who)).toEqual({ edit: false, delete: true, pin: true, download: true });
  });
});
