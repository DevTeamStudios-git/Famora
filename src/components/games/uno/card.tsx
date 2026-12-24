import { CARD_COLORS, CARD_EDGE, CARD_HEIGHT, CARD_WIDTH, COLOR_NAMES, COLOR_SHAPES, cardArt, cardBack, type Card, type CardColor } from "@/lib/games/uno";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/** Decorative: whatever holds it says which card it is. No card is a back. */
export function UnoCard({ card, className }: { card?: Card; className?: string }) {
  const art = card ? cardArt(card) : cardBack();
  return (
    <svg viewBox={`0 0 ${CARD_WIDTH} ${CARD_HEIGHT}`} className={cn("block select-none", className)} aria-hidden>
      <rect width={CARD_WIDTH} height={CARD_HEIGHT} rx={13} fill={CARD_EDGE} />
      <rect x={0.75} y={0.75} width={CARD_WIDTH - 1.5} height={CARD_HEIGHT - 1.5} rx={12.25} fill="none" stroke="#1f2b3d" strokeOpacity={0.3} strokeWidth={1.5} />
      <rect x={6} y={6} width={CARD_WIDTH - 12} height={CARD_HEIGHT - 12} rx={8} fill={art.fill} />
      {art.marks.map((mark, index) => (
        <path
          key={index}
          d={mark.d}
          transform={`translate(${mark.x} ${mark.y}) scale(${mark.scale})`}
          fill={mark.fill ?? "none"}
          stroke={mark.stroke}
          strokeWidth={mark.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {art.labels.map((label, index) => (
        <text key={index} x={label.x} y={label.y} fontSize={label.size} fontWeight={700} textAnchor="middle" fill={art.ink}>
          {label.text}
        </text>
      ))}
    </svg>
  );
}

export function ColorShape({ color, className }: { color: CardColor; className?: string }) {
  return (
    <svg viewBox="-1.3 -1.3 2.6 2.6" className={cn("size-5 shrink-0", className)} aria-hidden>
      <path d={COLOR_SHAPES[color]} fill="currentColor" />
    </svg>
  );
}

/** A color by fill, shape and name. */
export function ColorChip({ color }: { color: CardColor }) {
  const t = useT();
  const { fill, ink } = CARD_COLORS[color];
  return (
    <span className="inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-semibold" style={{ background: fill, color: ink }}>
      <ColorShape color={color} className="size-4" /> {t(COLOR_NAMES[color])}
    </span>
  );
}
