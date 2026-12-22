"use client";

import { useState } from "react";
import { Star } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SlideMini, slideLabel } from "@/components/games/editor/slide-meta";
import { SLIDE_FACTS, SLIDE_GROUPS, SLIDE_TYPES, type SlideType } from "@/lib/games/builder/slides";
import { useT } from "@/lib/i18n/client";

/** Pick what kind of slide to add. A quiz has at most one final leaderboard. */
export function AddSlideMenu({ onAdd, hasLeaderboard, children }: { onAdd: (type: SlideType) => void; hasLeaderboard: boolean; children: React.ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="famora-play max-h-[88dvh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Add a slide")}</DialogTitle>
          <DialogDescription>{t("Questions earn points. Everything else sets the scene.")}</DialogDescription>
        </DialogHeader>
        {SLIDE_GROUPS.map((group) => (
          <section key={group.id} aria-labelledby={`slides-${group.id}`} className="space-y-2.5">
            <h3 id={`slides-${group.id}`} className="text-[13.5px] font-semibold text-muted-foreground">
              {t(group.label)}
            </h3>
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {SLIDE_TYPES.filter((type) => SLIDE_FACTS[type].group === group.id).map((type) => {
                const taken = type === "LEADERBOARD" && hasLeaderboard;
                return (
                  <li key={type}>
                    <button
                      type="button"
                      disabled={taken}
                      onClick={() => {
                        onAdd(type);
                        setOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-2.5 text-left transition-colors hover:border-primary hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                    >
                      <SlideMini type={type} className="h-[60px] w-24 shrink-0 rounded-lg bg-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 text-[14.5px] font-semibold">
                          {slideLabel(type, t)}
                          {SLIDE_FACTS[type].scored ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--play-amber-soft)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--play-amber)]">
                              <Star className="size-3" aria-hidden /> {t("Scored")}
                            </span>
                          ) : null}
                        </span>
                        <span className="block text-[12.5px] text-muted-foreground">{taken ? t("This quiz already has one.") : t(SLIDE_FACTS[type].hint)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
