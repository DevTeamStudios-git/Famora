import { headers } from "next/headers";

import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { TableScreen } from "@/components/games/table/table-screen";
import { getT } from "@/lib/i18n/server";
import { syncTable } from "@/server/actions/game-tables";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Game table · Playroom") };
}

export default async function TablePage({ params }: { params: Promise<{ tableId: string }> }) {
  const { tableId } = await params;
  const result = await syncTable({ tableId });
  if (!result.ok) return <PlayroomUnavailable message={result.error} />;
  const head = await headers();
  const host = head.get("x-forwarded-host") ?? head.get("host") ?? "";
  const protocol = head.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return <TableScreen key={tableId} initial={result.data} siteUrl={`${protocol}://${host}`} />;
}
