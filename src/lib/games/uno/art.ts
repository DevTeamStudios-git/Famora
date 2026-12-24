// Original card art, described once and drawn by both apps. Every color has a
// large shape of its own; nothing here follows another maker's cards.

import { colorOf, kindOf, type Card, type CardColor } from "./cards";

export const CARD_WIDTH = 100;
export const CARD_HEIGHT = 150;

export const CARD_COLORS: Record<CardColor, { fill: string; shape: string; ink: string }> = {
  R: { fill: "#b8392e", shape: "#d9695c", ink: "#fffaf0" },
  Y: { fill: "#e3b23c", shape: "#f6d684", ink: "#2b2412" },
  G: { fill: "#2f6b45", shape: "#559770", ink: "#fffaf0" },
  B: { fill: "#2c55a5", shape: "#5b82cf", ink: "#fffaf0" },
};
export const CARD_EDGE = "#fffaf0";
export const CARD_DARK = "#1f2b3d";

/** Circle, triangle, square and diamond around 0,0, about 2 units across. */
export const COLOR_SHAPES: Record<CardColor, string> = {
  R: "M0-0.95A0.95 0.95 0 1 1 0 0.95A0.95 0.95 0 1 1 0-0.95Z",
  Y: "M0-1 1.05 0.8H-1.05Z",
  G: "M-0.85-0.85H0.85V0.85H-0.85Z",
  B: "M0-1.1 0.95 0 0 1.1-0.95 0Z",
};

export type CardMark = { d: string; x: number; y: number; scale: number; fill?: string; stroke?: string; width?: number };
export type CardLabel = { text: string; x: number; y: number; size: number };
export type CardArt = { fill: string; ink: string; marks: CardMark[]; labels: CardLabel[] };

const QUAD: [CardColor, number, number][] = [["R", -1, -1], ["Y", 1, -1], ["G", -1, 1], ["B", 1, 1]];
const four = (x: number, y: number, gap: number, scale: number): CardMark[] =>
  QUAD.map(([color, dx, dy]) => ({ d: COLOR_SHAPES[color], x: x + dx * gap, y: y + dy * gap, scale, fill: CARD_COLORS[color].shape }));

// A hop over a dot, and two arrows passing each other.
const SKIP = "M-20 12C-20-16 20-16 20 10M10 2 20 12 28 1M-3 14H3";
const REVERSE = "M-20-8H16M6-18 17-8 6 2M20 12H-16M-6 2-17 12-6 22";

export function cardArt(card: Card): CardArt {
  const color = colorOf(card);
  if (!color)
    return {
      fill: CARD_DARK,
      ink: CARD_EDGE,
      marks: [...four(50, card === "W4" ? 92 : 78, 17, 14)],
      labels: card === "W4" ? [{ text: "+4", x: 50, y: 50, size: 40 }] : [],
    };
  const { fill, shape, ink } = CARD_COLORS[color];
  const kind = kindOf(card);
  const text = kind === "D" ? "+2" : /\d/.test(kind) ? kind : "";
  const marks: CardMark[] = [
    { d: COLOR_SHAPES[color], x: 50, y: 78, scale: 38, fill: shape },
    { d: COLOR_SHAPES[color], x: 82, y: 21, scale: 7.5, fill: ink },
    { d: COLOR_SHAPES[color], x: 18, y: 131, scale: 7.5, fill: ink },
  ];
  if (kind === "S" || kind === "R") {
    const d = kind === "S" ? SKIP : REVERSE;
    marks.push({ d, x: 50, y: 78, scale: 1, stroke: ink, width: 6 }, { d, x: 21, y: 21, scale: 0.42, stroke: ink, width: 7 });
  }
  // A line under 6 and 9 tells them apart upside down.
  if (kind === "6" || kind === "9") marks.push({ d: "M-14 0H14", x: 50, y: 106, scale: 1, stroke: ink, width: 4 });
  return {
    fill,
    ink,
    marks,
    labels: text
      ? [
          { text, x: 50, y: 97, size: 54 },
          { text, x: text === "+2" ? 24 : 20, y: 29, size: text === "+2" ? 20 : 23 },
        ]
      : [],
  };
}

export function cardBack(): CardArt {
  return { fill: CARD_DARK, ink: CARD_EDGE, marks: four(50, 75, 14, 11), labels: [] };
}

