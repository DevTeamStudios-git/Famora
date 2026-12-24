import "server-only";
import { normalizeLocale } from "@/lib/i18n/config";
import { translatorFor } from "@/lib/i18n/server";
import { isDirect, pushGroup, pushLevel } from "@/lib/notifications/settings";
import { prisma } from "@/lib/prisma/client";
import { choicesOf, quietOf } from "@/server/notification-choices";
import { pushReady, sendToPhone } from "@/server/push/fcm";

// Brings what is in the outbox to the phones. Several servers may do this at
// once: each row is claimed by one, and a phone that has it is never sent it
// again. Whether someone may still be told is decided here, at the last moment.

const BATCH = 100;
const MINUTE = 60_000;
/** Older news is no longer worth a phone's sound. */
const TOO_LATE = 6 * 60 * MINUTE;
/** Someone using Famora elsewhere gets this long to see it there first. */
const GRACE = 4000;
const USING = 2 * MINUTE;

/** Takes what is due, and puts it off so nobody else does. A crash only delays it. */
const claim = () => prisma.$queryRaw<{ id: string }[]>`
  update "push_outbox" set
    "attempts" = "attempts" + 1,
    "nextAttemptAt" = now() + interval '1 minute' * power(2, least("attempts", 6))
  where "id" in (
    select "id" from "push_outbox" where "nextAttemptAt" <= now()
    order by "createdAt" limit ${BATCH} for update skip locked
  )
  returning "id"`;

const load = (ids: string[]) =>
  prisma.pushOutbox.findMany({
    where: { id: { in: ids } },
    orderBy: { createdAt: "asc" },
    include: {
      notification: true,
      user: {
        select: {
          language: true,
          settings: { select: { notificationsJson: true, quietHoursJson: true } },
          devices: {
            select: { id: true, pushToken: true, foreground: true, heartbeatAt: true, lastActiveAt: true },
          },
          memberships: {
            select: { familyId: true, status: true, chosenStatus: { select: { mode: true, clearsAt: true } } },
          },
        },
      },
    },
  });
type Row = Awaited<ReturnType<typeof load>>[number];

/** The message for a phone, "later" to look again, or null when there is no reason to send. */
function compose(row: Row, now: Date, waited: boolean): { data: Record<string, string>; urgent: boolean } | "later" | null {
  const membership = row.user.memberships.find((entry) => entry.familyId === row.familyId);
  if (membership?.status !== "ACTIVE" || now.getTime() - row.createdAt.getTime() > TOO_LATE) return null;
  if (row.kind === "clear")
    return row.tag
      ? { data: { kind: "clear", to: row.userId, tag: row.tag, at: String(row.createdAt.getTime()) }, urgent: false }
      : null;

  const item = row.notification;
  if (!item || item.readAt) return null;
  const choices = choicesOf(row.user.settings?.notificationsJson);
  if (!choices.push && item.type !== "SECURITY_ALERT") return null;
  const status = membership.chosenStatus;
  const mode = status && (!status.clearsAt || status.clearsAt > now) ? status.mode : "AUTOMATIC";
  const level = pushLevel(
    { type: item.type, direct: isDirect(item) },
    { mode, quiet: quietOf(row.user.settings?.quietHoursJson) },
    now,
  );
  const update = row.kind === "update";
  if (level === "none" && !update) return null;
  const recent = (at: Date | null) => at !== null && now.getTime() - at.getTime() < USING;
  if (
    !update &&
    !waited &&
    row.user.devices.some((device) => device.foreground && recent(device.heartbeatAt) && recent(device.lastActiveAt))
  )
    return "later";

  const t = translatorFor(normalizeLocale(row.user.language));
  const count = (item.data as { count?: unknown } | null)?.count;
  const lines =
    typeof count === "number" && count > 1
      ? item.type === "REACTION"
        ? t("{count} reactions", { count })
        : t("{count} messages", { count })
      : "";
  return {
    urgent: level === "loud",
    data: {
      kind: row.kind,
      to: row.userId,
      id: item.id,
      tag: item.groupKey ?? item.id,
      at: String(item.createdAt.getTime()),
      group: pushGroup(item.type),
      // Firebase takes 4 KB in all.
      title: item.title.slice(0, 200),
      body: (item.body ?? "").slice(0, 400),
      count: lines,
      link: item.link ?? "",
      silent: level === "loud" && !update ? "" : "1",
      lock: choices.lockScreen,
      hidden: t("New notification"),
    },
  };
}

async function send(row: Row, waited: boolean): Promise<"done" | "later"> {
  const message = compose(row, new Date(), waited);
  if (message === "later") return "later";
  if (message) {
    const open = row.user.devices.filter((device) => device.pushToken && !row.sentTo.includes(device.id));
    const results = await Promise.all(
      open.map(async (device) => {
        const token = device.pushToken!;
        const result = await sendToPhone(token, message.data, message.urgent);
        // Only this address: the phone may have announced a new one meanwhile.
        if (result === "dead")
          await prisma.userDevice.updateMany({ where: { id: device.id, pushToken: token }, data: { pushToken: null } });
        return { id: device.id, result };
      }),
    );
    if (results.some(({ result }) => result === "retry")) {
      const reached = results.filter(({ result }) => result === "sent").map(({ id }) => id);
      if (reached.length)
        await prisma.pushOutbox.updateMany({ where: { id: row.id }, data: { sentTo: { push: reached } } });
      return "done"; // The claim already set the time of the next attempt.
    }
  }
  await prisma.pushOutbox.deleteMany({ where: { id: row.id } });
  return "done";
}

async function sendAll(rows: Row[], waited: boolean) {
  const later: string[] = [];
  // In turn for each member, so a "clear" never overtakes the news it is about.
  const queues = Map.groupBy(rows, (row) => row.userId);
  await Promise.all(
    [...queues.values()].map(async (queue) => {
      for (const row of queue)
        try {
          if ((await send(row, waited)) === "later") later.push(row.id);
        } catch {
          console.error("[push] one notification could not be sent"); // Tried again later.
        }
    }),
  );
  return later;
}

/** Sends everything that is due. Safe to call at any time, from anywhere. */
export async function deliverPushes(): Promise<void> {
  if (!pushReady()) return;
  const waiting: string[] = [];
  for (let round = 0; round < 5; round++) {
    const ids = (await claim()).map((row) => row.id);
    if (ids.length) waiting.push(...(await sendAll(await load(ids), false)));
    if (ids.length < BATCH) break;
  }
  if (!waiting.length) return;
  await new Promise((resolve) => setTimeout(resolve, GRACE));
  await sendAll(await load(waiting), true);
}
