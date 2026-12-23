import { NewUnoGame } from "@/components/games/uno/uno-options";
import { GamePage } from "@/components/games/hub/game-page";
import { GAME_NAMES } from "@/lib/games/game-catalog";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: `${GAME_NAMES.UNO} · ${t("Playroom")}` };
}

export default async function UnoPage() {
  const t = await getT();
  return (
    <GamePage
      game="UNO"
      intro={t("Match colors and symbols, and be the first to empty your hand.")}
      finishedHint={t("Finished games appear here, with the final scores.")}
    >
      <NewUnoGame />
    </GamePage>
  );
}
