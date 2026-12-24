import "server-only";
import { after } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { deliverPushes } from "@/server/push/deliver";
import { pushReady } from "@/server/push/fcm";

// Everything for a phone is first written here, in the transaction of the event
// itself: if that fails nothing is sent, and if sending fails it is tried again.

type Tx = Prisma.TransactionClient;
type Row = { id: string; userId: string; familyId: string; groupKey?: string | null };

/** What a phone keeps one notification for: a conversation, or this one alone. */
export const tagOf = (row: { id: string; groupKey?: string | null }) => row.groupKey ?? row.id;

/** Sends once the answer is out. Without a request, the timer takes care of it. */
function soon() {
  try {
    after(() => deliverPushes().catch(() => console.error("[push] delivery failed")));
  } catch {
    // Not inside a request.
  }
}

/** `update` only changes a notification that a phone still shows. */
export async function queueNotifications(tx: Tx, kind: "show" | "update", rows: Row[]) {
  if (!rows.length || !pushReady()) return;
  await tx.pushOutbox.createMany({
    data: rows.map((row) => ({ kind, userId: row.userId, familyId: row.familyId, notificationId: row.id })),
  });
  soon();
}

export async function queueClear(tx: Tx, rows: Row[]) {
  if (!rows.length || !pushReady()) return;
  const devices = await tx.userDevice.findMany({
    where: { userId: { in: [...new Set(rows.map((row) => row.userId))] }, pushToken: { not: null } },
    select: { userId: true },
  });
  const data = rows
    .filter((row) => devices.some((device) => device.userId === row.userId))
    .map((row) => ({ kind: "clear", userId: row.userId, familyId: row.familyId, tag: tagOf(row) }));
  if (!data.length) return;
  await tx.pushOutbox.createMany({ data });
  soon();
}
