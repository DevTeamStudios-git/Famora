// Shared section live integration test: the real server actions, Storage and
// row-level security, with disposable families that are removed afterwards.
// Needs the 20261223* migrations. Run with: pnpm test:integration

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { InternalRole } from "@/lib/authorization/roles";
import { env } from "@/lib/env";

const current = vi.hoisted(() => ({ access: null as unknown }));
vi.mock("@/lib/auth/session", () => ({ getAccessState: async () => current.access }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));

import {
  checkSharedUpload,
  createSharedUpload,
  deleteShared,
  openSharedFile,
  publishShared,
  replaceSharedFile,
  restoreShared,
} from "@/server/actions/shared";
import { getShared, listShared, searchShared } from "@/server/queries/shared";
import { cleanUpShared } from "@/server/shared/cleanup";

const URL = env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const pg = new Client({ connectionString: env.DIRECT_URL });
const families: string[] = [];
const users: string[] = [];
type Person = { access: { familyId: string; memberId: string }; client: SupabaseClient };

async function family() {
  const id = randomUUID();
  families.push(id);
  await pg.query("insert into families (id, name) values ($1, $2)", [id, "Shared test family"]);
  return id;
}
async function person(familyId: string, name: string, internalRole: InternalRole = "MEMBER"): Promise<Person> {
  const email = `shared-${randomUUID()}@famora.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
  const userId = data.user.id;
  users.push(userId);
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const client = createClient(URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const signedIn = await client.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties!.hashed_token });
  if (signedIn.error) throw signedIn.error;
  const memberId = randomUUID();
  await pg.query('insert into users (id, email, "displayName") values ($1, $2, $3)', [userId, email, name]);
  await pg.query(
    `insert into family_members (id, "familyId", "userId", "internalRole", "displayRole", status)
     values ($1, $2, $3, $4, 'MEMBER', 'ACTIVE')`,
    [memberId, familyId, userId, internalRole],
  );
  const membership = { userId, familyId, memberId, internalRole, grants: {}, membershipActive: true };
  const access = { status: "authorized", user: { id: userId, email }, familyId, memberId, internalRole, displayRole: "MEMBER", membership };
  return { client, access };
}
const as = <T>(who: Person, run: () => Promise<T>) => {
  current.access = who.access;
  return run();
};
async function ok<T>(result: Promise<{ ok: true; data: T } | { ok: false; error: string }>) {
  const value = await result;
  if (!value.ok) throw new Error(value.error);
  return value.data;
}
async function upload(name: string, content: string | Uint8Array) {
  const body = typeof content === "string" ? new TextEncoder().encode(content) : content;
  const ticket = await ok(createSharedUpload({ fileName: name, size: body.length }));
  const put = await fetch(ticket.signedUrl, { method: "PUT", body: Buffer.from(body), headers: { "Content-Type": ticket.contentType } });
  expect(put.ok).toBe(true);
  return ticket;
}
const share = async (who: Person, settings: object = {}, name = "page.html", content = "<script>alert(1)</script>") =>
  as(who, async () => {
    const { draftId } = await upload(name, content);
    await ok(checkSharedUpload(draftId));
    return (await ok(publishShared({ draftId, title: "Zebra plan", ...settings }))).id;
  });
const stored = async (id: string) =>
  (await pg.query('select b."storagePath" p from shared_posts s join file_blobs b on b.id = s."blobId" where s.id = $1', [id])).rows[0].p as string;
// Not a download: the CDN may repeat one to the server itself after a deletion.
const inStorage = async (path: string) =>
  (await pg.query("select 1 from storage.objects where bucket_id = 'shared' and name = $1", [path])).rowCount === 1;

describe("the Shared section, live", () => {
  let chief: Person, coChief: Person, ana: Person, ben: Person, outsider: Person;
  beforeAll(async () => {
    await pg.connect();
    const [home, other] = [await family(), await family()];
    [chief, coChief, ana, ben, outsider] = await Promise.all([
      person(home, "Chief", "FAMILY_CHIEF"),
      person(home, "Co-chief", "CO_FAMILY_CHIEF"),
      person(home, "Ana"),
      person(home, "Ben"),
      person(other, "Eve", "FAMILY_CHIEF"),
    ]);
  });
  afterAll(async () => {
    const bucket = admin.storage.from("shared");
    for (const id of families) {
      const { data } = await bucket.list(id, { limit: 1000 });
      if (data?.length) await bucket.remove(data.map((file) => `${id}/${file.name}`));
      await pg.query("delete from families where id = $1", [id]);
      await pg.query('delete from file_blobs where "familyId" = $1', [id]);
    }
    for (const id of users) await admin.auth.admin.deleteUser(id).catch(() => {});
    if (users.length) await pg.query("delete from users where id = any($1::uuid[])", [users]);
    await pg.end();
  });

  it("serves code only as a download of plain bytes", async () => {
    const id = await share(ana);
    for (const mode of ["view", "download"] as const) {
      const { url } = await as(ben, () => ok(openSharedFile({ id, mode })));
      const reply = await fetch(url);
      // Storage itself turns .html into plain text; either way it never runs.
      expect(reply.headers.get("content-type")).toMatch(/^(application\/octet-stream|text\/plain)/);
      expect(reply.headers.get("content-disposition")).toMatch(/^attachment/);
      expect(await reply.text()).toBe("<script>alert(1)</script>");
    }
  });

  it("refuses a disguised program and an overwrite of a checked file", async () => {
    await as(ana, async () => {
      const bad = await upload("a.js", new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0]));
      expect((await checkSharedUpload(bad.draftId)).ok).toBe(false);
      const good = await upload("a.js", "good()");
      await ok(checkSharedUpload(good.draftId));
      await fetch(good.signedUrl, { method: "PUT", body: "evil()", headers: { "Content-Type": good.contentType } });
      const { id } = await ok(publishShared({ draftId: good.draftId, title: "Code" }));
      const { url } = await ok(openSharedFile({ id }));
      expect(await (await fetch(url)).text()).toBe("good()");
    });
  });

  it("gives no client any way into the tables or the bucket", async () => {
    const id = await share(chief);
    const path = await stored(id);
    for (const who of [ben, coChief, chief, outsider]) {
      for (const table of ["shared_posts", "shared_post_audience", "shared_post_versions", "shared_drafts"])
        expect((await who.client.from(table).select("*")).error, table).toBeTruthy();
      expect((await who.client.from("shared_posts").delete().eq("id", id)).error).toBeTruthy();
      expect((await who.client.from("shared_posts").update({ deletedAt: new Date().toISOString() }).eq("id", id)).error).toBeTruthy();
      const bucket = who.client.storage.from("shared");
      expect((await bucket.download(path)).error).toBeTruthy();
      expect((await bucket.createSignedUrl(path, 60)).error).toBeTruthy();
      expect((await bucket.upload(path, "evil", { upsert: true, contentType: "application/octet-stream" })).error).toBeTruthy();
      expect((await bucket.upload(`${chief.access.familyId}/new.js`, "evil", { contentType: "application/octet-stream" })).error).toBeTruthy();
      await bucket.remove([path]);
      expect((await bucket.list(chief.access.familyId)).data ?? []).toEqual([]);
    }
    expect((await as(ben, () => deleteShared(id))).ok).toBe(false);
    const { url } = await as(ben, () => ok(openSharedFile({ id })));
    expect((await fetch(url)).status).toBe(200); // still there
  });

  it("lets chiefs delete and restore, and hides restricted posts from them", async () => {
    const open = await share(ana);
    for (const who of [chief, coChief]) {
      await as(who, () => ok(deleteShared(open)));
      await expect(as(ana, () => getShared(open))).rejects.toThrow();
      await as(who, () => ok(restoreShared(open)));
    }
    const secret = await share(ana, { title: "Quokka party", audience: "MEMBERS", memberIds: [ben.access.memberId] });
    for (const who of [chief, coChief, outsider]) {
      expect((await as(who, () => listShared())).items.map((item) => item.id)).not.toContain(secret);
      expect(await as(who, () => searchShared("quokka"))).toEqual([]);
      expect((await as(who, () => openSharedFile({ id: secret }))).ok).toBe(false);
      expect((await as(who, () => deleteShared(secret))).ok).toBe(false);
      const { data } = await who.client.from("notifications").select("body");
      expect(JSON.stringify(data)).not.toContain("Quokka");
    }
    expect(await as(ben, () => searchShared("quokka"))).toEqual([{ id: secret, title: "Quokka party" }]);
  });

  it("keeps a replaced file, then purges it and deleted posts", async () => {
    const id = await share(ana);
    const oldPath = await stored(id);
    await as(ana, async () => {
      const { draftId } = await upload("page.css", "a{}");
      await ok(checkSharedUpload(draftId));
      await ok(replaceSharedFile(id, draftId));
      const [version] = (await getShared(id)).versions;
      expect((await ok(openSharedFile({ id, versionId: version.id }))).name).toBe("page.html");
    });
    const newPath = await stored(id);
    const { url } = await as(ben, () => ok(openSharedFile({ id })));
    expect((await fetch(url)).status).toBe(200);
    await pg.query(`update shared_post_versions set "expiresAt" = now() - interval '1 day' where "postId" = $1`, [id]);
    await cleanUpShared(ana.access.familyId);
    expect([await inStorage(oldPath), await inStorage(newPath)]).toEqual([false, true]);
    await as(ana, () => ok(deleteShared(id)));
    await pg.query(`update shared_posts set "deletedAt" = now() - interval '31 days' where id = $1`, [id]);
    await cleanUpShared(ana.access.familyId);
    expect((await pg.query("select 1 from shared_posts where id = $1", [id])).rowCount).toBe(0);
    expect(await inStorage(newPath)).toBe(false);
    expect((await fetch(url)).ok).toBe(false); // a link handed out earlier dies too
  });
});
