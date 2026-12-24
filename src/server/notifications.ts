import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/lib/authorization/authorization";
import type { PermissionKey } from "@/lib/authorization/permissions";
import { normalizeLocale, type Locale } from "@/lib/i18n/config";
import { translatorFor } from "@/lib/i18n/server";
import type { Translator } from "@/lib/i18n/types";
import { type Category, CHAT_LEVELS, type ChatLevel } from "@/lib/notifications/settings";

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
      user: { select: { language: true, settings: { select: { notificationsJson: true } } } },
    },
  });
  const allowed = members.filter(
    (member) =>
      !input.permission ||
      hasPermission(
        {
          internalRole: member.internalRole,
          grants: Object.fromEntries(member.grants.map((grant) => [grant.permission, grant.granted])),
          membershipActive: true,
        },
        input.permission,
      ),
  );
  if (!allowed.length) return [];
  const off = await tx.userNotificationPreference.findMany({
    where: {
      familyId: input.familyId,
      userId: { in: allowed.map((member) => member.userId) },
      channel: "IN_APP",
      enabled: false,
    },
    select: { userId: true, category: true },
  });
  return allowed.map((member) => ({
    memberId: member.id,
    userId: member.userId,
    locale: normalizeLocale(member.user.language),
    chat: chatLevel(member.user.settings?.notificationsJson),
    wants: (category: NotifyCategory) =>
      category === "security" || !off.some((row) => row.userId === member.userId && row.category === category),
  }));
}
export type Recipient = Awaited<ReturnType<typeof recipientsOf>>[number];

export function chatLevel(json: unknown): ChatLevel {
  const saved = (json as { chat?: unknown } | null | undefined)?.chat;
  return CHAT_LEVELS.find((level) => level === saved) ?? "mentions";
}

export type NotificationText = (t: Translator, locale: Locale) => { title: string; body?: string };
export type Draft = {
  to: Recipient;
  type: string;
  text: NotificationText;
  link: string;
  /** Takes the place of the unread one with the same key, and counts it. */
  groupKey?: string;
  data?: Record<string, string>;
};

export async function writeNotifications(tx: Tx, familyId: string, drafts: Draft[]) {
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
  await tx.notification.createMany({
    data: drafts.map(({ to, type, text, link, groupKey, data }) => {
      const count = gone
        .filter((row) => groupKey && row.userId === to.userId && row.groupKey === groupKey)
        .reduce((sum, row) => sum + countOf(row.data), 1);
      return {
        familyId,
        userId: to.userId,
        type,
        ...text(translatorFor(to.locale), to.locale),
        link,
        groupKey,
        data: { ...data, count },
      };
    }),
  });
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
    people
      .filter((to) => to.wants(input.category))
      .map((to) => ({
        to,
        type: input.type,
        text: input.text,
        link: input.link,
        ...(input.replaceUnread ? { groupKey: `${input.type}:${input.link}` } : {}),
      })),
  );
}

/** Takes back what was said about something that is gone. */
export const forgetNotifications = (tx: Tx, familyId: string, link: string) =>
  tx.notification.deleteMany({ where: { familyId, link } });
