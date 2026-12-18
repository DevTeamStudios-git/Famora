// Original Quizora visuals: wordmark, hero illustration and category covers.
// Pure SVG/CSS on Famora tokens — no third-party art, no emoji.

import {
  Camera,
  Clapperboard,
  FlaskConical,
  Globe2,
  Landmark,
  Lightbulb,
  Music,
  Shapes,
  Trophy,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";

import { ACCENT_COLORS, type AccentColor } from "@/lib/games/constants";
import { cn } from "@/lib/utils";

const CATEGORY_STYLE: Record<string, { icon: LucideIcon; accent: AccentColor; motif: Motif }> = {
  FAMILY_KNOWLEDGE: { icon: Users, accent: "coral", motif: "rings" },
  GENERAL_KNOWLEDGE: { icon: Lightbulb, accent: "amber", motif: "dots" },
  GEOGRAPHY: { icon: Globe2, accent: "teal", motif: "contours" },
  SCIENCE: { icon: FlaskConical, accent: "blue", motif: "grid" },
  HISTORY: { icon: Landmark, accent: "amber", motif: "stripes" },
  ENTERTAINMENT: { icon: Clapperboard, accent: "violet", motif: "dots" },
  SPORTS: { icon: Trophy, accent: "green", motif: "stripes" },
  MUSIC: { icon: Music, accent: "violet", motif: "waves" },
  FOOD: { icon: UtensilsCrossed, accent: "coral", motif: "grid" },
  FAMILY_MEMORIES: { icon: Camera, accent: "teal", motif: "rings" },
};

type Motif = "rings" | "dots" | "contours" | "grid" | "stripes" | "waves";

function hash(value: string) {
  let h = 0;
  for (const ch of value) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function categoryStyle(category: string) {
  const known = CATEGORY_STYLE[category];
  if (known) return known;
  const motifs: Motif[] = ["rings", "dots", "contours", "grid", "stripes", "waves"];
  const h = hash(category);
  return { icon: Shapes, accent: ACCENT_COLORS[h % ACCENT_COLORS.length], motif: motifs[h % motifs.length] };
}

export function quizAccent(category: string, accentColor: string | null): AccentColor {
  return (ACCENT_COLORS as readonly string[]).includes(accentColor ?? "")
    ? (accentColor as AccentColor)
    : categoryStyle(category).accent;
}

/** Quizora wordmark: a four-quadrant "turn dial" plus the name. */
export function QuizoraMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <path d="M16 3a13 13 0 0 1 13 13h-6a7 7 0 0 0-7-7z" fill="var(--play-coral)" />
        <path d="M29 16a13 13 0 0 1-13 13v-6a7 7 0 0 0 7-7z" fill="var(--play-teal)" />
        <path d="M16 29A13 13 0 0 1 3 16h6a7 7 0 0 0 7 7z" fill="var(--play-amber)" />
        <path d="M3 16A13 13 0 0 1 16 3v6a7 7 0 0 0-7 7z" fill="var(--play-blue)" />
        <circle cx="16" cy="16" r="3" fill="currentColor" />
      </svg>
      {compact ? null : (
        <span className="text-[19px] font-semibold tracking-[-0.02em]">
          Quiz<span className="text-[var(--play-coral)]">ora</span>
        </span>
      )}
    </span>
  );
}

/** Hero illustration: three fanned answer cards and a countdown ring. */
export function HeroIllustration({ className }: { className?: string }) {
  const cards = [
    { letter: "A", accent: "coral", rotate: -9, x: 0 },
    { letter: "B", accent: "teal", rotate: 0, x: 62 },
    { letter: "C", accent: "amber", rotate: 8, x: 124 },
  ];
  return (
    <div className={cn("play-hero relative h-[168px] w-[248px]", className)} aria-hidden>
      {cards.map((card, i) => (
        <div
          key={card.letter}
          data-i={i}
          data-accent={card.accent}
          className="play-card-tilt absolute bottom-0 flex h-[124px] w-[96px] flex-col justify-between rounded-2xl border border-white/10 bg-[var(--pa-soft)] p-3 shadow-[0_10px_30px_-12px_rgb(0_0_0/0.55)]"
          style={{ left: card.x, transform: `rotate(${card.rotate}deg)` }}
        >
          <span className="flex size-7 items-center justify-center rounded-lg bg-[var(--pa)] text-sm font-semibold text-white dark:text-[#141c29]">
            {card.letter}
          </span>
          <span className="space-y-1.5">
            <span className="block h-1.5 w-14 rounded-full bg-[var(--pa)] opacity-60" />
            <span className="block h-1.5 w-9 rounded-full bg-[var(--pa)] opacity-35" />
          </span>
        </div>
      ))}
      <svg viewBox="0 0 64 64" className="absolute -top-1 right-0 size-16">
        <circle cx="32" cy="32" r="26" fill="var(--play-stage-raised)" stroke="var(--play-stage-muted)" strokeOpacity="0.35" strokeWidth="6" />
        <circle cx="32" cy="32" r="26" fill="none" stroke="var(--play-amber)" strokeWidth="6" strokeLinecap="round" strokeDasharray="163" strokeDashoffset="55" transform="rotate(-90 32 32)" />
        <text x="32" y="38" textAnchor="middle" fontSize="17" fontWeight="600" fill="var(--play-stage-foreground)">14</text>
      </svg>
    </div>
  );
}

function MotifPattern({ motif, id }: { motif: Motif; id: string }) {
  switch (motif) {
    case "rings":
      return (
        <pattern id={id} width="44" height="44" patternUnits="userSpaceOnUse">
          <circle cx="22" cy="22" r="12" fill="none" stroke="var(--pa)" strokeOpacity="0.22" strokeWidth="3" />
        </pattern>
      );
    case "dots":
      return (
        <pattern id={id} width="18" height="18" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="2.2" fill="var(--pa)" fillOpacity="0.25" />
        </pattern>
      );
    case "contours":
      return (
        <pattern id={id} width="80" height="40" patternUnits="userSpaceOnUse">
          <path d="M0 20 Q20 4 40 20 T80 20" fill="none" stroke="var(--pa)" strokeOpacity="0.22" strokeWidth="2" />
          <path d="M0 34 Q20 18 40 34 T80 34" fill="none" stroke="var(--pa)" strokeOpacity="0.14" strokeWidth="2" />
        </pattern>
      );
    case "grid":
      return (
        <pattern id={id} width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0V24" fill="none" stroke="var(--pa)" strokeOpacity="0.18" strokeWidth="1.5" />
        </pattern>
      );
    case "stripes":
      return (
        <pattern id={id} width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="8" height="22" fill="var(--pa)" fillOpacity="0.14" />
        </pattern>
      );
    case "waves":
      return (
        <pattern id={id} width="40" height="20" patternUnits="userSpaceOnUse">
          <path d="M0 10 C10 0 30 20 40 10" fill="none" stroke="var(--pa)" strokeOpacity="0.24" strokeWidth="2.5" />
        </pattern>
      );
  }
}

/**
 * Card cover: the uploaded image when there is one, otherwise an original
 * patterned cover in the quiz's accent with its category icon.
 */
export function QuizCover({
  category,
  accent,
  imageUrl,
  className,
  iconSize = "md",
}: {
  category: string;
  accent: AccentColor;
  imageUrl?: string | null;
  className?: string;
  iconSize?: "md" | "lg";
}) {
  const { icon: Icon, motif } = categoryStyle(category);
  const id = `motif-${motif}-${accent}`;
  return (
    <div data-accent={accent} className={cn("relative overflow-hidden bg-[var(--pa-soft)]", className)}>
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Storage URL
        <img src={imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <>
          <svg className="absolute inset-0 size-full" aria-hidden>
            <defs>
              <MotifPattern motif={motif} id={id} />
            </defs>
            <rect width="100%" height="100%" fill={`url(#${id})`} />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span
              className={cn(
                "flex items-center justify-center rounded-2xl bg-card text-[var(--pa)] shadow-[0_6px_20px_-10px_rgb(0_0_0/0.35)]",
                iconSize === "lg" ? "size-16 [&_svg]:size-8" : "size-12 [&_svg]:size-6",
              )}
            >
              <Icon aria-hidden />
            </span>
          </div>
        </>
      )}
    </div>
  );
}
