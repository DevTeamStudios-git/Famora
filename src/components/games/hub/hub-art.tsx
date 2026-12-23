// Original artwork for the Playroom's game cards: plain SVG in the game
// accents, drawn for Famora. Decorative only, so the parent hides it from
// screen readers.

const size = "h-32 w-auto";

/** Answer tiles around a countdown ring. */
export function QuizoraArt() {
  const tiles = [
    { x: 34, y: 18, color: "coral", letter: "A" },
    { x: 134, y: 18, color: "teal", letter: "B" },
    { x: 34, y: 70, color: "amber", letter: "C" },
    { x: 134, y: 70, color: "blue", letter: "D" },
  ];
  return (
    <svg viewBox="0 0 240 128" className={size}>
      {tiles.map((tile) => (
        <g key={tile.letter} transform={`translate(${tile.x} ${tile.y})`}>
          <rect width="72" height="42" rx="11" fill={`var(--play-${tile.color})`} />
          <text x="14" y="27" fontSize="16" fontWeight="600" fill="var(--card)">{tile.letter}</text>
          <rect x="32" y="18" width="26" height="6" rx="3" fill="var(--card)" opacity="0.65" />
        </g>
      ))}
      <circle cx="120" cy="65" r="25" fill="var(--card)" />
      <circle cx="120" cy="65" r="18" fill="none" stroke="var(--play-amber-soft)" strokeWidth="6" />
      <circle cx="120" cy="65" r="18" fill="none" stroke="var(--play-amber)" strokeWidth="6" strokeLinecap="round" strokeDasharray="76 114" transform="rotate(-90 120 65)" />
    </svg>
  );
}

/** A king and a pawn facing each other on a strip of board. */
export function ChessArt() {
  return (
    <svg viewBox="0 0 240 128" className={size}>
      {Array.from({ length: 12 }, (_, i) => (
        <rect
          key={i}
          x={24 + (i % 6) * 32}
          y={92 + Math.floor(i / 6) * 18}
          width="32"
          height="18"
          fill={(i + Math.floor(i / 6)) % 2 ? "var(--play-teal)" : "var(--card)"}
        />
      ))}
      <g fill="var(--play-teal)" stroke="var(--card)" strokeWidth="2.5" strokeLinejoin="round">
        <path d="M84 8h8v8h8v8h-8v9h-8v-9h-8v-8h8z" />
        <path d="M88 32c17-9 30 1 26 15-2 9-9 15-12 22H74c-3-7-10-13-12-22-4-14 9-24 26-15z" />
        <path d="M72 69h32l3 13H69z" />
        <rect x="62" y="82" width="52" height="15" rx="5" />
      </g>
      <g fill="var(--card)" stroke="var(--play-teal)" strokeWidth="3" strokeLinejoin="round">
        <path d="M142 66h24l5 18h-34z" />
        <circle cx="154" cy="50" r="13" />
        <rect x="141" y="62" width="26" height="8" rx="4" />
        <rect x="132" y="83" width="44" height="14" rx="5" />
      </g>
    </svg>
  );
}

/** Four fanned cards; each color has its own symbol as well. */
export function UnoArt() {
  const cards = [
    { color: "coral", angle: -24, symbol: <circle r="11" /> },
    { color: "amber", angle: -8, symbol: <path d="M0-13 13 10h-26z" /> },
    { color: "green", angle: 8, symbol: <rect x="-10" y="-10" width="20" height="20" rx="2" /> },
    { color: "blue", angle: 24, symbol: <path d="M0-14 12 0 0 14-12 0z" /> },
  ];
  return (
    <svg viewBox="0 0 240 128" className={size}>
      {cards.map((card) => (
        <g key={card.color} transform={`rotate(${card.angle} 120 190)`}>
          <rect x="92" y="18" width="56" height="84" rx="10" fill={`var(--play-${card.color})`} stroke="var(--card)" strokeWidth="4" />
          <g transform="translate(120 60)" fill="var(--card)">{card.symbol}</g>
          <g transform="translate(103 31) scale(0.36)" fill="var(--card)">{card.symbol}</g>
        </g>
      ))}
    </svg>
  );
}
