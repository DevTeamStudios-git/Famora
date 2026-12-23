import { redirect } from "next/navigation";

import { CodeForm } from "@/components/games/hub/code-form";
import { getT } from "@/lib/i18n/server";
import { findByCode } from "@/server/queries/game-tables";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Join with a code · Playroom") };
}

/** One box for every code: sends quizzes and tables to their own page. */
export default async function EnterPage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const t = await getT();
  const { code } = await searchParams;
  const typed = typeof code === "string" ? code.trim() : "";
  const result = typed ? await findByCode(typed) : null;
  if (result?.ok)
    redirect(result.data.kind === "QUIZ" ? `/games/join?code=${result.data.code}` : `/games/table/${result.data.tableId}`);
  return (
    <div className="flex flex-1 items-center justify-center py-6">
      <section className="play-stage w-full max-w-md space-y-4 rounded-3xl p-6 sm:p-8">
        <h1 className="text-2xl font-semibold">{t("Join a game")}</h1>
        {result ? (
          <p role="alert" className="rounded-xl bg-white/10 px-4 py-3 text-sm">{t(result.error)}</p>
        ) : null}
        <CodeForm code={typed.slice(0, 7)} />
      </section>
    </div>
  );
}
