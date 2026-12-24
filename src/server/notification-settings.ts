import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma/client";
import type { AccessState } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import {
  CATEGORIES,
  CHAT_LEVELS,
  DEFAULT_QUIET,
  isMuted,
  mayInterrupt,
  MUTE_CHOICES,
  muteEnd,
  type LiveNotifications,
  type NotificationItem,
  type NotificationSettings,
  type QuietHours,
} from "@/lib/notifications/settings";
import { conversationAccess } from "@/server/conversation-access";
import { conversationKey } from "@/server/chat-notifications";
import { chatLevel, countOf } from "@/server/notifications";

// The signed-in member's own notifications and how they want them. Everything
// here is about the caller: no function takes another member.

type Access = Extract<AccessState, { status: "authorized" }>;
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid time.");
const quietSchema = z
  .object({
    enabled: z.boolean(),
    start: time,
    end: time,
    days: z.array(z.number().int().min(0).max(6)).max(7).transform((days) => [...new Set(days)].sort()),
    timeZone: z
      .string()
      .max(64)
      .refine((zone) => {
        try {
          return Boolean(new Intl.DateTimeFormat("en", { timeZone: zone }));
        } catch {
          return false;
        }
      }, "Enter a valid time zone, such as America/Toronto."),
    allowDirect: z.boolean(),
  })
  .refine((quiet) => quiet.start !== quiet.end, "Choose different start and end times.")
  .refine((quiet) => !quiet.enabled || quiet.days.length > 0, "Choose at least one day.");

function quietOf(json: unknown): QuietHours {
  const saved = quietSchema.safeParse(json);
  return saved.success ? saved.data : DEFAULT_QUIET;
}

export async function readNotificationSettings(access: Access): Promise<NotificationSettings> {
  const [settings, off, rows, t] = await Promise.all([
    prisma.userSettings.findUnique({
      where: { userId: access.user.id },
      select: { notificationsJson: true, quietHoursJson: true },
    }),
    prisma.userNotificationPreference.findMany({
      where: { userId: access.user.id, familyId: access.familyId, channel: "IN_APP", enabled: false },
      select: { category: true },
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
    getT(),
  ]);
  const now = Date.now();
  return {
    chat: chatLevel(settings?.notificationsJson),
    categories: Object.fromEntries(
      CATEGORIES.map((category) => [category, !off.some((row) => row.category === category)]),
    ) as NotificationSettings["categories"],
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
  z.object({ chat: z.enum(CHAT_LEVELS) }).strict(),
  z.object({ category: z.enum(CATEGORIES), enabled: z.boolean() }).strict(),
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
    const key = { userId, familyId: access.familyId, category: change.category, channel: "IN_APP" as const };
    await prisma.userNotificationPreference.upsert({
      where: { userId_familyId_category_channel: key },
      create: { ...key, enabled: change.enabled },
      update: { enabled: change.enabled },
    });
  } else {
    const data = "chat" in change ? { notificationsJson: { chat: change.chat } } : { quietHoursJson: change.quiet };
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

export async function listNotifications(access: Access): Promise<NotificationItem[]> {
  const rows = await prisma.notification.findMany({ where: mine(access), orderBy: { createdAt: "desc" }, take: 100 });
  return rows.map(item);
}

/** The badge, and the newest unread ones with whether each may show a banner. */
export async function liveNotifications(access: Access): Promise<LiveNotifications> {
  const now = new Date();
  const where = { ...mine(access), readAt: null };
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
      banner: mayInterrupt({ type: row.type, direct: row.type !== "REACTION" && Boolean(row.link?.startsWith("/dms")) }, { mode, quiet }, now),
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
  await prisma.notification.updateMany({
    where: {
      ...mine(access),
      readAt: null,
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
    },
    data: { readAt: new Date() },
  });
  return liveNotifications(access);
}
