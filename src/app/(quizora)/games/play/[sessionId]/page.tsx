import { notFound, redirect } from "next/navigation";

import { PlayerScreen } from "@/components/games/live/player-screen";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { getSessionView } from "@/server/queries/games";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Play · Quizora") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PlayPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  if (!UUID.test(sessionId)) notFound();
  const result = await getSessionView(sessionId);
  if (!result.ok) return <PlayroomUnavailable message={result.error} />;
  const view = result.data;
  if (view.state === "COMPLETED" || view.state === "CANCELLED") redirect(`/games/results/${sessionId}`);
  if (view.role !== "PARTICIPANT") redirect(`/games/host/${sessionId}`);
  return <PlayerScreen initial={view} />;
}
