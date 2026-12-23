import { JOIN_CODE_LENGTH } from "@/lib/games/codes";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";

/** A plain form: /games/enter works out what the code opens. */
export async function CodeForm({ code, className }: { code?: string; className?: string }) {
  const t = await getT();
  return (
    <form action="/games/enter" className={cn("w-full space-y-2", className)}>
      <label htmlFor="hub-code" className="block text-[13px] font-medium">
        {t("Join with a code")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="hub-code"
          name="code"
          required
          defaultValue={code}
          // Room for a pasted "ABC 234".
          maxLength={JOIN_CODE_LENGTH + 1}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="h-12 min-w-40 flex-1 rounded-xl border border-white/20 bg-white/10 px-4 text-lg font-semibold uppercase tracking-[0.12em] outline-none focus-visible:border-white/70 focus-visible:ring-2 focus-visible:ring-white/40 lg:w-44 lg:flex-none"
        />
        <button className="inline-flex h-12 grow items-center justify-center rounded-xl sm:grow-0 bg-[var(--play-coral)] px-5 text-sm font-medium text-white hover:brightness-110 dark:text-[#141c29]">
          {t("Join game")}
        </button>
      </div>
    </form>
  );
}
