import { redirect } from "next/navigation";
import { addDays, startOfWeek } from "date-fns";
import { getAccessState } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/authorization";
import { getFamilyWithFeatures } from "@/server/queries/family";
import {
  listFamilyEvents,
  listFamilyMembersForAgenda,
} from "@/server/queries/agenda";
import { AgendaTabs } from "@/components/agenda/agenda-tabs";
import { FamilyTempo } from "@/components/agenda/family-tempo";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Family Tempo") };
}

/** Thrown when someone outside the allowed audience opens Family Tempo. */
class FamilyTempoAccessError extends Error {
  constructor(reason: string) {
    super(`Family Tempo: ${reason}`);
    this.name = "FamilyTempoAccessError";
  }
}

/**
 * Family Tempo — a Tempo-style shared agenda for the whole family. Every
 * active family member with `agenda.read` sees the same family calendar;
 * anyone else gets an error (rendered by ./error.tsx), never an empty page.
 */
export default async function FamilyTempoPage() {
  const access = await getAccessState();
  if (access.status === "unauthenticated") redirect("/login");
  if (access.status !== "authorized")
    throw new FamilyTempoAccessError("you are not a member of this family.");

  const family = await getFamilyWithFeatures(access.familyId);
  if (!family?.features.has("agenda"))
    throw new FamilyTempoAccessError("the agenda is turned off for this family.");
  if (!hasPermission(access.membership, "agenda.read"))
    throw new FamilyTempoAccessError("you are not allowed to view the family agenda.");

  const weekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
  const [events, members] = await Promise.all([
    listFamilyEvents(
      access.familyId,
      access.memberId,
      addDays(weekStart, -7),
      addDays(weekStart, 42),
    ),
    listFamilyMembersForAgenda(access.familyId, access.internalRole),
  ]);

  const m = access.membership;
  return (
    <div className="agenda-full-bleed flex min-h-0 flex-1 flex-col">
      <AgendaTabs active="tempo" />
      <FamilyTempo
        familyName={family.name}
        memberId={access.memberId}
        initialEvents={events}
        members={members}
        permissions={{
          canCreate: hasPermission(m, "agenda.event.create"),
          canDeleteOwn: hasPermission(m, "agenda.event.delete.own"),
          canDeleteAny: hasPermission(m, "agenda.event.delete.any"),
        }}
      />
    </div>
  );
}
