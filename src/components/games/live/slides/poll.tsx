"use client";

import { answerAccent } from "@/components/games/live/ui";
import type { QuestionView } from "@/lib/games/projections";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/** Bars with counts and shares of the people who voted. */
export function PollResults({
  options,
  votes,
  voterCount,
  voters,
  mine = [],
  big,
}: {
  options: Pick<QuestionView["options"][number], "id" | "label" | "text">[];
  votes: Record<string, number>;
  voterCount: number;
  voters?: Record<string, string[]> | null;
  mine?: string[];
  big?: boolean;
}) {
  const t = useT();
  const most = Math.max(1, ...options.map((o) => votes[o.id] ?? 0));
  return (
    <ul className="space-y-3">
      {options.map((o, i) => {
        const count = votes[o.id] ?? 0;
        const share = voterCount ? Math.round((count / voterCount) * 100) : 0;
        return (
          <li key={o.id} data-accent={answerAccent(i)} className="rounded-2xl bg-card p-3 text-foreground sm:p-4">
            <div className="flex items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--pa)] font-semibold text-white dark:text-[#141c29]" aria-hidden>
                {o.label}
              </span>
              <span className={cn("min-w-0 flex-1 font-medium", big ? "text-[17px] sm:text-[21px]" : "text-[15.5px]")}>
                {o.text}
                {mine.includes(o.id) ? <span className="ml-2 text-[13px] font-normal text-muted-foreground">{t("Your vote")}</span> : null}
              </span>
              <span className="text-right tabular-nums">
                <span className={cn("block font-semibold", big ? "text-[20px]" : "text-[16px]")}>{share}%</span>
                <span className="block text-[12.5px] text-muted-foreground">{count === 1 ? t("1 vote") : t("{count} votes", { count })}</span>
              </span>
            </div>
            <div className="mt-2.5 h-3 overflow-hidden rounded-full bg-[var(--pa-soft)]" aria-hidden>
              <div className="play-bar h-full rounded-full bg-[var(--pa)]" style={{ width: `${(count / most) * 100}%` }} />
            </div>
            {voters?.[o.id]?.length ? <p className="mt-2 text-[13px] text-muted-foreground">{voters[o.id].join(", ")}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}
