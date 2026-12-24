// Who hears of what, in which language. The database is a small in-memory
// stand-in; the rules are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
const m = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, db: {} as Row, access: {} as Row }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/push/deliver", () => ({ deliverPushes: async () => {} }));
vi.mock("@/lib/prisma/client", () => ({ prisma: m.db }));
vi.mock("@/server/conversation-access", () => ({
  conversationAccess: async (id: string) => {
    const conversation = m.tables.conversation.find((row) => row.id === id);
    const inside = m.tables.conversationMember.some((row) => row.conversationId === id && row.memberId === m.access.memberId);
    return conversation && (conversation.type === "FAMILY_CHAT" || inside) ? { conversation } : null;
  },
}));

import { messageDeleted, messageEdited, mentionable, notifyMessage, notifyReaction, reactionRemoved } from "@/server/chat-notifications";
import { eventAdded, eventCancelled, eventChanged } from "@/server/event-notifications";
import { markRead, notifyFamily } from "@/server/notifications";
import {
  changeNotificationSettings,
  listNotifications,
  liveNotifications,
  muteConversation,
  muteOf,
  readNotifications,
  readNotificationSettings,
} from "@/server/notification-settings";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FAMILY = uuid(1);
const CHAT = { id: uuid(100), type: "FAMILY_CHAT" as const, familyId: FAMILY };
const DM = { id: uuid(101), type: "DM" as const, familyId: FAMILY };
const id = { ana: uuid(11), ben: uuid(12), cleo: uuid(13), gone: uuid(14), hidden: uuid(15), stranger: uuid(16) };
type Who = keyof typeof id;
const actor = (who: Who) => ({ memberId: id[who], user: { id: `user-${who}` } });
const as = (who: Who) => (m.access = { status: "authorized", familyId: FAMILY, ...actor(who) }) as any;
const told = () => m.tables.notification.map((row) => row.userId.slice(5)).sort();
const of = (who: Who) => m.tables.notification.filter((row) => row.userId === `user-${who}`);

function matches(table: string, row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (want === undefined) return true;
    if (key === "AND") return [want].flat().every((part: Row) => matches(table, row, part));
    if (key === "OR") return want.some((part: Row) => matches(table, row, part));
    if (key.includes("_")) return matches(table, row, want);
    if (key === "conversation") return matches("conversation", m.tables.conversation.find((other) => other.id === row.conversationId)!, want);
    if (key === "conversationMemberships")
      return m.tables.conversationMember.some((other) => other.memberId === row.id && matches("conversationMember", other, want.some));
    if (key === "user" && want.memberships)
      return !m.tables.familyMember.some((other) => other.userId === row.userId && matches("familyMember", other, want.memberships.none));
    const have = row[key] ?? null;
    if (want === null || typeof want !== "object" || want instanceof Date) return have === want;
    if (want.path) return (have?.[want.path[0]] ?? null) === want.equals;
    return Object.entries(want).every(([op, value]: [string, any]) => {
      if (op === "in") return value.includes(have);
      if (op === "not") return have !== value;
      if (op === "startsWith") return String(have ?? "").startsWith(value);
      throw new Error(`The test database can't do ${table}.${key} ${op}`);
    });
  });
}
const withRelations = (table: string, row: Row): Row =>
  table === "conversationMember"
    ? {
        ...row,
        conversation: {
          ...m.tables.conversation.find((other) => other.id === row.conversationId),
          members: m.tables.conversationMember
            .filter((other) => other.conversationId === row.conversationId)
            .map((other) => ({ ...other, member: m.tables.familyMember.find((member) => member.id === other.memberId) })),
        },
      }
    : { ...row };
let clock = 0;
for (const table of [
  "familyMember", "userNotificationPreference", "notification", "conversation", "conversationMember", "message",
  "messageMention", "calendarEvent", "userSettings", "memberStatus", "userDevice", "pushOutbox",
]) {
  const rows = (where?: Row) => m.tables[table].filter((row) => matches(table, row, where));
  const one = async ({ where }: Row) => (rows(where)[0] ? withRelations(table, rows(where)[0]) : null);
  const add = (data: Row) => {
    const row = { id: uuid(1000 + ++clock), createdAt: new Date(Date.UTC(2026, 11, 24, 12, 0, clock)), readAt: null, ...data };
    m.tables[table].push(row);
    return row;
  };
  m.db[table] = {
    findMany: async ({ where, orderBy, take }: Row) => {
      const found = rows(where).map((row) => withRelations(table, row));
      if (orderBy?.createdAt) found.reverse();
      return found.slice(0, take);
    },
    findUnique: one,
    findUniqueOrThrow: one,
    count: async ({ where }: Row) => rows(where).length,
    createMany: async ({ data }: Row) => ({ count: data.map(add).length }),
    updateMany: async ({ where, data }: Row) => ({ count: rows(where).map((row) => Object.assign(row, data)).length }),
    deleteMany: async ({ where }: Row) => {
      const gone = rows(where);
      m.tables[table] = m.tables[table].filter((row) => !gone.includes(row));
      return { count: gone.length };
    },
    upsert: async ({ where, create, update }: Row) => {
      const [row] = rows(where);
      return row ? Object.assign(row, update) : add(create);
    },
  };
}
const db = m.db as any;

const LANGUAGE: Partial<Record<Who, string>> = { ben: "fr", cleo: "de" };
beforeEach(() => {
  for (const table of Object.keys(m.db)) m.tables[table] = [];
  clock = 0;
  m.tables.familyMember = (Object.keys(id) as Who[]).map((who) => ({
    id: id[who],
    userId: `user-${who}`,
    familyId: who === "stranger" ? uuid(2) : FAMILY,
    status: who === "gone" ? "REMOVED" : "ACTIVE",
    internalRole: who === "hidden" ? "HIDDEN_ADMIN" : "MEMBER",
    grants: [],
    user: { displayName: who[0].toUpperCase() + who.slice(1), language: LANGUAGE[who] ?? "en", settings: null },
  }));
  m.tables.conversation = [{ ...CHAT, title: null }, { ...DM, title: null }];
  // Someone who left keeps their row, but must hear nothing.
  m.tables.conversationMember = (["ana", "ben", "gone"] as const).map((who) => ({
    conversationId: DM.id, memberId: id[who], muted: false, mutedUntil: null,
  }));
});
const member = (who: Who) => m.tables.familyMember.find((row) => row.id === id[who])!;
const chatLevel = (who: Who, chat: string) => (member(who).user.settings = { notificationsJson: { chat } });
const turnOff = (who: Who, category: string) =>
  m.tables.userNotificationPreference.push({ userId: `user-${who}`, familyId: FAMILY, category, channel: "IN_APP", enabled: false });
let count = 0;
const say = async (who: Who, conversation: typeof CHAT | typeof DM, body: string, extra: Row = {}) => {
  const message = { id: uuid(500 + ++count), body, type: "TEXT", senderMemberId: id[who], deletedAt: null, ...extra };
  m.tables.message.push(message);
  await notifyMessage(db, conversation, actor(who), message as any);
  return message as any;
};

describe("messages", () => {
  it("tells only the others in a direct conversation, in their own language", async () => {
    const { id: messageId } = await say("ana", DM, "Hello");
    expect(told()).toEqual(["ben"]);
    expect(of("ben")[0]).toMatchObject({
      type: "NEW_DM", title: "Ana", body: "Hello", link: `/dms?conversation=${DM.id}&message=${messageId}`,
    });
    await say("ana", DM, "", { type: "VOICE" });
    expect(of("ben")).toHaveLength(1);
    expect(of("ben")[0].body).toBe("Message vocal");
  });

  it("keeps one line per conversation and counts it", async () => {
    await say("ana", DM, "One");
    await say("ana", DM, "Two");
    await say("ana", DM, "Three");
    expect(of("ben")).toHaveLength(1);
    expect(of("ben")[0]).toMatchObject({ body: "Three", data: { count: 3 } });
  });

  it("follows each member's family chat level", async () => {
    await say("ana", CHAT, "Good morning");
    expect(told()).toEqual([]); // Mentions and replies only, unless chosen otherwise.
    chatLevel("ben", "all");
    chatLevel("cleo", "none");
    await say("ana", CHAT, "Good morning @Ben and @Cleo");
    expect(told()).toEqual(["ben"]);
  });

  it("tells people who are mentioned or answered", async () => {
    const question = await say("ben", CHAT, "Who is coming?");
    await say("ana", CHAT, "Me, and @cleo too", { replyToId: question.id });
    expect(told()).toEqual(["ben", "cleo"]);
    expect(of("ben")[0].type).toBe("REPLY");
    expect(of("cleo")[0].type).toBe("MENTION");
    expect(of("ben")[0].title).not.toBe(of("cleo")[0].title);
    expect(m.tables.messageMention).toMatchObject([{ memberId: id.cleo, label: "Cleo" }]);
  });

  it("never offers or finds a hidden admin in family chat", async () => {
    expect((await mentionable(db, CHAT)).map((person) => person.name)).toEqual(["Ana", "Ben", "Cleo"]);
    await say("ana", CHAT, "Hi @Hidden and @Gone and @Stranger");
    expect(told()).toEqual([]);
    expect(m.tables.messageMention).toEqual([]);
  });

  it("stays out of muted conversations until the mute ends", async () => {
    const row = m.tables.conversationMember.find((other) => other.memberId === id.ben)!;
    Object.assign(row, { muted: true, mutedUntil: null });
    await say("ana", DM, "Hello @Ben");
    expect(told()).toEqual([]);
    row.mutedUntil = new Date(Date.now() - 1000);
    await say("ana", DM, "Hello again");
    expect(told()).toEqual(["ben"]);
  });

  it("needs the permission to read", async () => {
    member("ben").grants = [{ permission: "dms.read", granted: false }];
    await say("ana", DM, "Hello");
    expect(told()).toEqual([]);
  });

  it("forgets the old words of an edited message, and tells only who is newly named", async () => {
    chatLevel("ben", "all");
    const message = await say("ana", CHAT, "Old words");
    message.body = "New words @Cleo";
    await messageEdited(db, CHAT, actor("ana"), message);
    expect(of("ben")[0].body).toBe("New words @Cleo");
    expect(of("cleo")).toHaveLength(1);
    await messageEdited(db, CHAT, actor("ana"), message);
    expect(of("cleo")).toHaveLength(1);
  });

  it("forgets a deleted message, but keeps a line that stands for others", async () => {
    const only = await say("ana", DM, "Secret");
    await messageDeleted(db, DM, only.id);
    expect(of("ben")).toEqual([]);
    await say("ana", DM, "First");
    const last = await say("ana", DM, "Secret");
    await messageDeleted(db, DM, last.id);
    expect(of("ben")).toHaveLength(1);
    expect(of("ben")[0].body).toBeNull();
  });

  it("tells the author about a reaction, and takes it back", async () => {
    const message = await say("ana", DM, "Dinner at six");
    m.tables.notification = [];
    await notifyReaction(db, DM, actor("ben"), message.id, "👍");
    expect(told()).toEqual(["ana"]);
    expect(of("ana")[0].title).toContain("👍");
    await reactionRemoved(db, DM, actor("ben"), message.id);
    expect(told()).toEqual([]);
    await notifyReaction(db, DM, actor("ana"), message.id, "👍");
    expect(told()).toEqual([]);
    turnOff("ana", "reactions");
    await notifyReaction(db, DM, actor("ben"), message.id, "👍");
    expect(told()).toEqual([]);
  });
});

describe("family news", () => {
  const news = (extra: Row = {}) =>
    notifyFamily(db, {
      familyId: FAMILY, actorUserId: "user-ana", category: "polls", type: "POLL_CREATED",
      text: (t: (key: string) => string) => ({ title: t("New event") }), link: "/tools/polls?item=1", ...extra,
    } as any);

  it("reaches active members of the family, never the author", async () => {
    await news();
    expect(told()).toEqual(["ben", "cleo", "hidden"]);
  });
  it("respects each category's switch, except for security alerts", async () => {
    for (const category of ["events", "tasks", "announcements", "polls", "shared", "files", "games"]) {
      m.tables.notification = [];
      turnOff("ben", category);
      await news({ category });
      expect(told()).toEqual(["cleo", "hidden"]);
    }
    m.tables.notification = [];
    turnOff("ben", "security");
    await news({ category: "security" });
    expect(told()).toContain("ben");
  });
  it("is written in each reader's language", async () => {
    await news({ actorUserId: undefined });
    const titles = [of("ana"), of("ben"), of("cleo")].map(([row]) => row.title);
    expect(titles[0]).toBe("New event");
    expect(new Set(titles).size).toBe(3);
  });
});

describe("events", () => {
  const event = (patch: Row = {}) => {
    const row = {
      id: uuid(300), familyId: FAMILY, title: "Dentist", visibility: "FAMILY", createdByMemberId: id.ana, recurrenceRule: null, allDay: false,
      startAt: new Date(Date.now() + 86_400_000), endAt: new Date(Date.now() + 90_000_000), location: null, attendees: [] as Row[], ...patch,
    };
    m.tables.calendarEvent = [row];
    return row;
  };
  it("reach everyone, or only the people invited to a private one", async () => {
    await eventAdded(db, actor("ana"), event().id);
    expect(told()).toEqual(["ben", "cleo", "hidden"]);
    m.tables.notification = [];
    await eventAdded(db, actor("ana"), event({ visibility: "PRIVATE", attendees: [{ memberId: id.cleo }] }).id);
    expect(told()).toEqual(["cleo"]);
  });
  it("say nothing about the past or about a new colour", async () => {
    await eventAdded(db, actor("ana"), event({ endAt: new Date(Date.now() - 1000) }).id);
    const row = event();
    await eventChanged(db, actor("ana"), { ...row, color: "red" } as any, new Set());
    expect(told()).toEqual([]);
  });
  it("tell of changes once, and take the title away from who can't see it any more", async () => {
    const row = event();
    const before = { ...row, title: "Doctor" } as any;
    await eventAdded(db, actor("ana"), row.id);
    await eventChanged(db, actor("ana"), before, new Set());
    await eventChanged(db, actor("ana"), before, new Set());
    expect(of("ben")).toHaveLength(2);
    Object.assign(row, { visibility: "PRIVATE", attendees: [{ memberId: id.cleo }] });
    await eventChanged(db, actor("ana"), { ...row, visibility: "FAMILY" } as any, new Set([id.cleo]));
    expect(of("ben")).toEqual([]);
    expect(of("cleo")).toHaveLength(2);
  });
  it("tell of a cancelled one and forget the rest", async () => {
    const row = event();
    await eventAdded(db, actor("ana"), row.id);
    await eventCancelled(db, actor("ana"), row.id);
    expect(of("ben")).toHaveLength(1);
    expect(of("ben")[0]).toMatchObject({ link: "/agenda", body: "Dentist" });
  });
});

describe("a member's own notifications and settings", () => {
  it("lists, counts and reads only their own", async () => {
    await say("ana", DM, "Hello");
    await notifyFamily(db, {
      familyId: FAMILY, category: "tasks", type: "TASK_ASSIGNED", text: () => ({ title: "Task" }), link: "/tasks", memberIds: [id.ben, id.cleo],
    });
    const ben = as("ben");
    expect(await listNotifications(ben)).toHaveLength(2);
    expect(await liveNotifications(ben)).toMatchObject({ unread: 2, latest: [{ title: "Task", banner: true }, { conversationId: DM.id }] });
    expect(await readNotifications(ben, { conversationId: DM.id })).toMatchObject({ unread: 1 });
    // Someone else's id changes nothing.
    await readNotifications(ben, { id: of("cleo")[0].id });
    expect(of("cleo")[0].readAt).toBeNull();
    expect(await readNotifications(ben, { all: true })).toEqual({ unread: 0, latest: [] });
    expect(of("cleo")[0].readAt).toBeNull();
    await expect(readNotifications(ben, {})).rejects.toThrow();
  });

  it("keeps quiet with do not disturb, but still collects", async () => {
    m.tables.memberStatus.push({ memberId: id.ben, mode: "DND", clearsAt: null });
    await say("ana", DM, "Hello");
    expect(await liveNotifications(as("ben"))).toMatchObject({ unread: 1, latest: [{ banner: false }] });
    m.tables.memberStatus[0].clearsAt = new Date(Date.now() - 1000);
    expect(await liveNotifications(as("ben"))).toMatchObject({ latest: [{ banner: true }] });
  });

  it("saves one change at a time and refuses bad ones", async () => {
    const ben = as("ben");
    expect(await readNotificationSettings(ben)).toMatchObject({ chat: "mentions", quiet: { enabled: false }, muted: [] });
    await changeNotificationSettings(ben, { chat: "all" });
    await changeNotificationSettings(ben, { category: "dms", enabled: false });
    const quiet = { enabled: true, start: "21:00", end: "06:30", days: [1, 2], timeZone: "Europe/Paris", allowDirect: true };
    expect(await changeNotificationSettings(ben, { quiet })).toMatchObject({
      ok: true, data: { chat: "all", categories: { dms: false, tasks: true }, quiet },
    });
    for (const bad of [
      null, {}, { chat: "loud" }, { category: "security", enabled: false }, { quiet: { ...quiet, timeZone: "Mars/Base" } },
      { quiet: { ...quiet, end: "21:00" } }, { quiet: { ...quiet, days: [] } }, { quiet: { ...quiet, start: "25:00" } },
    ])
      expect(await changeNotificationSettings(ben, bad)).toMatchObject({ ok: false });
    expect(await readNotificationSettings(as("cleo"))).toMatchObject({ chat: "mentions", categories: { dms: true } });
  });

  it("mutes a conversation for one member, who has to be in it", async () => {
    const ben = as("ben");
    expect(await muteConversation(ben, DM.id, "8h")).toMatchObject({ ok: true, data: { muted: true, until: expect.any(String) } });
    expect(await readNotificationSettings(ben)).toMatchObject({ muted: [{ id: DM.id, name: "Ana, Gone" }] });
    expect(await muteConversation(ben, CHAT.id, "forever")).toMatchObject({ data: { until: null } });
    expect(await muteOf(ben, CHAT.id)).toEqual({ until: null });
    expect(await muteOf(as("ana"), DM.id)).toBeNull();
    expect(await muteConversation(ben, DM.id, null)).toMatchObject({ data: { muted: false } });
    expect(await muteOf(ben, DM.id)).toBeNull();
    expect(await muteConversation(as("cleo"), DM.id, "1h")).toMatchObject({ ok: false });
    expect(await muteConversation(as("cleo"), CHAT.id, "2h")).toMatchObject({ ok: false });
  });
});

describe("phones", () => {
  const queued = () => m.tables.pushOutbox.map((row) => [row.kind, row.userId.slice(5)]);
  const phone = (who: Who) => {
    m.tables.familyMember.find((row) => row.id === id[who])!.user.devices = [{ id: `phone-${who}` }];
    m.tables.userDevice.push({ userId: `user-${who}`, pushToken: `token-${who}` });
  };
  beforeEach(() => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", JSON.stringify({ project_id: "p", client_email: "a@example.test", private_key: "k" }));
    for (const member of m.tables.familyMember) member.user.devices = [];
    phone("ben");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("queues only for others who have one, and takes it back once read", async () => {
    phone("ana");
    await say("ana", DM, "Hello");
    await say("ben", DM, "Hi");
    expect(queued()).toEqual([["show", "ben"], ["show", "ana"]]);
    expect(m.tables.pushOutbox[0].notificationId).toBe(of("ben")[0].id);
    await markRead(db, { userId: "user-ben" });
    await markRead(db, { userId: "user-ben" });
    expect(m.tables.pushOutbox.slice(2)).toMatchObject([{ kind: "clear", userId: "user-ben", tag: `conv:${DM.id}` }]);
  });
  it("can be on while the list in the app is off, and the other way around", async () => {
    m.tables.userNotificationPreference.push({ userId: "user-ben", familyId: FAMILY, category: "dms", channel: "IN_APP", enabled: false });
    await say("ana", DM, "Hello");
    expect(queued()).toEqual([["show", "ben"]]);
    expect(await liveNotifications(as("ben"))).toMatchObject({ unread: 0, latest: [] });
    m.tables.pushOutbox = [];
    m.tables.userNotificationPreference = [{ userId: "user-ben", familyId: FAMILY, category: "dms", channel: "PUSH", enabled: false }];
    await say("ana", DM, "Again");
    expect(queued()).toEqual([]);
    expect(await liveNotifications(as("ben"))).toMatchObject({ unread: 1 });
  });
  it("queues nothing without a service account", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "");
    await say("ana", DM, "Hello");
    expect(told()).toEqual(["ben"]);
    expect(queued()).toEqual([]);
  });
});
