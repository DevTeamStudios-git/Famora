// Chess pieces drawn for Famora, on a 64 x 64 canvas: rounded, flat shapes with
// a darker and a lighter tone. `body` shapes are outlined together, then filled;
// `details` are painted on top in order.
import type { PieceKind } from "./board";
import type { Side } from "./options";

export type PieceTone = "light" | "shade";
export const PIECE_PATHS: Record<PieceKind, { body: readonly string[]; details: readonly { tone: PieceTone; d: string }[] }> = {
  p: {
    body: ["M24 27h16c2 7 9 12 9 20 0 8-8 11-17 11s-17-3-17-11c0-8 7-13 9-20z", "M32 6a12.5 12.5 0 1 1 0 25 12.5 12.5 0 0 1 0-25z"],
    details: [
      { tone: "shade", d: "M23.6 29c4.6 4 12.2 4 16.8 0l1.6 3.4c-5.4 4.4-14.6 4.4-20 0z" },
      { tone: "light", d: "M27.5 11a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z" },
    ],
  },
  r: {
    body: ["M18 38h28v13c0 4-6 7-14 7s-14-3-14-7z", "M12 15c0-6 3-9 6-9s5 2 5 6h18c0-4 2-6 5-6s6 3 6 9v14c0 8-8 13-20 13S12 37 12 29z", "M25 4h14a2 2 0 0 1 2 2v9H23V6a2 2 0 0 1 2-2z"],
    details: [
      { tone: "shade", d: "M22 22c0-4 5-6.5 10-6.5S42 18 42 22v3H22z" },
      { tone: "shade", d: "M18 41.5c8 3.5 20 3.5 28 0v3c-8 3.5-20 3.5-28 0z" },
      { tone: "light", d: "M12 15c0-6 3-9 6-9s5 2 5 7c0 7-5 11-11 14z" },
      { tone: "light", d: "M52 15c0-6-3-9-6-9s-5 2-5 7c0 7 5 11 11 14z" },
      { tone: "light", d: "M25 4h14a2 2 0 0 1 2 2v7H23V6a2 2 0 0 1 2-2z" },
      { tone: "light", d: "M22.5 24h19v5c0 2-4 3-9.5 3s-9.5-1-9.5-3z" },
    ],
  },
  n: {
    body: ["M18 44h29v8c0 4-6 6-14.5 6S18 56 18 52z", "M19 50c-2-9 7-13 8-20-4 1-6 5-11 6-4 1-8-2-7.5-6.5C9 24 15 20 18 14c2-4 5-6 9-7l3-5 5 6c12 2 18 12 18 24 0 8-3 13-5 18-2 3-8 4-14 4s-13-1-15-4z"],
    details: [
      { tone: "shade", d: "M18 47c1 5 7 7 15 7s14-2 15.5-6L47 53c-1 3-6 5-14.5 5S18 56 18 53z" },
      { tone: "shade", d: "M25 17a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2z" },
      { tone: "shade", d: "M13.5 28a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" },
      { tone: "light", d: "M35 8c12 2 18 12 18 24 0 6-2 11-3.5 15-3 .5-5-1-4.5-4 2-13-1-24-11-31z" },
    ],
  },
  b: {
    body: ["M20 42h24v10c0 4-5 6-12 6s-12-2-12-6z", "M32 11c9 5 17 14 17 25 0 10-7 17-17 17s-17-7-17-17c0-11 8-20 17-25z", "M32 3a5.2 5.2 0 1 1 0 10.4A5.2 5.2 0 0 1 32 3z"],
    details: [
      { tone: "shade", d: "M20 49c7 5.5 17 5.5 24 0v3c0 4-5 6-12 6s-12-2-12-6z" },
      { tone: "shade", d: "M45.5 22.5l2.6 6L39 38a2.2 2.2 0 0 1-3.3-3z" },
      { tone: "shade", d: "M27.8 12c2.7 1.9 5.7 1.9 8.4 0l1.6 2.8c-3.6 2.3-8 2.3-11.6 0z" },
      { tone: "light", d: "M27 18.5c2-1.3 4 .8 2.6 2.7-3 3.8-5 7.6-5.6 11.8-.5 2.8-4.5 2.8-4.5-.3 0-5.7 3.3-10.7 7.5-14.2z" },
    ],
  },
  q: {
    body: ["M5 19l12-1-1-11 9 5 7-9 7 9 9-5-1 11 12 1c-8 8-14 15-14 27 0 8-5 12-13 12s-13-4-13-12C19 34 13 27 5 19z"],
    details: [
      { tone: "shade", d: "M18.5 27c2-6 7-8.5 13.5-8.5S43.5 21 45.5 27L39 34l-7-7-7 7z" },
      { tone: "shade", d: "M19 46c3 8 23 8 26 0v2c0 7-5 10-13 10s-13-3-13-10z" },
      { tone: "light", d: "M5 19l12-1-1-11 9 5 7-9 7 9 9-5-1 11 12 1-13.5 8c-2-6-7-8.5-13.5-8.5S20.5 21 18.5 27z" },
      { tone: "light", d: "M32 41a4.3 4.3 0 1 1 0 8.6 4.3 4.3 0 0 1 0-8.6z" },
    ],
  },
  k: {
    body: ["M20 42h24v10c0 4-5 6-12 6s-12-2-12-6z", "M32 14c5-3 10-3 15-3 8 0 12 6 12 12 0 10-9 16-16 23-4 5-7 7-11 7s-7-2-11-7C14 39 5 33 5 23c0-6 4-12 12-12 5 0 10 0 15 3z", "M28.5 2h7v5H41v7h-5.5v6h-7v-6H23V7h5.5z"],
    details: [
      { tone: "shade", d: "M20 45.5c4 5 8 7.5 12 7.5s8-2.5 12-7.5V52c0 4-5 6-12 6s-12-2-12-6z" },
      { tone: "light", d: "M21 12.5c4 0 7.5.2 11 1.5 3.5-1.3 7-1.5 11-1.5V19c0 3-2.5 5-5.5 5h-11c-3 0-5.5-2-5.5-5z" },
      { tone: "light", d: "M16.5 41.5c1.5-4 5-4.5 7.5-3 3 2 5 2.5 8 2.5s5-.5 8-2.5c2.5-1.5 6-1 7.5 3L43 46c-4 5-7 7-11 7s-7-2-11-7z" },
      { tone: "shade", d: "M28.5 2h7v5H41v7h-5.5v6h-7v-6H23V7h5.5z" },
    ],
  },
};
/** The soft shadow under every piece. */
export const PIECE_SHADOW = { cx: 32, cy: 56, rx: 17, ry: 6, fill: "#17312e", opacity: 0.28 } as const;

/** Each side has its own outline, so they differ by more than a tint. */
export const PIECE_COLORS: Record<Side, { base: string; line: string } & Record<PieceTone, string>> = {
  w: { base: "#d3dee8", light: "#ffffff", shade: "#7f98ae", line: "#5f7589" },
  b: { base: "#4b5663", light: "#7d8b99", shade: "#262d37", line: "#262d37" },
};
export const BOARD_COLORS = { light: "#e9e2d2", dark: "#7fa8a1", lightText: "#3d6660", darkText: "#17312e" } as const;

/** One rock of the rubble a checkmated king leaves on its square. */
export type KingRock = {
  /** Where its middle comes to rest, from the middle of the square, as shares of the square. */
  x: number;
  y: number;
  /** How far it spins on the way there, in degrees. */
  turn: number;
  /** When it starts, as a share of the whole effect. */
  delay: number;
  /** Outlines around the rock's own middle, on the pieces' 64-unit scale. */
  rock: string;
  dark: readonly string[];
};
/** Each rock is drawn in a box this many units wide: half a square. */
export const KING_ROCK_BOX = 32;

/** Stone for each side; both shades stand out on light and dark squares. */
export const RUBBLE_COLORS: Record<Side, { rock: string; dark: string }> = {
  w: { rock: "#d3dee8", dark: "#6b8094" },
  b: { rock: "#5d6a78", dark: "#262d37" },
};

/** One pitted lump, two loose pieces, seven rocks and two crumbs. */
export const KING_RUBBLE: readonly KingRock[] = [
  { x: -0.003, y: 0.126, turn: 0, delay: 0.00, rock: "-12.6,-2.8 -10.4,-7.8 -5.3,-9.7 -2.8,-9.2 0.6,-12.8 6.6,-8.7 9.5,-9.2 11.9,-6.7 12.6,0.6 11.9,6.7 8.6,10.6 -0.3,12.8 -8.1,10.8 -12,5", dark: ["-9.2,-3.3 -3.9,-6.1 -6.5,-0.6", "-2.3,-8.3 -0.3,-9.5 0.8,-8.1 -1.2,-7.2", "5.2,0 6.3,-3.7 8.6,-3.9 8,-0.8"] },
  { x: 0.264, y: 0.234, turn: 140, delay: 0.03, rock: "-6.8,-1.9 -4.1,-3.6 2.6,-7 6.8,-3.6 6.8,1.4 -0.7,7 -6.5,3.1", dark: [] },
  { x: 0.464, y: 0.145, turn: 220, delay: 0.06, rock: "-6.3,-0.7 -4.6,-4.6 2.6,-6 6.3,-0.1 3.7,6 0.9,5.1 -4.6,4.3", dark: [] },
  { x: -0.319, y: -0.205, turn: -160, delay: 0.09, rock: "-7.3,-3.9 -3.5,-7 6.6,-3.9 7.3,1.7 4.3,7 -5.9,7 -7.3,2.8", dark: ["-7.3,-3.9 -3.5,-7 6.6,-3.9 7.1,0.6 1.6,3.6 -6.8,2.2"] },
  { x: -0.289, y: -0.039, turn: 120, delay: 0.00, rock: "-4.1,-2.8 -0.9,-4.2 4.1,-2.8 4.3,0.5 2.4,4.2 -2.6,4.2 -4.3,1.1", dark: ["-4.1,-2.8 -0.9,-4.2 4.1,-2.8 4.1,-0.3 0.7,1.3 -4.1,0.2"] },
  { x: 0.282, y: -0.194, turn: 170, delay: 0.03, rock: "-8,-1.4 -0.7,-6.6 8,-2.1 8,2.1 5.4,4.3 -3.5,6.6 -7.2,2.7", dark: ["-8,-1.4 -0.7,-6.6 8,-2.1 7.1,1 -3.5,3.5 -7.2,0.8"] },
  { x: 0.323, y: -0.013, turn: -130, delay: 0.06, rock: "-5.2,-3.3 -1.1,-5.6 5.3,0.6 5,5.2 2.8,5.6 -5.3,1.4", dark: ["-5,-3.7 -1.1,-5.6 5.3,0.6 5.1,3 -4.5,-0.8"] },
  { x: -0.299, y: 0.367, turn: -200, delay: 0.09, rock: "-5.3,-0.4 -1.4,-5.7 5.1,-4.9 5.3,-1 0.3,5.7 -3.1,4.6 -5.2,1.8", dark: ["-5.3,-0.4 -1.4,-5.7 5.1,-4.9 5.1,-2.1 -0.8,1.8 -4.7,0.1"] },
  { x: -0.144, y: 0.308, turn: 150, delay: 0.00, rock: "-3.2,-1.1 -0.7,-3.6 2.9,-2.2 3.2,1.1 1.5,3.6 -2.2,3.3 -3.2,1.1", dark: ["-3.2,-1.1 -0.7,-3.6 2.9,-2.2 2.9,-0.2 0.4,1.3 -2.9,0"] },
  { x: 0.382, y: 0.356, turn: 190, delay: 0.03, rock: "-6,-0.8 -2.1,-5.8 3.5,-3.6 6,1.4 5.1,5.8 -4.3,5.8 -5.8,2.5", dark: ["-6,-0.8 -2.1,-5.8 3.5,-3.6 6,0.8 -0.4,2.7 -5.7,0.8"] },
  { x: -0.345, y: 0.143, turn: 90, delay: 0.06, rock: "-2.3,-0.3 -0.1,-1.4 2.3,0 0.4,1.4 -1.6,1.2", dark: [] },
  { x: 0.253, y: 0.376, turn: -90, delay: 0.09, rock: "-2.2,-0.4 0,-1.2 2.2,-0.3 0,1.2 -2,1", dark: [] },
];

/** Chips knocked off a captured piece: where each flies, as shares of a square, and its size. */
export const CAPTURE_CHIPS: readonly { x: number; y: number; turn: number; size: number; light: boolean }[] = [
  { x: 0.02, y: -0.62, turn: 90, size: 0.15, light: true },
  { x: 0.46, y: -0.44, turn: -140, size: 0.2, light: false },
  { x: 0.64, y: 0.02, turn: 120, size: 0.13, light: true },
  { x: 0.44, y: 0.42, turn: -80, size: 0.17, light: false },
  { x: -0.04, y: 0.6, turn: 150, size: 0.13, light: true },
  { x: -0.48, y: 0.4, turn: -110, size: 0.19, light: false },
  { x: -0.63, y: -0.06, turn: 100, size: 0.14, light: true },
  { x: -0.42, y: -0.48, turn: -150, size: 0.17, light: false },
];

/**
 * The lightning for a captured queen, in two pieces that meet on her square:
 * one from the top of the screen, one on to the bottom. Both on 100 x 100.
 */
export const BOLT = {
  color: "#ffd84a",
  edge: "#f0a920",
  above: "38,0 60,0 80,36 47,70 58,100 42,100 28,72 61,37",
  below: "42,0 58,0 84,30 52,54 74,100 54,100 31,56 63,32",
  spark: "55,0 15,55 45,55 30,100 85,38 55,38 75,0",
} as const;
/** Small sparks around the strike, as shares of a square. */
export const BOLT_SPARKS: readonly { x: number; y: number; turn: number; size: number }[] = [
  { x: -1.15, y: -0.55, turn: -35, size: 0.42 },
  { x: 1.1, y: -0.7, turn: 30, size: 0.5 },
  { x: -0.95, y: 0.75, turn: -120, size: 0.36 },
  { x: 1.2, y: 0.6, turn: 115, size: 0.42 },
  { x: 0.35, y: -1.3, turn: 10, size: 0.32 },
  { x: -0.3, y: 1.25, turn: 185, size: 0.34 },
];
