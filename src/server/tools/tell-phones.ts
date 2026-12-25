import "server-only";
import { after } from "next/server";
import { prisma } from "@/lib/prisma/client";
import type { RemoteRecord, SyncResponse, ToolChange } from "@/lib/tools/records";
import { pushReady, sendToPhone } from "@/server/push/fcm";

// An alarm made in a browser has to ring on a phone where Famora is closed. The
// records themselves go along with the message, so the phone needs no sign-in
// and no connection of its own to set the alarm. A message that gets lost is
// made up for when the app is next opened, which always asks for everything new.

/** Firebase takes 4 KB in all. */
const ROOM = 3000;
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** The accepted alarms, in as few messages as they fit in. */
export function alarmMessages(changes: readonly ToolChange[], accepted: SyncResponse["accepted"]): RemoteRecord[][] {
  const revs = new Map(accepted.map(({ id, rev }) => [id, rev]));
  const messages: RemoteRecord[][] = [];
  for (const { id, tool, kind, data, editedAt } of changes) {
    const rev = revs.get(id);
    if (!rev || tool !== "clock" || kind !== "alarm") continue;
    const record = { id, tool, kind, data, editedAt, rev };
    if (bytes([record]) > ROOM) continue; // No alarm is that long.
    const last = messages.at(-1);
    if (last && bytes([...last, record]) <= ROOM) last.push(record);
    else messages.push([record]);
  }
  return messages;
}

async function send(userId: string, messages: RemoteRecord[][]) {
  const phones = await prisma.userDevice.findMany({
    where: { userId, pushToken: { not: null } },
    select: { id: true, pushToken: true },
  });
  await Promise.all(
    phones.map(async ({ id, pushToken }) => {
      const token = pushToken!;
      for (const records of messages) {
        const data = { kind: "clock", to: userId, records: JSON.stringify(records) };
        let result = await sendToPhone(token, data, true);
        if (result === "retry") result = await sendToPhone(token, data, true);
        if (result !== "dead") continue;
        await prisma.userDevice.updateMany({ where: { id, pushToken: token }, data: { pushToken: null } });
        return;
      }
    }),
  );
}

/** After a sync: brings changed alarms to the member's phones once the answer is out. */
export function tellPhones(userId: string, changes: readonly ToolChange[], accepted: SyncResponse["accepted"]) {
  const messages = alarmMessages(changes, accepted);
  if (!messages.length || !pushReady()) return;
  after(() => send(userId, messages).catch(() => console.error("[push] alarms could not be sent")));
}
