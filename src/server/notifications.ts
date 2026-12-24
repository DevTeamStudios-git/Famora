import "server-only";
import type { Prisma } from "@/generated/prisma/client";
export async function notifyFamily(
  tx: Prisma.TransactionClient,
  input: {
    familyId: string;
    /** Never told about their own action; left out when time decided. */
    actorUserId?: string;
    memberIds?: string[];
    /** Left out, whoever else is told. */
    exceptMemberIds?: string[];
    /** Preference category the recipient can turn off (e.g. "tasks"). */
    category: string;
    /** Notification type from NOTIFICATION_TYPES; defaults to the category. */
    type?: string;
    title: string;
    body?: string;
    link: string;
    /** Takes the place of an unread one of the same type and link. */
    replaceUnread?: boolean;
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
    select: { userId: true },
  });
  for (const member of members ?? []) {
    const preference = await tx.userNotificationPreference.findFirst({
      where: {
        userId: member.userId,
        familyId: input.familyId,
        category: input.category,
        channel: "IN_APP",
      },
    });
    if (preference?.enabled === false) continue;
    if (input.replaceUnread)
      await tx.notification.deleteMany({
        where: {
          familyId: input.familyId,
          userId: member.userId,
          type: input.type ?? input.category,
          link: input.link,
          readAt: null,
        },
      });
    await tx.notification.create({
      data: {
        familyId: input.familyId,
        userId: member.userId,
        type: input.type ?? input.category,
        title: input.title,
        body: input.body,
        link: input.link,
      },
    });
  }
}
