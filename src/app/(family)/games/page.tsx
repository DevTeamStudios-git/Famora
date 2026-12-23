import { PlayroomHub } from "@/components/games/hub/playroom-hub";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { getT } from "@/lib/i18n/server";
import { GameError } from "@/server/games/access";
import { getHub } from "@/server/queries/game-tables";
import { listRecentGames } from "@/server/queries/games";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Playroom") };
}

export default async function PlayroomPage() {
  let hub;
  try {
    hub = await getHub();
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const quizora = hub.games.some((entry) => entry.game === "QUIZORA");
  return <PlayroomHub hub={hub} recent={quizora ? await listRecentGames(6) : []} />;
}
