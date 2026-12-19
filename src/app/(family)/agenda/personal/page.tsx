import { redirect } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { getAccessState } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/authorization";
import { getFamilyWithFeatures } from "@/server/queries/family";
import { EmptyState } from "@/components/core/empty-state";
import { AgendaTabs } from "@/components/agenda/agenda-tabs";
import { TempoAgendaEmbed } from "@/components/agenda/tempo-agenda-embed";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Personal Agenda") };
}

export default async function PersonalAgendaPage() {
  const t = await getT();
  const access = await getAccessState();
  if (access.status !== "authorized") redirect(access.status === "unauthenticated" ? "/login" : "/access-denied");
  const family = await getFamilyWithFeatures(access.familyId);
  if (!hasPermission(access.membership, "agenda.read") || !family?.features.has("agenda")) {
    return <EmptyState icon={CalendarDays} title={t("Personal Agenda is unavailable")} description={t("Your family administrator can enable agenda access in family settings.")} />;
  }
  return <div className="agenda-full-bleed flex min-h-0 flex-1 flex-col"><AgendaTabs active="personal" /><TempoAgendaEmbed /></div>;
}
