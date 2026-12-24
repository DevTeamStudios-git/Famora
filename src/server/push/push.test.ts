// @vitest-environment node
// What Firebase is asked to bring to a phone, and when nothing is sent at all.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isDirect, pushGroup, pushLevel, DEFAULT_QUIET } from "@/lib/notifications/settings";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  rows: [] as any[],
  claims: 0,
  dead: [] as any[],
  kept: [] as any[],
  asked: [] as any[],
  answer: (() => ({ status: 200 })) as (token: string) => { status: number; body?: unknown },
}));
vi.mock("server-only", () => ({}));
vi.mock("google-auth-library", () => ({
  JWT: class {
    getAccessToken = async () => ({ token: "access" });
  },
}));
vi.mock("@/lib/prisma/client", () => ({
  prisma: {
    $queryRaw: async () => (m.claims++ ? [] : m.rows.map(({ id }) => ({ id }))),
    pushOutbox: {
      findMany: async ({ where }: any) => m.rows.filter((row) => where.id.in.includes(row.id)),
      updateMany: async (change: any) => m.kept.push(change),
      deleteMany: async ({ where }: any) => (m.rows = m.rows.filter((row) => row.id !== where.id)),
    },
    userDevice: { updateMany: async (change: any) => m.dead.push(change) },
  },
}));

import { POST } from "@/app/api/jobs/push/route";
import { deliverPushes } from "@/server/push/deliver";

const device = (id: string, patch = {}) => ({
  id, pushToken: `token-${id}`, foreground: false, heartbeatAt: null, lastActiveAt: null, ...patch,
});
const row = (patch: any = {}, item: any = {}, user: any = {}) => ({
  id: "row", kind: "show", userId: "ben", familyId: "family", tag: null, sentTo: [], attempts: 1, createdAt: new Date(),
  notification: {
    id: "n1", type: "NEW_DM", title: "Ana", body: "Bonjour", link: "/dms?conversation=c1", groupKey: "conv:c1", data: { count: 1 },
    readAt: null, createdAt: new Date(), ...item,
  },
  user: {
    language: "fr", settings: null, devices: [device("a")],
    memberships: [{ familyId: "family", status: "ACTIVE", chosenStatus: null }], ...user,
  },
  ...patch,
});
const send = async (...rows: any[]) => {
  m.rows = rows;
  await deliverPushes();
  return m.asked;
};
beforeEach(() => {
  Object.assign(m, { rows: [], claims: 0, dead: [], kept: [], asked: [], answer: () => ({ status: 200 }) });
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: "p", client_email: "a@example.test", private_key: "k" });
  process.env.FAMORA_CRON_SECRET = "right";
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { message } = JSON.parse(String(init.body));
    m.asked.push(message);
    const { status, body } = m.answer(message.token);
    return new Response(JSON.stringify(body ?? {}), { status });
  });
});

describe("a notification for a phone", () => {
  it("is in the member's language, and says how much a locked phone may show", async () => {
    const [message] = await send(row({}, { data: { count: 3 } }));
    expect(message).toMatchObject({
      token: "token-a",
      android: { priority: "HIGH" },
      data: { to: "ben", title: "Ana", body: "Bonjour", count: "3 messages", hidden: "Nouvelle notification", lock: "sender", group: "messages" },
    });
    // Firebase takes nothing but text, and shows nothing by itself.
    expect(Object.values(message.data).every((value) => typeof value === "string")).toBe(true);
    expect(message.notification).toBeUndefined();
    expect(m.rows).toEqual([]);
  });
  it("is not sent when read, too old, or for someone who left", async () => {
    await send(row({}, { readAt: new Date() }));
    m.claims = 0;
    await send(row({ createdAt: new Date(Date.now() - 7 * 3_600_000) }));
    m.claims = 0;
    await send(row({}, {}, { memberships: [{ familyId: "family", status: "REMOVED", chosenStatus: null }] }));
    m.claims = 0;
    await send(row({}, {}, { memberships: [{ familyId: "other", status: "ACTIVE", chosenStatus: null }] }));
    expect(m.asked).toEqual([]);
    expect(m.rows).toEqual([]);
  });
  it("obeys the switch for all phones, except for security alerts", async () => {
    const off = { settings: { notificationsJson: { push: false }, quietHoursJson: null } };
    await send(row({}, {}, off), row({ id: "alert" }, { type: "SECURITY_ALERT", groupKey: null }, off));
    expect(m.asked.map((message) => message.data.group)).toEqual(["security"]);
  });
  it("is silent for someone busy and absent with do not disturb", async () => {
    const mode = (value: string, clearsAt: Date | null = null) => ({
      memberships: [{ familyId: "family", status: "ACTIVE", chosenStatus: { mode: value, clearsAt } }],
    });
    const poll = { type: "POLL_CREATED", link: "/tools/polls" };
    expect((await send(row({}, poll, mode("BUSY"))))[0]).toMatchObject({ android: { priority: "NORMAL" }, data: { silent: "1" } });
    Object.assign(m, { claims: 0, asked: [] });
    expect(await send(row({}, {}, mode("DND")))).toEqual([]);
    m.claims = 0;
    expect(await send(row({}, {}, mode("DND", new Date(Date.now() - 1000))))).toHaveLength(1);
  });
  it("is tried again only where it failed", async () => {
    m.answer = (token) => ({ status: token === "token-b" ? 503 : 200 });
    await send(row({}, {}, { devices: [device("a"), device("b")] }));
    expect(m.kept).toEqual([{ where: { id: "row" }, data: { sentTo: { push: ["a"] } } }]);
    expect(m.rows).toHaveLength(1);
    Object.assign(m, { claims: 0, asked: [], answer: () => ({ status: 200 }) });
    await send(row({ sentTo: ["a"] }, {}, { devices: [device("a"), device("b")] }));
    expect(m.asked.map((message) => message.token)).toEqual(["token-b"]);
  });
  it("forgets an address that no longer exists", async () => {
    m.answer = () => ({ status: 404, body: { error: { details: [{ errorCode: "UNREGISTERED" }] } } });
    await send(row());
    expect(m.dead).toEqual([{ where: { id: "a", pushToken: "token-a" }, data: { pushToken: null } }]);
    expect(m.rows).toEqual([]);
  });
  it("waits for someone who is using Famora elsewhere", async () => {
    vi.useFakeTimers();
    const using = { devices: [device("a"), device("web", { pushToken: null, foreground: true, heartbeatAt: new Date(), lastActiveAt: new Date() })] };
    const waiting = send(row({}, {}, using));
    await vi.advanceTimersByTimeAsync(3000);
    expect(m.asked).toEqual([]);
    m.rows[0].notification.readAt = new Date();
    await vi.advanceTimersByTimeAsync(2000);
    await waiting;
    expect(m.asked).toEqual([]);
    vi.useRealTimers();
  });
  it("needs a service account, and never prints a broken one", async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT = "{secret";
    expect(await send(row())).toEqual([]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret");
  });
});

describe("the timer's address", () => {
  const call = (authorization?: string) =>
    POST(new Request("https://famora.test/api/jobs/push", { method: "POST", headers: authorization ? { authorization } : {} }));
  it("only answers to the secret", async () => {
    m.rows = [row()];
    for (const wrong of [undefined, "right", "Bearer wrong", "Bearer "]) expect((await call(wrong)).status).toBe(404);
    expect(m.asked).toEqual([]);
    expect((await call("Bearer right")).status).toBe(204);
    expect(m.asked).toHaveLength(1);
    delete process.env.FAMORA_CRON_SECRET;
    expect((await call("Bearer ")).status).toBe(404);
    expect((await call("Bearer undefined")).status).toBe(404);
  });
});

describe("the rules for phones", () => {
  it("puts every kind in a group", () => {
    expect(["NEW_DM", "MENTION", "GAME_YOUR_TURN", "SECURITY_ALERT", "EVENT_REMINDER", "POLL_CREATED"].map(pushGroup)).toEqual([
      "messages", "messages", "games", "security", "reminders", "family",
    ]);
  });
  it("tells a direct message from a reaction to one", () => {
    expect(isDirect({ type: "NEW_DM", link: "/dms?conversation=1" })).toBe(true);
    expect(isDirect({ type: "REACTION", link: "/dms?conversation=1" })).toBe(false);
    expect(isDirect({ type: "MENTION", link: "/chat?message=1" })).toBe(false);
    expect(isDirect({ type: "POLL_CREATED", link: null })).toBe(false);
  });
  it("lets quiet hours win over busy", () => {
    const quiet = { ...DEFAULT_QUIET, enabled: true, start: "00:00", end: "23:59" };
    const noon = new Date("2026-12-24T12:00:00Z");
    const news = { type: "POLL_CREATED", direct: false };
    expect(pushLevel(news, { mode: "BUSY", quiet }, noon)).toBe("none");
    expect(pushLevel(news, { mode: "BUSY", quiet: DEFAULT_QUIET }, noon)).toBe("silent");
    expect(pushLevel(news, { mode: "AWAY", quiet: DEFAULT_QUIET }, noon)).toBe("loud");
  });
});
