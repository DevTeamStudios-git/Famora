import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma/client";
import type { AccessState } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import {
  CATEGORIES,
  type Category,
  CHAT_LEVELS,
  DEFAULT_QUIET,
  isMuted,
  mayInterrupt,
  MUTE_CHOICES,
  muteEnd,
  type LiveNotifications,
  type NotificationItem,
  type NotificationSettings,
  isDirect,
  LOCK_SCREENS,
  PUSH_STARTS_OFF,
} from "@/lib/notifications/settings";
import { conversationAccess } from "@/server/conversation-access";
import { conversationKey } from "@/server/chat-notifications";
import { choicesOf, quietOf, quietSchema } from "@/server/notification-choices";
import { countOf, markRead } from "@/server/notifications";
import { pushReady } from "@/server/push/fcm";

// The signed-in member's own notifications and how they want them. Everything
// here is about the caller: no function takes another member.

type Access = Extract<AccessState, { status: "authorized" }>;
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export async function readNotificationSettings(access: Access): Promise<NotificationSettings> {
  const [settings, preferences, rows, devices, t] = await Promise.all([
    prisma.userSettings.findUnique({
      where: { userId: access.user.id },
      select: { notificationsJson: true, quietHoursJson: true },
    }),
    prisma.userNotificationPreference.findMany({
      where: { userId: access.user.id, familyId: access.familyId, channel: { in: ["IN_APP", "PUSH"] } },
      select: { category: true, channel: true, enabled: true },
    }),
    prisma.conversationMember.findMany({
      where: { memberId: access.memberId, muted: true, conversation: { familyId: access.familyId } },
      select: {
        conversationId: true,
        muted: true,
        mutedUntil: true,
        conversation: {
          select: {
            type: true,
            title: true,
            members: { select: { memberId: true, member: { select: { user: { select: { displayName: true } } } } } },
          },
        },
      },
    }),
    prisma.userDevice.findMany({
      where: { userId: access.user.id },
      orderBy: { heartbeatAt: { sort: "desc", nulls: "last" } },
      select: { id: true, installId: true, deviceName: true, heartbeatAt: true, pushEnabled: true },
    }),
    getT(),
  ]);
  const now = Date.now();
  const choices = choicesOf(settings?.notificationsJson);
  const wanted = (channel: "IN_APP" | "PUSH", starts: (category: Category) => boolean) =>
    Object.fromEntries(
      CATEGORIES.map((category) => [
        category,
        preferences.find((row) => row.channel === channel && row.category === category)?.enabled ?? starts(category),
      ]),
    ) as NotificationSettings["categories"];
  return {
    chat: choices.chat,
    categories: wanted("IN_APP", () => true),
    push: {
      available: pushReady(),
      enabled: choices.push,
      chat: choices.pushChat,
      categories: wanted("PUSH", (category) => !PUSH_STARTS_OFF.includes(category)),
      lockScreen: choices.lockScreen,
    },
    devices: devices.map((device) => ({
      id: device.id,
      installId: device.installId,
      name: device.deviceName,
      lastSeen: device.heartbeatAt?.toISOString() ?? null,
      push: device.pushEnabled,
    })),
    quiet: quietOf(settings?.quietHoursJson),
    muted: rows
      .filter((row) => isMuted(row, now))
      .map(({ conversationId, mutedUntil, conversation }) => ({
        id: conversationId,
        name:
          conversation.type === "FAMILY_CHAT"
            ? t("Family chat")
            : (conversation.title ??
              (conversation.members
                .filter((member) => member.memberId !== access.memberId)
                .map((member) => member.member.user.displayName)
                .join(", ") ||
                t("Conversation"))),
        until: mutedUntil?.toISOString() ?? null,
      })),
  };
}

const changeSchema = z.union([
  z
    .object({
      chat: z.enum(CHAT_LEVELS),
      push: z.boolean(),
      pushChat: z.enum(CHAT_LEVELS),
      lockScreen: z.enum(LOCK_SCREENS),
    })
    .partial()
    .strict()
    .refine((choices) => Object.keys(choices).length > 0),
  z.object({ category: z.enum(CATEGORIES), enabled: z.boolean(), channel: z.enum(["IN_APP", "PUSH"]).default("IN_APP") }).strict(),
  z.object({ quiet: quietSchema }).strict(),
]);

/** One change at a time, so two open settings screens don't undo each other. */
export async function changeNotificationSettings(access: Access, input: unknown): Promise<Result<NotificationSettings>> {
  const quiet = (input as { quiet?: unknown } | null)?.quiet;
  // The union only says "invalid"; quiet hours deserve their own words.
  const checked = quiet === undefined ? null : quietSchema.safeParse(quiet);
  if (checked && !checked.success) return { ok: false, error: checked.error.issues[0]?.message ?? "Invalid request." };
  const parsed = changeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const change = parsed.data;
  const userId = access.user.id;
  if ("category" in change) {
    const key = { userId, familyId: access.familyId, category: change.category, channel: change.channel };
    await prisma.userNotificationPreference.upsert({
      where: { userId_familyId_category_channel: key },
      create: { ...key, enabled: change.enabled },
      update: { enabled: change.enabled },
    });
  } else {
    let data: Pick<Prisma.UserSettingsUncheckedCreateInput, "quietHoursJson" | "notificationsJson">;
    if ("quiet" in change) data = { quietHoursJson: change.quiet };
    else {
      const saved = await prisma.userSettings.findUnique({ where: { userId }, select: { notificationsJson: true } });
      data = { notificationsJson: { ...choicesOf(saved?.notificationsJson), ...change } };
    }
    await prisma.userSettings.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }
  return { ok: true, data: await readNotificationSettings(access) };
}

/** Mutes a conversation for the caller only. Null turns it back on. */
export async function muteConversation(
  access: Access,
  rawConversationId: unknown,
  rawChoice: unknown,
): Promise<Result<{ muted: boolean; until: string | null }>> {
  const id = z.string().uuid().safeParse(rawConversationId);
  const choice = z.enum(MUTE_CHOICES).nullable().safeParse(rawChoice);
  if (!id.success || !choice.success) return { ok: false, error: "Invalid request." };
  if (!(await conversationAccess(id.data))) return { ok: false, error: "Conversation not available." };
  const until = choice.data ? muteEnd(choice.data, Date.now()) : null;
  const data = { muted: choice.data !== null, mutedUntil: until };
  const key = { conversationId: id.data, memberId: access.memberId };
  await prisma.conversationMember.upsert({
    where: { conversationId_memberId: key },
    create: { ...key, ...data },
    update: data,
  });
  return { ok: true, data: { muted: data.muted, until: until?.toISOString() ?? null } };
}

/** Null when the conversation is not muted for this member. */
export async function muteOf(access: Access, conversationId: string): Promise<{ until: string | null } | null> {
  const row = await prisma.conversationMember.findUnique({
    where: { conversationId_memberId: { conversationId, memberId: access.memberId } },
    select: { muted: true, mutedUntil: true },
  });
  return isMuted(row, Date.now()) ? { until: row?.mutedUntil?.toISOString() ?? null } : null;
}

// --- The list ---------------------------------------------------------------

type Row = Prisma.NotificationGetPayload<object>;
const conversationOf = (data: unknown) => {
  const id = (data as { conversationId?: unknown } | null)?.conversationId;
  return typeof id === "string" ? id : null;
};
const item = (row: Row): NotificationItem => ({
  id: row.id,
  type: row.type,
  title: row.title,
  body: row.body,
  link: row.link,
  createdAt: row.createdAt.toISOString(),
  readAt: row.readAt?.toISOString() ?? null,
  count: countOf(row.data),
  conversationId: conversationOf(row.data),
});
const mine = (access: Access) => ({ userId: access.user.id, familyId: access.familyId });
/** What was only for the phone never shows in the list or the badge. */
const listed = (access: Access) => ({ ...mine(access), pushOnly: false });

export async function listNotifications(access: Access): Promise<NotificationItem[]> {
  const rows = await prisma.notification.findMany({ where: listed(access), orderBy: { createdAt: "desc" }, take: 100 });
  return rows.map(item);
}

/** The badge, and the newest unread ones with whether each may show a banner. */
export async function liveNotifications(access: Access): Promise<LiveNotifications> {
  const now = new Date();
  const where = { ...listed(access), readAt: null };
  const [unread, rows, settings, status] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.userSettings.findUnique({ where: { userId: access.user.id }, select: { quietHoursJson: true } }),
    prisma.memberStatus.findUnique({ where: { memberId: access.memberId }, select: { mode: true, clearsAt: true } }),
  ]);
  const mode = status && (!status.clearsAt || status.clearsAt > now) ? status.mode : "AUTOMATIC";
  const quiet = quietOf(settings?.quietHoursJson);
  return {
    unread,
    latest: rows.map((row) => ({
      ...item(row),
      banner: mayInterrupt({ type: row.type, direct: isDirect(row) }, { mode, quiet }, now),
    })),
  };
}

const readSchema = z.union([
  z.object({ id: z.string().uuid() }).strict(),
  z.object({ conversationId: z.string().uuid() }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);
/** Marks one, a whole conversation or everything as read, on all devices. */
export async function readNotifications(access: Access, input: unknown): Promise<LiveNotifications> {
  const which = readSchema.parse(input);
  await markRead(prisma, {
    ...mine(access),
    ...("id" in which ? { id: which.id } : {}),
    ...("conversationId" in which
      ? {
          OR: [
            { groupKey: { startsWith: conversationKey(which.conversationId) } },
            // How they were written before they had a key.
            { link: `/dms?conversation=${which.conversationId}` },
          ],
        }
      : {}),
  });
  return liveNotifications(access);
}
