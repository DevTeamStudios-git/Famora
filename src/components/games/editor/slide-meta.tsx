"use client";

import { CircleDot, Heading, Image as ImageIcon, ListChecks, ListOrdered, MapPin, MonitorPlay, ToggleLeft, Trophy, Vote } from "lucide-react";

import { SLIDE_FACTS, type SlideType } from "@/lib/games/builder/slides";
import type { Translator } from "@/lib/i18n/types";

export const SLIDE_ICONS: Record<SlideType, typeof CircleDot> = {
  TITLE: Heading,
  SINGLE_CHOICE: CircleDot,
  MULTIPLE_SELECT: ListChecks,
  TRUE_FALSE: ToggleLeft,
  PUZZLE: ListOrdered,
  MAP_PIN: MapPin,
  POLL: Vote,
  IMAGE: ImageIcon,
  VIDEO: MonitorPlay,
  LEADERBOARD: Trophy,
};

export const slideLabel = (type: SlideType, t: Translator) => t(SLIDE_FACTS[type].label);

const tiles = (count: 2 | 4, marked: number[]) =>
  Array.from({ length: count }, (_, i) => {
    const x = 8 + (i % 2) * 41;
    const y = count === 2 ? 32 : 28 + Math.floor(i / 2) * 13;
    return (
      <g key={i}>
        <rect x={x} y={y} width="39" height={count === 2 ? 18 : 11} rx="3" fill={`var(--play-${["coral", "teal", "amber", "blue"][i]})`} />
        {marked.includes(i) ? <circle cx={x + 32} cy={y + (count === 2 ? 9 : 5.5)} r="3" fill="#fff" /> : null}
      </g>
    );
  });
const heading = <rect x="22" y="10" width="52" height="6" rx="3" fill="currentColor" opacity="0.55" />;

const MINIS: Record<SlideType, React.ReactNode> = {
  SINGLE_CHOICE: <>{heading}{tiles(4, [1])}</>,
  MULTIPLE_SELECT: <>{heading}{tiles(4, [0, 3])}</>,
  TRUE_FALSE: <>{heading}{tiles(2, [0])}</>,
  PUZZLE: (
    <>
      {["blue", "coral", "teal"].map((c, i) => (
        <g key={c}>
          <rect x="20" y={9 + i * 14} width="56" height="11" rx="3" fill={`var(--play-${c})`} />
          <path d={`M26 ${12.5 + i * 14}h3M26 ${15.5 + i * 14}h3`} stroke="#fff" strokeWidth="1.4" />
        </g>
      ))}
    </>
  ),
  MAP_PIN: (
    <>
      <rect x="10" y="6" width="76" height="48" rx="5" fill="var(--play-blue-soft)" />
      <path d="M10 40c12-10 20 2 32-8s14-20 30-18l14 4v31a5 5 0 0 1-5 5H15a5 5 0 0 1-5-5z" fill="var(--play-teal)" />
      <circle cx="54" cy="31" r="12" fill="#fff" opacity="0.45" />
      <path d="M54 33s-8-9-8-15a8 8 0 0 1 16 0c0 6-8 15-8 15z" fill="var(--play-coral)" />
      <circle cx="54" cy="18" r="3" fill="#fff" />
    </>
  ),
  POLL: (
    <>
      {([["teal", 58], ["amber", 34], ["violet", 46]] as const).map(([c, w], i) => (
        <g key={c}>
          <rect x="16" y={11 + i * 14} width="64" height="9" rx="4.5" fill="currentColor" opacity="0.12" />
          <rect x="16" y={11 + i * 14} width={w} height="9" rx="4.5" fill={`var(--play-${c})`} />
        </g>
      ))}
    </>
  ),
  TITLE: (
    <>
      <rect x="0" y="0" width="96" height="60" fill="var(--play-stage)" />
      <rect x="18" y="22" width="60" height="8" rx="4" fill="#fff" />
      <rect x="30" y="36" width="36" height="4" rx="2" fill="#fff" opacity="0.6" />
    </>
  ),
  IMAGE: (
    <>
      <rect x="14" y="8" width="68" height="38" rx="4" fill="var(--play-blue-soft)" />
      <path d="M14 42l20-18 14 12 10-8 24 18H18a4 4 0 0 1-4-4z" fill="var(--play-blue)" />
      <circle cx="66" cy="18" r="5" fill="var(--play-amber)" />
      <rect x="30" y="51" width="36" height="4" rx="2" fill="currentColor" opacity="0.4" />
    </>
  ),
  VIDEO: (
    <>
      <rect x="12" y="8" width="72" height="44" rx="5" fill="var(--play-stage)" />
      <path d="M42 21v18l16-9z" fill="#fff" />
    </>
  ),
  LEADERBOARD: (
    <>
      <path d="M14 52l3-14h16l3 14zM60 52l3-9h16l3 9z" fill="var(--play-teal)" />
      <path d="M35 52l4-26h18l4 26z" fill="var(--play-amber)" />
      <circle cx="25" cy="31" r="5" fill="currentColor" opacity="0.5" />
      <circle cx="48" cy="17" r="6" fill="currentColor" opacity="0.7" />
      <circle cx="71" cy="36" r="5" fill="currentColor" opacity="0.5" />
    </>
  ),
};

/** A tiny original drawing of what the slide looks like. */
export function SlideMini({ type, className }: { type: SlideType; className?: string }) {
  return (
    <svg viewBox="0 0 96 60" className={className} aria-hidden>
      {MINIS[type]}
    </svg>
  );
}
