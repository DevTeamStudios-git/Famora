import { NewChessGame } from "@/components/games/chess/chess-options";
import { GamePage } from "@/components/games/hub/game-page";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Chess · Playroom") };
}

export default async function ChessPage() {
  const t = await getT();
  return (
    <GamePage
      game="CHESS"
      intro={t("The classic duel, quick or over several days.")}
      finishedHint={t("Finished games appear here, to replay move by move.")}
    >
      <NewChessGame />
    </GamePage>
  );
}
