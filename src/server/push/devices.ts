import "server-only";
import { z } from "zod";
import type { AccessState } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { prisma } from "@/lib/prisma/client";
import { choicesOf } from "@/server/notification-choices";
import { sendToPhone } from "@/server/push/fcm";

// A member's own phones: which may be told, and which no longer.

type Access = Extract<AccessState, { status: "authorized" }>;
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const install = z.string().uuid();
const registration = z.object({
  install,
  token: z.string().min(20).max(4096),
  name: z.string().trim().max(60).optional(),
  /** The app checking in by itself, rather than the member turning it on. */
  renew: z.boolean().default(false),
});

/**
 * Keeps a phone's address. Renewing never turns on a phone that was removed or
 * turned off elsewhere; the answer tells the app which it is.
 */
export async function registerPhone(access: Access, input: unknown): Promise<Result<{ on: boolean }>> {
  const { install: installId, token, name, renew } = registration.parse(input);
  const userId = access.user.id;
  return prisma.$transaction(async (tx) => {
    const key = { userId_installId: { userId, installId } };
    if (renew) {
      const device = await tx.userDevice.findUnique({ where: key, select: { pushEnabled: true } });
      if (!device?.pushEnabled) return { ok: true, data: { on: false } };
    }
    // One phone, one account: whoever used it before is not told here any more.
    await tx.userDevice.updateMany({
      where: { pushToken: token, NOT: { userId, installId } },
      data: { pushToken: null, pushEnabled: false },
    });
    const data = { pushToken: token, pushEnabled: true };
    await tx.userDevice.upsert({
      where: key,
      create: { userId, installId, platform: "android", deviceName: name || "Android", ...data },
      update: data,
    });
    return { ok: true, data: { on: true } };
  });
}

export async function stopPhone(access: Access, installId: unknown): Promise<Result<{ on: boolean }>> {
  await prisma.userDevice.updateMany({
    where: { userId: access.user.id, installId: install.parse(installId) },
    data: { pushToken: null, pushEnabled: false },
  });
  return { ok: true, data: { on: false } };
}

/** Takes a device off the list. If it is still signed in it comes back, without notifications. */
export async function removeDevice(access: Access, id: unknown): Promise<Result<null>> {
  await prisma.userDevice.deleteMany({ where: { userId: access.user.id, id: z.string().uuid().parse(id) } });
  return { ok: true, data: null };
}

/** Shows on the caller's own phone whether everything works, whatever their status is. */
export async function sendTest(access: Access, installId: unknown): Promise<Result<null>> {
  const device = await prisma.userDevice.findUnique({
    where: { userId_installId: { userId: access.user.id, installId: install.parse(installId) } },
    select: { id: true, pushToken: true, user: { select: { settings: { select: { notificationsJson: true } } } } },
  });
  if (!device?.pushToken) return { ok: false, error: "Turn on notifications on this phone first." };
  const t = await getT();
  const result = await sendToPhone(
    device.pushToken,
    {
      kind: "show",
      test: "1",
      to: access.user.id,
      id: "test",
      tag: "test",
      at: String(Date.now()),
      group: "family",
      title: t("Notifications work"),
      body: t("This is what a notification from Famora looks like."),
      count: "",
      link: "/settings/notifications",
      silent: "",
      lock: choicesOf(device.user.settings?.notificationsJson).lockScreen,
      hidden: t("New notification"),
    },
    true,
  );
  if (result === "sent") return { ok: true, data: null };
  if (result === "dead")
    await prisma.userDevice.updateMany({ where: { id: device.id, pushToken: device.pushToken }, data: { pushToken: null } });
  return { ok: false, error: "The test could not be sent. Please try again later." };
}
