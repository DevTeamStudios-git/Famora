import { PlayroomHub } from "@/components/games/hub/playroom-hub";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { hasPermission } from "@/lib/authorization/authorization";
import { getT } from "@/lib/i18n/server";
import { GAME_KEYS } from "@/lib/games/game-catalog";
import { GameError, isGameEnabled, requireGameAccess } from "@/server/games/access";
import { listMyActiveGames, listRecentGames } from "@/server/queries/games";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Playroom") };
}

export default async function PlayroomPage() {
  let access;
  try {
    access = await requireGameAccess("games.read", null);
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const switches = await Promise.all(GAME_KEYS.map((game) => isGameEnabled(access, game)));
  const games = GAME_KEYS.filter((_, i) => switches[i]);
  const quizora = games.includes("QUIZORA");
  const [active, recent] = quizora
    ? await Promise.all([listMyActiveGames(), listRecentGames(6)])
    : [[], []];

  return (
    <PlayroomHub
      games={games}
      active={active}
      recent={recent}
      canPlay={hasPermission(access.membership, "games.play")}
      canHost={hasPermission(access.membership, "games.host")}
    />
  );
}
