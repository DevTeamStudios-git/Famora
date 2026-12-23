// Chess pieces drawn for Famora, on a 64 x 64 canvas. `body` is filled and
// outlined; `detail` is only drawn as lines in the outline colour.
import type { PieceKind } from "./board";
import type { Side } from "./options";

const BASE = "M16 50h32a3 3 0 0 1 3 3v3a2 2 0 0 1-2 2H15a2 2 0 0 1-2-2v-3a3 3 0 0 1 3-3z";

export const PIECE_PATHS: Record<PieceKind, { body: string[]; detail: string[] }> = {
  p: {
    body: ["M27 30h10c0 9 3 14 8 20H19c5-6 8-11 8-20z", "M32 12a9.5 9.5 0 0 1 6 17H26a9.5 9.5 0 0 1 6-17z", BASE],
    detail: [],
  },
  r: {
    body: ["M23 27h18l3 23H20z", "M17 10h8v5h4v-5h6v5h4v-5h8v13l-5 5H22l-5-5z", BASE],
    detail: ["M22 23h20"],
  },
  n: {
    body: [
      "M20 50c0-9 9-13 10-20-4 1-6 4-9 7-3 2-8 0-8-4 0-3 5-8 7-13 1-3 3-5 6-6l1-7 6 5c11 1 17 11 17 22 0 7-2 11-2 16z",
      BASE,
    ],
    detail: ["M26 21h.01", "M36 17c6 4 8 12 7 21"],
  },
  b: {
    body: ["M26 38h12l5 12H21z", "M32 12c8 6 12 12 12 18 0 5-4 9-12 9s-12-4-12-9c0-6 4-12 12-18z", "M32 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8z", BASE],
    detail: ["M32 20v12", "M26.5 26h11"],
  },
  q: {
    body: [
      "M12 18l9 11 3-17 8 15 8-15 3 17 9-11-6 25H18z",
      "M18 43h28l1 7H17z",
      "M12 13a3 3 0 1 1 0 6 3 3 0 0 1 0-6z",
      "M24 7a3 3 0 1 1 0 6 3 3 0 0 1 0-6z",
      "M40 7a3 3 0 1 1 0 6 3 3 0 0 1 0-6z",
      "M52 13a3 3 0 1 1 0 6 3 3 0 0 1 0-6z",
      BASE,
    ],
    detail: [],
  },
  k: {
    body: [
      "M29.5 4h5v4h4v5h-4v6h-5v-6h-4V8h4z",
      "M32 20c13-7 21 2 18 11-1 5-4 8-5 13H19c-1-5-4-8-5-13-3-9 5-18 18-11z",
      "M19 44h26l2 6H17z",
      BASE,
    ],
    detail: ["M32 21v17"],
  },
};

/** The outline differs from the fill, so sides differ by more than a tint. */
export const PIECE_COLORS: Record<Side, { fill: string; line: string }> = {
  w: { fill: "#fffaf0", line: "#1f2b3d" },
  b: { fill: "#1f2b3d", line: "#f4e9d8" },
};
export const BOARD_COLORS = { light: "#e9e2d2", dark: "#7fa8a1", lightText: "#3d6660", darkText: "#17312e" } as const;
