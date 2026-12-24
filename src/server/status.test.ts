// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({ members: [] as any[], devices: [] as any[], signals: [] as any[], db: {} as any }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma/client", () => ({ prisma: m.db }));

const FAMILY = "family";
const install = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
Object.assign(m.db, {
  familyMember: {
    findMany: async ({ where, select }: any) => {
      const since = select.user.select.devices.where.heartbeatAt.gt;
      return m.members
        .filter((row) => row.familyId === where.familyId && row.status === where.status)
        .map((row) => ({
          id: row.id,
          internalRole: row.role,
          chosenStatus: row.chosen ? { ...row.chosen } : null,
          user: {
            settings: row.settings ?? null,
            devices: m.devices.filter((d) => d.userId === `user-${row.id}` && d.heartbeatAt > since).map((d) => ({ ...d })),
          },
        }));
    },
  },
  userDevice: {
    findUnique: async ({ where: { userId_installId: key } }: any) =>
      m.devices.find((d) => d.userId === key.userId && d.installId === key.installId) ?? null,
    findMany: async ({ where, skip }: any) =>
      m.devices.filter((d) => d.userId === where.userId).sort((a, b) => b.heartbeatAt - a.heartbeatAt).slice(skip),
    updateMany: async ({ where, data }: any) => Object.assign(m.devices.find((d) => d.id === where.id), data),
    createMany: async ({ data }: any) => m.devices.push(...data.map((d: any) => ({ id: crypto.randomUUID(), ...d }))),
    deleteMany: async ({ where }: any) => {
      m.devices = m.devices.filter((d) =>
        where.id ? !where.id.in.includes(d.id) : d.userId !== where.userId || (where.installId && d.installId !== where.installId),
      );
    },
  },
  memberStatus: {
    findUnique: async ({ where }: any) => m.members.find((row) => row.id === where.memberId)?.chosen ?? null,
    upsert: async ({ where, create }: any) => {
      const { memberId: _id, ...chosen } = create;
      m.members.find((row) => row.id === where.memberId).chosen = chosen;
    },
    deleteMany: async ({ where }: any) => {
      m.members.find((row) => row.id === where.memberId).chosen = null;
    },
  },
  $executeRaw: async (...args: any[]) => m.signals.push(args),
});

const { beat, browserName, chooseStatus, forgetDevice, mayShareTyping, readStatuses, sharingChanged } = await import("./status");
const as = (id: string) => {
  const row = m.members.find((entry) => entry.id === id);
  return { familyId: row.familyId, memberId: id, internalRole: row.role, user: { id: `user-${id}` } } as any;
};
const on = (id: string, extra = {}, n = 1) => beat(as(id), { install: install(n), platform: "web", foreground: true, idle: 0, ...extra });
const choose = (id: string, extra = {}) => chooseStatus(as(id), { mode: "BUSY", emoji: null, message: null, clear: "never", ...extra });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T12:00:00Z") });
  m.devices = [];
  m.signals = [];
  m.members = [
    { id: "ana", role: "MEMBER" },
    { id: "ben", role: "FAMILY_CHIEF" },
    { id: "hidden", role: "HIDDEN_ADMIN" },
    { id: "hidden2", role: "HIDDEN_ADMIN" },
    { id: "gone", role: "MEMBER", status: "DISABLED" },
    { id: "stranger", role: "MEMBER", familyId: "other" },
  ].map((row) => ({ familyId: FAMILY, status: "ACTIVE", chosen: null, ...row }));
});

it("shows who is around to the whole family", async () => {
  await on("ana");
  expect((await readStatuses(as("ben"))).members).toEqual({ ana: { state: "ONLINE", emoji: null, message: null } });
  vi.advanceTimersByTime(5 * 60_000);
  expect((await readStatuses(as("ben"))).members).toEqual({});
});

it("shows a Hidden Admin only to another one, and never by a signal", async () => {
  const me = await on("hidden");
  expect(me.me).toMatchObject({ state: "ONLINE", shared: false, hiddenAdmins: true });
  expect(await choose("hidden", { mode: "DND", message: "secret" })).toMatchObject({ ok: true });
  await sharingChanged(as("hidden"));
  await forgetDevice(as("hidden"), install(1));
  await on("hidden");
  for (const viewer of ["ana", "ben"]) {
    const seen = await readStatuses(as(viewer));
    expect(seen.members).toEqual({});
    expect(JSON.stringify(seen)).not.toMatch(/hidden|HIDDEN|secret/);
  }
  const real = { hidden: { state: "DND", emoji: null, message: "secret" } };
  expect((await readStatuses(as("hidden2"))).members).toEqual(real);
  expect((await readStatuses(as("hidden"))).members).toEqual(real);
  // The role counts as it is now, not as it was when they signed in.
  const before = as("hidden2");
  m.members.find((row) => row.id === "hidden2").role = "MEMBER";
  expect((await readStatuses(before)).members).toEqual({});
  m.members.find((row) => row.id === "hidden2").role = "HIDDEN_ADMIN";
  // One who turned sharing off is hidden from the others too, not from themselves.
  m.members.find((row) => row.id === "hidden").settings = { appearanceJson: { privacy: { shareStatus: false } } };
  expect((await readStatuses(as("hidden2"))).members).toEqual({});
  expect((await readStatuses(as("hidden"))).members).toEqual(real);
  expect(m.signals).toEqual([]);
  expect(mayShareTyping(as("hidden"), {})).toBe(false);
  expect(mayShareTyping(as("ana"), {})).toBe(true);
  expect(mayShareTyping(as("ana"), { privacy: { showPresence: false } })).toBe(false);
});

it("answers the same for a Hidden Admin, sharing turned off and offline", async () => {
  const offline = JSON.stringify((await readStatuses(as("ben"))).members);
  await on("hidden");
  m.members[0].settings = { appearanceJson: { privacy: { shareStatus: false } } };
  await on("ana");
  await choose("ana", { message: "Private" });
  expect(JSON.stringify((await readStatuses(as("ben"))).members)).toBe(offline);
  expect((await readStatuses(as("ana"))).me).toMatchObject({ state: "BUSY", message: "Private", shared: false });
  expect((await readStatuses(as("ana"))).me).not.toHaveProperty("hiddenAdmins");
  expect(m.signals).toEqual([]);
});

it("leaves out removed members and other families", async () => {
  await on("gone");
  await on("stranger");
  expect((await readStatuses(as("ben"))).members).toEqual({});
});

it("only ever changes the caller's own status", async () => {
  await on("ana");
  await on("ben");
  await choose("ana", { memberId: "ben", familyId: "other", userId: "user-ben" });
  const { members } = await readStatuses(as("ben"));
  expect(members.ana.state).toBe("BUSY");
  expect(members.ben.state).toBe("ONLINE");
  // The same installation signed in as someone else stays that person's own.
  expect(m.devices.map((d) => d.userId).sort()).toEqual(["user-ana", "user-ben"]);
});

it("signals without a name, and only when others see a difference", async () => {
  await on("ana");
  expect(m.signals).toHaveLength(1);
  expect(JSON.stringify(m.signals[0])).not.toContain("ana");
  await on("ana", { idle: 30 });
  expect(m.signals).toHaveLength(1);
  await on("ana", { foreground: false });
  expect(m.signals).toHaveLength(2);
  await choose("ana");
  expect(m.signals).toHaveLength(3);
  await forgetDevice(as("ana"), install(1));
  expect(m.signals).toHaveLength(4);
});

it("still works when a signal cannot be sent", async () => {
  const send = m.db.$executeRaw;
  m.db.$executeRaw = async () => Promise.reject(new Error("down"));
  await expect(on("ana")).resolves.toMatchObject({ me: { state: "ONLINE" } });
  m.db.$executeRaw = send;
});

it("stays online while any device is in use", async () => {
  await on("ana", {}, 1);
  await on("ana", { foreground: false }, 2);
  expect((await readStatuses(as("ben"))).members.ana.state).toBe("ONLINE");
  await on("ana", { foreground: false }, 1);
  expect((await readStatuses(as("ben"))).members.ana.state).toBe("AWAY");
});

it("does not let one idle tab undo another tab's activity", async () => {
  await on("ana", { idle: 0 });
  await on("ana", { idle: 3000 });
  expect((await readStatuses(as("ben"))).members.ana.state).toBe("ONLINE");
});

it("clears a status in time", async () => {
  await on("ana");
  const result = await choose("ana", { emoji: "🎧", message: "  Studying \n late ", clear: "30m" });
  expect(result).toMatchObject({ ok: true, data: { me: { clearsAt: "2026-12-24T12:30:00.000Z", message: "Studying late" } } });
  expect(await choose("ana", { mode: "DND", clear: "keep" })).toMatchObject({ data: { me: { clearsAt: "2026-12-24T12:30:00.000Z" } } });
  vi.advanceTimersByTime(30 * 60_000);
  await on("ana");
  expect((await readStatuses(as("ben"))).members.ana).toEqual({ state: "ONLINE", emoji: null, message: null });
  expect(await choose("ana", { clear: "keep" })).toMatchObject({ ok: false });
  expect(await choose("ana", { clear: "today", timeZone: "America/Toronto" })).toMatchObject({ data: { me: { clearsAt: "2026-12-25T05:00:00.000Z" } } });
  expect(await choose("ana", { clear: "today", timeZone: "Nowhere" })).toMatchObject({ ok: false });
  expect(await choose("ana", { mode: "AUTOMATIC" })).toMatchObject({ data: { me: { mode: "AUTOMATIC", clearsAt: null } } });
  expect(m.members[0].chosen).toBeNull();
});

it("checks the message and emoji", async () => {
  for (const emoji of ["👍🏽", "👨‍👩‍👧", "🇨🇦", "❤️", "☕"]) expect((await choose("ana", { emoji })).ok).toBe(true);
  for (const emoji of ["a", "👍👍", "7", "<b>"]) expect((await choose("ana", { emoji })).ok).toBe(false);
  expect((await choose("ana", { message: "x".repeat(80) })).ok).toBe(true);
  expect((await choose("ana", { message: "x".repeat(81) })).ok).toBe(false);
  expect((await choose("ana", { mode: "ONLINE" })).ok).toBe(false);
});

it("keeps at most 20 devices", async () => {
  for (let n = 1; n <= 22; n++) {
    vi.advanceTimersByTime(1000);
    await on("ana", {}, n);
  }
  expect(m.devices).toHaveLength(20);
  expect(m.devices.some((d) => d.installId === install(1))).toBe(false);
  await forgetDevice(as("ana"));
  expect(m.devices).toHaveLength(0);
});

it("refuses a beat that makes no sense", async () => {
  await expect(on("ana", { idle: -1 })).rejects.toThrow();
  await expect(on("ana", { install: "x" })).rejects.toThrow();
});

it("names a browser", () => {
  expect(browserName("Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537 Edg/140")).toBe("Edge on Windows");
  expect(browserName("Mozilla/5.0 (iPhone; CPU iPhone OS 19) Version/19 Safari/604")).toBe("Safari on iOS");
  expect(browserName(null)).toBe("Browser");
});
