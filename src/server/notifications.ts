import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import type { PermissionKey } from "@/lib/authorization/permissions";
import { normalizeLocale, type Locale } from "@/lib/i18n/config";
import { translatorFor } from "@/lib/i18n/server";
import type { Translator } from "@/lib/i18n/types";
import { type Category, PUSH_STARTS_OFF } from "@/lib/notifications/settings";
import { choicesOf } from "@/server/notification-choices";
import { pushReady } from "@/server/push/fcm";
import { queueClear, queueNotifications } from "@/server/push/outbox";

// Every notification is written here, in the transaction of the event it is
// about. Each person gets it in their own language, and only while they are an
// active member who may see the thing it is about.

type Tx = Prisma.TransactionClient;
/** Security alerts always arrive; everything else has a switch. */
export type NotifyCategory = Category | "security";

const READ: Record<NotifyCategory, PermissionKey | null> = {
  dms: "dms.read",
  reactions: null, // checked with the conversation
  events: "agenda.read",
  tasks: "tasks.read",
  announcements: "announcements.read",
  polls: "polls.read",
  shared: "shared.read",
  files: "files.read",
  games: "games.play",
  security: null,
};

export async function recipientsOf(
  tx: Tx,
  input: {
    familyId: string;
    /** Never told about their own action; left out when time decided. */
    actorUserId?: string;
    memberIds?: string[];
    /** Left out, whoever else is told. */
    exceptMemberIds?: string[];
    permission?: PermissionKey | null;
  },
) {
  const members = await tx.familyMember.findMany({
    where: {
      familyId: input.familyId,
      status: "ACTIVE",
      ...(input.actorUserId ? { userId: { not: input.actorUserId } } : {}),
      ...(input.memberIds ? { id: { in: input.memberIds } } : {}),
      ...(input.exceptMemberIds?.length ? { NOT: { id: { in: input.exceptMemberIds } } } : {}),
    },
    select: {
      id: true,
      userId: true,
      internalRole: true,
      grants: { select: { permission: true, granted: true } },
      user: {
        select: {
          language: true,
          settings: { select: { notificationsJson: true } },
          devices: { where: { pushToken: { not: null } }, select: { id: true }, take: 1 },
        },
      },
    },
  });
  const may = (member: (typeof members)[number], permission: PermissionKey) =>
    hasPermission(
      {
        internalRole: member.internalRole,
        grants: Object.fromEntries(member.grants.map((grant) => [grant.permission, grant.granted])),
        membershipActive: true,
      },
      permission,
    );
  const allowed = members.filter((member) => !input.permission || may(member, input.permission));
  if (!allowed.length) return [];
  const chosen = await tx.userNotificationPreference.findMany({
    where: {
      familyId: input.familyId,
      userId: { in: allowed.map((member) => member.userId) },
      channel: { in: ["IN_APP", "PUSH"] },
    },
    select: { userId: true, category: true, channel: true, enabled: true },
  });
  return allowed.map((member) => {
    const choices = choicesOf(member.user.settings?.notificationsJson);
    // Whether anything can reach a phone of theirs at all.
    const reachable = pushReady() && member.user.devices.length > 0 && may(member, "notifications.read");
    const on = (channel: "IN_APP" | "PUSH", category: Category, otherwise: boolean) =>
      chosen.find((row) => row.userId === member.userId && row.channel === channel && row.category === category)?.enabled ??
      otherwise;
    return {
      memberId: member.id,
      userId: member.userId,
      locale: normalizeLocale(member.user.language),
      chat: choices.chat,
      pushChat: reachable && choices.push ? choices.pushChat : ("none" as const),
      /** Where they want to hear of it. */
      channels: (category: NotifyCategory): Channels =>
        category === "security"
          ? { inApp: true, push: reachable }
          : {
              inApp: on("IN_APP", category, true),
              push: reachable && choices.push && on("PUSH", category, !PUSH_STARTS_OFF.includes(category)),
            },
    };
  });
}
export type Channels = { inApp: boolean; push: boolean };
export type Recipient = Awaited<ReturnType<typeof recipientsOf>>[number];

export type NotificationText = (t: Translator, locale: Locale) => { title: string; body?: string };
export type Draft = {
  to: Recipient;
  channels: Channels;
  type: string;
  text: NotificationText;
  link: string;
  /** Takes the place of the unread one with the same key, and counts it. */
  groupKey?: string;
  data?: Record<string, string>;
};

export async function writeNotifications(tx: Tx, familyId: string, all: Draft[]) {
  const drafts = all.filter(({ channels }) => channels.inApp || channels.push);
  if (!drafts.length) return;
  const keys = [...new Set(drafts.flatMap((draft) => draft.groupKey ?? []))];
  const replaced = keys.length
    ? await tx.notification.findMany({
        where: {
          familyId,
          readAt: null,
          groupKey: { in: keys },
          userId: { in: drafts.map((draft) => draft.to.userId) },
        },
        select: { id: true, userId: true, groupKey: true, data: true },
      })
    : [];
  const gone = replaced.filter((row) => drafts.some((draft) => draft.to.userId === row.userId && draft.groupKey === row.groupKey));
  if (gone.length) await tx.notification.deleteMany({ where: { id: { in: gone.map((row) => row.id) } } });
  const rows = drafts.map(({ to, channels, type, text, link, groupKey, data }) => {
    const count = gone
      .filter((row) => groupKey && row.userId === to.userId && row.groupKey === groupKey)
      .reduce((sum, row) => sum + countOf(row.data), 1);
    return {
      id: randomUUID(),
      familyId,
      userId: to.userId,
      type,
      ...text(translatorFor(to.locale), to.locale),
      link,
      groupKey,
      data: { ...data, count },
      pushOnly: !channels.inApp,
    };
  });
  await tx.notification.createMany({ data: rows });
  await queueNotifications(tx, "show", rows.filter((_, index) => drafts[index].channels.push));
}

export const countOf = (data: unknown) => {
  const count = (data as { count?: unknown } | null)?.count;
  return typeof count === "number" && count > 0 ? count : 1;
};

export async function notifyFamily(
  tx: Tx,
  input: {
    familyId: string;
    actorUserId?: string;
    memberIds?: string[];
    exceptMemberIds?: string[];
    category: NotifyCategory;
    /** From NOTIFICATION_TYPES. */
    type: string;
    /** Only people with this permission hear of it; each category has its own. */
    permission?: PermissionKey;
    text: NotificationText;
    link: string;
    /** One line in the list for everything with this link and type. */
    replaceUnread?: boolean;
  },
) {
  const people = await recipientsOf(tx, { ...input, permission: input.permission ?? READ[input.category] });
  await writeNotifications(
    tx,
    input.familyId,
    people.map((to) => ({
      to,
      channels: to.channels(input.category),
      type: input.type,
      text: input.text,
      link: input.link,
      ...(input.replaceUnread ? { groupKey: `${input.type}:${input.link}` } : {}),
    })),
  );
}

const unreadOf = async (tx: Tx, where: Prisma.NotificationWhereInput) =>
  pushReady()
    ? tx.notification.findMany({ where: { AND: [where, { readAt: null }] }, select: { id: true, userId: true, familyId: true, groupKey: true } })
    : [];

/** Deletes notifications, also from the phones that show them. */
export async function takeBack(tx: Tx, where: Prisma.NotificationWhereInput) {
  const shown = await unreadOf(tx, where);
  await tx.notification.deleteMany({ where });
  await queueClear(tx, shown);
}

/** Marks as read what still isn't. Every phone of the member stops showing it. */
export async function markRead(tx: Tx, where: Prisma.NotificationWhereInput, now = new Date()) {
  const shown = await unreadOf(tx, where);
  await tx.notification.updateMany({ where: { ...where, readAt: null }, data: { readAt: now } });
  await queueClear(tx, shown);
}

/** Changes the words of notifications, also where a phone shows them. */
export async function reword(tx: Tx, where: Prisma.NotificationWhereInput, body: string | null) {
  await tx.notification.updateMany({ where, data: { body } });
  await queueNotifications(tx, "update", await unreadOf(tx, where));
}

/** Takes back what was said about something that is gone. */
export const forgetNotifications = (tx: Tx, familyId: string, link: string) => takeBack(tx, { familyId, link });
