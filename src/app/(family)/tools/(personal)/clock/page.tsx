import type { Metadata } from "next";
import { ClockApp } from "@/components/tools/clock/clock-app";
import { getT } from "@/lib/i18n/server";
import { requireAccess } from "@/server/workspace-access";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Clock") };
}
export default async function Page() {
  await requireAccess(undefined, "clock");
  return <ClockApp />;
}
