import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Calculator } from "@/components/tools/calculator/calculator";
import { getT } from "@/lib/i18n/server";
import { prisma } from "@/lib/prisma/client";
import { requireAccess } from "@/server/workspace-access";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Calculator") };
}
export default async function Page() {
  const { familyId } = await requireAccess();
  const flag = await prisma.familyFeature.findFirst({ where: { familyId, key: "calculator" }, select: { enabled: true } });
  if (flag?.enabled === false) notFound();
  return <Calculator />;
}
