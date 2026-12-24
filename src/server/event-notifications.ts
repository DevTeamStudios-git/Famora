import "server-only";
import type { CalendarEvent, Prisma } from "@/generated/prisma/client";
import { NOTIFICATION_TYPES } from "@/lib/realtime/registry";
import { forgetNotifications, notifyFamily } from "@/server/notifications";

// Notifications about events, for whoever can see the event: the whole family,
// or for a private one its creator and the people invited to it.

type Tx = Prisma.TransactionClient;
type Actor = { user: { id: string } };

const linkTo = (eventId: string) => `/agenda?event=${eventId}`;
const load = (tx: Tx, id: string) =>
  tx.calendarEvent.findUniqueOrThrow({ where: { id }, include: { attendees: { select: { memberId: true } } } });
type Event = Awaited<ReturnType<typeof load>>;

const over = (event: CalendarEvent) => !event.recurrenceRule && event.endAt.getTime() < Date.now();
const audience = (event: Event) =>
  event.visibility === "FAMILY"
    ? undefined
    : [event.createdByMemberId, ...event.attendees.map((row) => row.memberId)].filter((id) => id !== null);

const tell = (
  tx: Tx,
  actor: Actor,
  event: Event,
  type: string,
  title: "New event" | "Event changed" | "Event cancelled",
  memberIds = audience(event),
) =>
  notifyFamily(tx, {
    familyId: event.familyId,
    actorUserId: actor.user.id,
    memberIds,
    category: "events",
    type,
    text: (t) => ({ title: t(title), body: event.title }),
    link: title === "Event cancelled" ? "/agenda" : linkTo(event.id),
    // Moving an event five times is one change to everybody else.
    replaceUnread: title === "Event changed",
  });

export async function eventAdded(tx: Tx, actor: Actor, eventId: string) {
  const event = await load(tx, eventId);
  if (!over(event)) await tell(tx, actor, event, NOTIFICATION_TYPES.EVENT_CREATED, "New event");
}

/** `invited` are the attendees from before the change. */
export async function eventChanged(tx: Tx, actor: Actor, before: CalendarEvent, invited: Set<string>) {
  const event = await load(tx, before.id);
  const people = audience(event);
  if (people)
    // Whoever can't see the event any more shouldn't keep its title either.
    await tx.notification.deleteMany({
      where: {
        familyId: event.familyId,
        link: linkTo(event.id),
        user: { memberships: { none: { familyId: event.familyId, id: { in: people } } } },
      },
    });
  if (over(event)) return;
  const added = before.visibility === "PRIVATE" && people ? people.filter((id) => !invited.has(id) && id !== before.createdByMemberId) : [];
  if (added.length) await tell(tx, actor, event, NOTIFICATION_TYPES.EVENT_CREATED, "New event", added);
  // A new colour or description is not worth a notification.
  const moved =
    before.startAt.getTime() !== event.startAt.getTime() ||
    before.endAt.getTime() !== event.endAt.getTime() ||
    before.allDay !== event.allDay ||
    before.recurrenceRule !== event.recurrenceRule ||
    before.title !== event.title ||
    (before.location ?? "") !== (event.location ?? "");
  if (moved)
    await tell(tx, actor, event, NOTIFICATION_TYPES.EVENT_MODIFIED, "Event changed", people?.filter((id) => !added.includes(id)));
}

export async function eventCancelled(tx: Tx, actor: Actor, eventId: string) {
  const event = await load(tx, eventId);
  await forgetNotifications(tx, event.familyId, linkTo(eventId));
  if (!over(event)) await tell(tx, actor, event, NOTIFICATION_TYPES.EVENT_MODIFIED, "Event cancelled");
}
