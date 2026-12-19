import { JoinForm } from "@/components/games/live/join-form";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { GameError, requireGameAccess } from "@/server/games/access";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Join a game · Quizora") };
}

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  try {
    await requireGameAccess("games.play");
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const { code } = await searchParams;
  return (
    <div className="flex flex-1 items-center justify-center py-6">
      <JoinForm initialCode={typeof code === "string" ? code : ""} />
    </div>
  );
}
