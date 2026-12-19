"use server";
import { z } from "zod";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma/client";
import { requireAccess } from "@/server/workspace-access";
import type { FormResult } from "@/components/core/action-form";
import { getT } from "@/lib/i18n/server";

export async function startDirectMessage(form: FormData): Promise<FormResult> {
  const result = await createDirectConversation(String(form.get("memberId") ?? ""));
  if ("error" in result) return result;
  redirect(`/dms?conversation=${result.id}`);
}

export async function createDirectConversation(rawMemberId: string): Promise<{ id: string } | { error: string }> {
  const access = await requireAccess("dms.send", "dms");
  const parsed = z.string().uuid().safeParse(rawMemberId);
  if (!parsed.success || parsed.data === access.memberId)
    return { error: "Choose another family member." };
  const memberId = parsed.data;
  const target = await prisma.familyMember.findFirst({
    where: {
      id: memberId,
      familyId: access.familyId,
      status: "ACTIVE",
      ...visibleMemberFilter(access.internalRole),
    },
  });
  if (!target) return { error: "Member not available." };
  const conversation =
    (await prisma.conversation.findFirst({
      where: {
        familyId: access.familyId,
        type: "DM",
        // Groups always have a title; a one-to-one conversation never does.
        title: null,
        AND: [
          { members: { some: { memberId: access.memberId } } },
          { members: { some: { memberId } } },
          {
            members: {
              every: { memberId: { in: [memberId, access.memberId] } },
            },
          },
        ],
      },
    })) ??
    (await prisma.conversation.create({
      data: {
        familyId: access.familyId,
        type: "DM",
        members: { create: [{ memberId: access.memberId }, { memberId }] },
      },
    }));
  return { id: conversation.id };
}

export async function sendDirectMessage(
  conversationId: string,
  form: FormData,
): Promise<FormResult> {
  const access = await requireAccess("dms.send", "dms");
  const t = await getT();
  const parsed = z
    .object({
      id: z.string().uuid(),
      body: z.string().trim().min(1).max(10000),
    })
    .safeParse({ id: conversationId, body: form.get("body") });
  if (!parsed.success)
    return { error: "Enter a message (up to 10,000 characters)." };
  const conversation = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      familyId: access.familyId,
      type: "DM",
      members: { some: { memberId: access.memberId } },
    },
    include: {
      members: {
        select: { member: { select: { userId: true, status: true } } },
      },
    },
  });
  if (
    !conversation ||
    conversation.members.some((m) => m.member.status !== "ACTIVE")
  )
    return { error: "Conversation is not available." };
  await prisma.$transaction(async (tx) => {
    await tx.message.create({
      data: {
        conversationId,
        senderMemberId: access.memberId,
        body: parsed.data.body,
      },
    });
    await tx.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
    for (const recipient of conversation.members.filter(
      (m) => m.member.userId !== access.user.id,
    )) {
      const pref = await tx.userNotificationPreference.findFirst({
        where: {
          userId: recipient.member.userId,
          familyId: access.familyId,
          category: "dms",
          channel: "IN_APP",
        },
      });
      if (pref?.enabled !== false)
        await tx.notification.create({
          data: {
            familyId: access.familyId,
            userId: recipient.member.userId,
            type: "NEW_DM",
            title: t("New direct message"),
            link: `/dms?conversation=${conversationId}`,
          },
        });
    }
  });
  revalidatePath("/dms");
  return { success: t("Message sent.") };
}

// --- Groups ---------------------------------------------------------------
// A group is a DM conversation with a title and two or more other people.
// Anyone in a group can rename it, add family members or leave it.

type GroupResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const idsSchema = z.array(z.string().uuid()).min(1).max(30);
const titleSchema = z.string().trim().max(60);

async function visibleActiveMembers(access: Awaited<ReturnType<typeof requireAccess>>, ids: string[]) {
  return prisma.familyMember.findMany({
    where: {
      id: { in: ids },
      familyId: access.familyId,
      status: "ACTIVE",
      ...visibleMemberFilter(access.internalRole),
    },
    select: { id: true, user: { select: { displayName: true } } },
  });
}

async function myGroup(access: Awaited<ReturnType<typeof requireAccess>>, conversationId: string) {
  return prisma.conversation.findFirst({
    where: {
      id: conversationId,
      familyId: access.familyId,
      type: "DM",
      title: { not: null },
      members: { some: { memberId: access.memberId } },
    },
    select: { id: true, members: { select: { memberId: true } } },
  });
}

/** One person: open (or create) the one-to-one conversation. Several: create a new group. */
export async function startConversation(input: {
  memberIds: string[];
  title?: string;
}): Promise<GroupResult<{ id: string }>> {
  const access = await requireAccess("dms.send", "dms");
  const ids = idsSchema.safeParse([...new Set(input.memberIds)].filter((id) => id !== access.memberId));
  if (!ids.success) return { ok: false, error: "Choose at least one family member." };
  if (ids.data.length === 1) {
    const result = await createDirectConversation(ids.data[0]);
    return "error" in result ? { ok: false, error: result.error } : { ok: true, data: result };
  }
  const members = await visibleActiveMembers(access, ids.data);
  if (members.length !== ids.data.length) return { ok: false, error: "Someone you chose isn't available." };
  const title = titleSchema.safeParse(input.title ?? "");
  if (!title.success) return { ok: false, error: "Group names can be up to 60 characters." };
  const me = await prisma.familyMember.findUnique({
    where: { id: access.memberId },
    select: { user: { select: { displayName: true } } },
  });
  const firstNames = [me?.user.displayName, ...members.map((m) => m.user.displayName)]
    .map((n) => (n ?? "").split(/\s+/)[0])
    .filter(Boolean);
  const conversation = await prisma.conversation.create({
    data: {
      familyId: access.familyId,
      type: "DM",
      title: title.data || firstNames.join(", ").slice(0, 60),
      members: { create: [{ memberId: access.memberId }, ...members.map((m) => ({ memberId: m.id }))] },
    },
    select: { id: true },
  });
  revalidatePath("/dms");
  return { ok: true, data: { id: conversation.id } };
}

export async function renameConversation(conversationId: string, rawTitle: string): Promise<GroupResult> {
  const access = await requireAccess("dms.send", "dms");
  const title = titleSchema.min(1, "Give the group a name.").safeParse(rawTitle);
  if (!title.success) return { ok: false, error: title.error.issues[0]?.message ?? "Invalid name." };
  if (!(await myGroup(access, conversationId))) return { ok: false, error: "Group not found." };
  await prisma.conversation.update({ where: { id: conversationId }, data: { title: title.data } });
  revalidatePath("/dms");
  return { ok: true, data: undefined };
}

export async function addConversationMembers(conversationId: string, memberIds: string[]): Promise<GroupResult> {
  const access = await requireAccess("dms.send", "dms");
  const group = await myGroup(access, conversationId);
  if (!group) return { ok: false, error: "Group not found." };
  const already = new Set(group.members.map((m) => m.memberId));
  const ids = idsSchema.safeParse([...new Set(memberIds)].filter((id) => !already.has(id)));
  if (!ids.success) return { ok: false, error: "Choose someone who isn't in the group yet." };
  const members = await visibleActiveMembers(access, ids.data);
  if (members.length !== ids.data.length) return { ok: false, error: "Someone you chose isn't available." };
  await prisma.conversationMember.createMany({
    data: members.map((m) => ({ conversationId, memberId: m.id })),
    skipDuplicates: true,
  });
  revalidatePath("/dms");
  return { ok: true, data: undefined };
}

export async function leaveConversation(conversationId: string): Promise<GroupResult> {
  const access = await requireAccess("dms.read", "dms");
  const group = await myGroup(access, conversationId);
  if (!group) return { ok: false, error: "Group not found." };
  await prisma.$transaction(async (tx) => {
    await tx.conversationMember.deleteMany({ where: { conversationId, memberId: access.memberId } });
    // The last person out takes the conversation with them.
    if (group.members.length <= 1) await tx.conversation.delete({ where: { id: conversationId } });
  });
  revalidatePath("/dms");
  return { ok: true, data: undefined };
}
