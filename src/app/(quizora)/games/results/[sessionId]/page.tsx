import { notFound, redirect } from "next/navigation";

import { ResultsScreen } from "@/components/games/live/results-screen";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { hasPermission } from "@/lib/authorization/authorization";
import { GameError, requireGameAccess } from "@/server/games/access";
import { getResults } from "@/server/queries/games";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Results · Quizora") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ResultsPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  if (!UUID.test(sessionId)) notFound();
  let canHost = false;
  try {
    const access = await requireGameAccess("games.read");
    canHost = hasPermission(access.membership, "games.host");
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const result = await getResults(sessionId);
  if (!result.ok) {
    // A game that is still running sends players back to it.
    if (result.error === "This game is still in progress.") redirect(`/games/play/${sessionId}`);
    return <PlayroomUnavailable message={result.error} />;
  }
  return <ResultsScreen results={result.data} canHost={canHost} />;
}
