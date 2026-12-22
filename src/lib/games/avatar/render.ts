// Draws an avatar as an ordered list of plain SVG shapes. The web renders
// them as <svg> children and Android as react-native-svg elements, so both
// show exactly the same character.
//
// Canvas: 200 x 240. The head is centred at (100, 80); the feet stand on
// y ≈ 230. Layers go back to front: shadow, back hair, legs, arms, torso,
// head, face, front hair, headwear, accessories.

import {
  FANTASY_SKINS,
  HAIR_COLORS,
  OUTFIT_COLORS,
  SKINS,
  type AvatarConfig,
} from "./catalog";

export type AvatarShape =
  | { kind: "path"; d: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { kind: "circle"; cx: number; cy: number; r: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { kind: "rect"; x: number; y: number; width: number; height: number; rx?: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number };

export type AvatarVariant = "full" | "bust";
/** Seen from the front, or turned a little to the side (three-quarter). */
export type AvatarView = "front" | "turned";

/** viewBox for each variant: the whole character, or head and shoulders. */
export const AVATAR_VIEWBOX: Record<AvatarVariant, string> = {
  full: "0 0 200 240",
  bust: "34 10 132 132",
};

const INK = "#2b2523";
const MOUTH = "#7a2e2e";
const TONGUE = "#ef8a8a";
const DENIM = "#33466e";
const SHOE = "#2f3542";

/** Lightens (positive) or darkens (negative) a #rrggbb color. */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channel = (value: number) => {
    const target = amount < 0 ? 0 : 255;
    return Math.round(value + (target - value) * Math.abs(amount));
  };
  const r = channel((n >> 16) & 255);
  const g = channel((n >> 8) & 255);
  const b = channel(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

// --- The turned view -------------------------------------------------------
// The character turns towards the viewer's left. Rather than drawing every
// part twice, the front shapes slide around the head (or body) as if they
// were painted on a ball: most in the middle, not at all at the outline.

type Ball = { cx: number; rx: number; cy?: number; ry?: number; turn: number };
const HEAD: Ball = { cx: 100, rx: 46, cy: 80, ry: 56, turn: 12 };
const PATH_POINT = /(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g;
const round = (n: number) => Math.round(n * 10) / 10;

function slide(x: number, y: number, ball: Ball): number {
  const u = (x - ball.cx) / ball.rx;
  if (Math.abs(u) >= 1) return x;
  const v = ball.cy === undefined || !ball.ry ? 0 : (y - ball.cy) / ball.ry;
  return round(x - ball.turn * (1 - u * u) * Math.sqrt(Math.max(0, 1 - v * v)));
}

function turnShape(shape: AvatarShape, ball: Ball): AvatarShape {
  switch (shape.kind) {
    case "path":
      return { ...shape, d: shape.d.replace(PATH_POINT, (_, x: string, y: string) => `${slide(Number(x), Number(y), ball)},${y}`) };
    case "rect": {
      const middle = shape.y + shape.height / 2;
      const x = slide(shape.x, middle, ball);
      return { ...shape, x, width: round(slide(shape.x + shape.width, middle, ball) - x) };
    }
    case "circle":
    case "ellipse": {
      const rx = shape.kind === "circle" ? shape.r : shape.rx;
      const ry = shape.kind === "circle" ? shape.r : shape.ry;
      // The far side gets narrower and the near side wider.
      const u = Math.max(-1, Math.min(1, (shape.cx - ball.cx) / ball.rx));
      const { fill, stroke, strokeWidth, opacity } = shape;
      return {
        kind: "ellipse",
        cx: slide(shape.cx, shape.cy, ball),
        cy: shape.cy,
        rx: round(rx * (1 + ((2 * u * ball.turn) / ball.rx) * (1 - u * u))),
        ry,
        ...(fill ? { fill } : {}),
        ...(stroke ? { stroke, strokeWidth } : {}),
        ...(opacity === undefined ? {} : { opacity }),
      };
    }
  }
}
const turnAll = (shapes: AvatarShape[], ball: Ball) => shapes.map((shape) => turnShape(shape, ball));
const moveX = (shapes: AvatarShape[], dx: number): AvatarShape[] =>
  shapes.map((shape) =>
    shape.kind === "path"
      ? { ...shape, d: shape.d.replace(PATH_POINT, (_, x: string, y: string) => `${round(Number(x) + dx)},${y}`) }
      : shape.kind === "rect"
        ? { ...shape, x: round(shape.x + dx) }
        : { ...shape, cx: round(shape.cx + dx) },
  );

const hexOf = (list: readonly { id: string; hex: string }[], id: string, fallback: string) =>
  list.find((item) => item.id === id)?.hex ?? fallback;

type Frame = {
  /** Half-width at the shoulders and at the hips. */
  shoulder: number;
  hip: number;
  arm: number;
  leg: number;
};
const FRAMES: Record<AvatarConfig["body"], Frame> = {
  classic: { shoulder: 33, hip: 29, arm: 12, leg: 12 },
  slim: { shoulder: 27, hip: 23, arm: 10, leg: 10 },
  sturdy: { shoulder: 40, hip: 38, arm: 14, leg: 14 },
  buddy: { shoulder: 34, hip: 36, arm: 12, leg: 13 },
};

const TORSO_TOP = 124;
const TORSO_BOTTOM = 192;

function torsoPath(f: Frame): string {
  const l = 100 - f.shoulder;
  const r = 100 + f.shoulder;
  return [
    `M${l},${TORSO_TOP + 14}`,
    `Q${l},${TORSO_TOP} ${l + 14},${TORSO_TOP}`,
    `L${r - 14},${TORSO_TOP}`,
    `Q${r},${TORSO_TOP} ${r},${TORSO_TOP + 14}`,
    `L${100 + f.hip},${TORSO_BOTTOM}`,
    `L${100 - f.hip},${TORSO_BOTTOM}`,
    "Z",
  ].join(" ");
}

function legs(f: Frame, buddy: boolean, skin: string): AvatarShape[] {
  const gap = 3;
  const height = buddy ? 24 : 34;
  const color = buddy ? shade(skin, -0.12) : DENIM;
  const y = TORSO_BOTTOM - 4;
  const shapes: AvatarShape[] = [];
  for (const side of [-1, 1]) {
    const x = side < 0 ? 100 - gap - f.leg : 100 + gap;
    shapes.push({ kind: "rect", x, y, width: f.leg, height, rx: 4, fill: color });
    shapes.push({
      kind: "ellipse",
      cx: x + f.leg / 2 + side * 2,
      cy: y + height + 2,
      rx: f.leg / 2 + 5,
      ry: 6,
      fill: buddy ? shade(skin, -0.25) : SHOE,
    });
  }
  return shapes;
}

/** Arms hang beside the torso; sleeves cover them when the top has them. */
function arms(f: Frame, skin: string, sleeve: string | null, sleeveLength: number): AvatarShape[] {
  const shapes: AvatarShape[] = [];
  for (const side of [-1, 1]) {
    const x = side < 0 ? 100 - f.shoulder - f.arm + 5 : 100 + f.shoulder - 5;
    shapes.push({ kind: "rect", x, y: TORSO_TOP + 4, width: f.arm, height: 54, rx: f.arm / 2, fill: skin });
    shapes.push({ kind: "circle", cx: x + f.arm / 2, cy: TORSO_TOP + 58, r: f.arm / 2 + 2, fill: skin });
    if (sleeve)
      shapes.push({ kind: "rect", x: x - 1, y: TORSO_TOP + 2, width: f.arm + 2, height: sleeveLength, rx: (f.arm + 2) / 2, fill: sleeve });
  }
  return shapes;
}

/** The top: arms (left, then right, half the list each) and the torso. */
function top(c: AvatarConfig, f: Frame, skin: string): { arms: AvatarShape[]; torso: AvatarShape[] } {
  const color = hexOf(OUTFIT_COLORS, c.topColor, "#3f74d6");
  const dark = shade(color, -0.22);
  const torso = torsoPath(f);
  const neckline: AvatarShape = {
    kind: "path",
    d: `M90,${TORSO_TOP} Q100,${TORSO_TOP + 12} 110,${TORSO_TOP} Z`,
    fill: skin,
  };
  switch (c.top) {
    case "tshirt":
      return { arms: arms(f, skin, color, 20), torso: [
        { kind: "path", d: torso, fill: color },
        neckline,
        { kind: "path", d: `M90,${TORSO_TOP} Q100,${TORSO_TOP + 12} 110,${TORSO_TOP}`, stroke: dark, strokeWidth: 3 },
      ] };
    case "hoodie":
      return { arms: arms(f, skin, color, 54), torso: [
        // Hood resting behind the neck.
        { kind: "path", d: `M80,${TORSO_TOP + 2} Q100,${TORSO_TOP - 12} 120,${TORSO_TOP + 2} Q100,${TORSO_TOP + 18} 80,${TORSO_TOP + 2} Z`, fill: dark },
        { kind: "path", d: torso, fill: color },
        neckline,
        // Strings and the front pocket.
        { kind: "path", d: `M95,${TORSO_TOP + 9} L94,${TORSO_TOP + 28} M105,${TORSO_TOP + 9} L106,${TORSO_TOP + 28}`, stroke: shade(color, 0.6), strokeWidth: 2.5 },
        { kind: "path", d: `M80,${TORSO_BOTTOM - 26} L120,${TORSO_BOTTOM - 26} L126,${TORSO_BOTTOM - 8} L74,${TORSO_BOTTOM - 8} Z`, fill: dark, opacity: 0.55 },
      ] };
    case "jacket":
      return { arms: arms(f, skin, color, 54), torso: [
        { kind: "path", d: torso, fill: color },
        // Light shirt showing down the middle, with lapels.
        { kind: "path", d: `M90,${TORSO_TOP} L110,${TORSO_TOP} L106,${TORSO_BOTTOM} L94,${TORSO_BOTTOM} Z`, fill: "#f3efe8" },
        neckline,
        { kind: "path", d: `M90,${TORSO_TOP} L99,${TORSO_TOP + 30} L94,${TORSO_BOTTOM} M110,${TORSO_TOP} L101,${TORSO_TOP + 30} L106,${TORSO_BOTTOM}`, stroke: dark, strokeWidth: 3 },
        { kind: "circle", cx: 100 + f.shoulder - 14, cy: TORSO_TOP + 26, r: 2.5, fill: dark },
      ] };
    case "sweater":
    default:
      return { arms: arms(f, skin, color, 54), torso: [
        { kind: "path", d: torso, fill: color },
        // Ribbed hem and a rolled collar.
        { kind: "rect", x: 100 - f.hip, y: TORSO_BOTTOM - 10, width: f.hip * 2, height: 10, fill: dark },
        { kind: "path", d: `M86,${TORSO_TOP - 1} Q100,${TORSO_TOP + 16} 114,${TORSO_TOP - 1}`, stroke: dark, strokeWidth: 7 },
        { kind: "path", d: `M76,${TORSO_TOP + 34} L124,${TORSO_TOP + 34}`, stroke: shade(color, 0.35), strokeWidth: 4, opacity: 0.8 },
      ] };
  }
}

function head(c: AvatarConfig, skin: string, view: AvatarView): AvatarShape[] {
  const shapes: AvatarShape[] = [
    { kind: "rect", x: 91, y: 108, width: 18, height: 20, rx: 6, fill: shade(skin, -0.12) },
  ];
  if (c.body === "buddy")
    // Round creature ears on top of the head.
    for (const cx of [62, 138])
      shapes.push(
        { kind: "circle", cx, cy: 44, r: 15, fill: skin },
        { kind: "circle", cx, cy: 44, r: 8, fill: shade(skin, -0.18) },
      );
  else if (view === "front")
    for (const cx of [57, 143])
      shapes.push(
        { kind: "ellipse", cx, cy: 86, rx: 8, ry: 10, fill: skin },
        { kind: "ellipse", cx, cy: 86, rx: 4, ry: 5, fill: shade(skin, -0.15) },
      );
  shapes.push({ kind: "ellipse", cx: 100, cy: 80, rx: 44, ry: 46, fill: skin });
  // Turned, only the near ear shows, in front of the head.
  if (view === "turned" && c.body !== "buddy")
    shapes.push(
      { kind: "ellipse", cx: 136, cy: 86, rx: 8, ry: 10, fill: shade(skin, -0.07) },
      { kind: "ellipse", cx: 136, cy: 86, rx: 4, ry: 5, fill: shade(skin, -0.2) },
    );
  return shapes;
}

function eyes(c: AvatarConfig): AvatarShape[] {
  const shapes: AvatarShape[] = [];
  const glint = (cx: number, cy: number, r = 2): AvatarShape => ({ kind: "circle", cx, cy, r, fill: "#ffffff" });
  for (const cx of [84, 116]) {
    const wink = c.eyes === "wink" && cx === 116;
    switch (wink ? "happy" : c.eyes) {
      case "sparkle":
        shapes.push({ kind: "ellipse", cx, cy: 86, rx: 7, ry: 8.5, fill: INK }, glint(cx - 2.5, 82.5, 2.6), glint(cx + 2.5, 89, 1.3));
        break;
      case "happy":
        shapes.push({ kind: "path", d: `M${cx - 7},89 Q${cx},79 ${cx + 7},89`, stroke: INK, strokeWidth: 3.5 });
        break;
      case "sleepy":
        shapes.push(
          { kind: "path", d: `M${cx - 7},86 Q${cx},93 ${cx + 7},86 Z`, fill: INK },
          { kind: "path", d: `M${cx - 8},85.5 L${cx + 8},85.5`, stroke: INK, strokeWidth: 2.5 },
        );
        break;
      case "dots":
        shapes.push({ kind: "circle", cx, cy: 86, r: 3.8, fill: INK });
        break;
      case "round":
      default:
        shapes.push({ kind: "circle", cx, cy: 86, r: 6.2, fill: INK }, glint(cx - 2, 84));
    }
  }
  return shapes;
}

function brows(c: AvatarConfig): AvatarShape[] {
  const color = c.hair === "none" ? shade(hexOf(SKINS, c.skin, "#efc6a0"), -0.45) : shade(hexOf(HAIR_COLORS, c.hairColor, INK), -0.2);
  const lift = c.mouth === "open" ? -3 : 0;
  return [
    { kind: "path", d: `M76,${73 + lift} Q84,${69 + lift} 91,${72 + lift}`, stroke: color, strokeWidth: 3.2 },
    { kind: "path", d: `M109,${72 + lift} Q116,${69 + lift} 124,${73 + lift}`, stroke: color, strokeWidth: 3.2 },
  ];
}

function mouth(c: AvatarConfig): AvatarShape[] {
  switch (c.mouth) {
    case "grin":
      return [
        { kind: "path", d: "M87,101 Q100,118 113,101 Z", fill: MOUTH },
        { kind: "path", d: "M89,102 L111,102 L109,106 L91,106 Z", fill: "#ffffff" },
      ];
    case "laugh":
      return [
        { kind: "path", d: "M85,99 Q100,124 115,99 Z", fill: MOUTH },
        { kind: "path", d: "M92,111 Q100,105 108,111 Q100,118 92,111 Z", fill: TONGUE },
      ];
    case "open":
      return [{ kind: "ellipse", cx: 100, cy: 107, rx: 5.5, ry: 7, fill: MOUTH }];
    case "tongue":
      return [
        { kind: "path", d: "M90,102 Q100,111 110,102", stroke: INK, strokeWidth: 3 },
        { kind: "path", d: "M99,106 Q100,116 107,113 Q109,107 106,105 Z", fill: TONGUE },
      ];
    case "calm":
      return [{ kind: "path", d: "M93,105 Q100,107 107,105", stroke: INK, strokeWidth: 3 }];
    case "smile":
    default:
      return [{ kind: "path", d: "M89,101 Q100,112 111,101", stroke: INK, strokeWidth: 3.2 }];
  }
}

/** Hair drawn behind the head (long styles, the afro, the ponytail). */
function backHair(c: AvatarConfig, color: string): AvatarShape[] {
  switch (c.hair) {
    case "afro":
      return [{ kind: "circle", cx: 100, cy: 70, r: 58, fill: color }];
    case "bob":
      return [{ kind: "path", d: "M50,82 C47,42 76,30 100,30 C124,30 153,42 150,82 L152,116 Q140,126 130,118 L130,92 L70,92 L70,118 Q60,126 48,116 Z", fill: color }];
    case "long":
      return [{ kind: "path", d: "M49,82 C46,40 76,29 100,29 C124,29 154,40 151,82 L158,158 Q138,170 126,160 L126,100 L74,100 L74,160 Q62,170 42,158 Z", fill: color }];
    case "ponytail":
      return [{ kind: "path", d: "M132,52 C170,52 176,104 160,138 C156,116 148,94 132,78 Z", fill: color }];
    case "buns":
      return [
        { kind: "circle", cx: 64, cy: 38, r: 17, fill: color },
        { kind: "circle", cx: 136, cy: 38, r: 17, fill: color },
      ];
    default:
      return [];
  }
}

/** Hair drawn over the forehead. */
function frontHair(c: AvatarConfig, color: string): AvatarShape[] {
  const fringe = "M56,80 C54,44 76,30 100,30 C124,30 146,44 144,80 C140,64 130,56 116,53 C104,59 90,59 80,55 C68,59 60,66 56,80 Z";
  switch (c.hair) {
    case "none":
      return [];
    case "buzz":
      return [{ kind: "path", d: "M58,72 C58,44 78,34 100,34 C122,34 142,44 142,72 C128,58 72,58 58,72 Z", fill: color, opacity: 0.85 }];
    case "sidepart":
      return [{ kind: "path", d: "M56,84 C50,44 76,28 104,30 C130,32 150,48 144,84 C142,68 134,58 122,54 L82,62 C70,64 60,72 56,84 Z", fill: color }];
    case "spiky":
      return [{ kind: "path", d: "M56,80 C54,60 58,48 66,42 L60,24 L80,34 L84,16 L98,31 L108,13 L116,31 L132,20 L131,41 C140,48 146,60 144,80 C136,64 124,56 100,56 C78,56 64,64 56,80 Z", fill: color }];
    case "curly":
      return [
        { kind: "path", d: "M56,80 C54,48 76,34 100,34 C124,34 146,48 144,80 C132,62 68,62 56,80 Z", fill: color },
        ...[
          [58, 70, 11],
          [64, 52, 12],
          [78, 40, 13],
          [97, 34, 14],
          [117, 38, 13],
          [133, 50, 12],
          [141, 68, 11],
        ].map(([cx, cy, r]): AvatarShape => ({ kind: "circle", cx, cy, r, fill: color })),
      ];
    case "afro":
      return [{ kind: "path", d: "M56,78 C58,54 76,44 100,44 C124,44 142,54 144,78 C132,64 68,64 56,78 Z", fill: shade(color, 0.08) }];
    case "bob":
    case "long":
      return [{ kind: "path", d: "M55,82 C55,46 78,30 100,30 C122,30 145,46 145,82 C132,64 116,58 104,62 C92,57 72,62 55,82 Z", fill: color }];
    case "ponytail":
    case "buns":
    case "short":
    default:
      return [{ kind: "path", d: fringe, fill: color }];
  }
}

function headwear(c: AvatarConfig): AvatarShape[] {
  const color = hexOf(OUTFIT_COLORS, c.topColor, "#3f74d6");
  switch (c.headwear) {
    case "cap":
      return [
        { kind: "path", d: "M54,70 C54,38 76,26 100,26 C124,26 146,38 146,70 Z", fill: color },
        { kind: "path", d: "M100,26 L100,70", stroke: shade(color, -0.2), strokeWidth: 2 },
        { kind: "ellipse", cx: 100, cy: 70, rx: 54, ry: 8, fill: shade(color, -0.25) },
        { kind: "circle", cx: 100, cy: 27, r: 4, fill: shade(color, -0.25) },
      ];
    case "beanie":
      return [
        { kind: "path", d: "M55,66 C55,36 76,24 100,24 C124,24 145,36 145,66 Z", fill: color },
        { kind: "rect", x: 52, y: 58, width: 96, height: 14, rx: 7, fill: shade(color, -0.2) },
        { kind: "circle", cx: 100, cy: 21, r: 9, fill: shade(color, 0.45) },
      ];
    case "headband":
      return [{ kind: "path", d: "M58,66 Q100,30 142,66", stroke: color, strokeWidth: 7 }];
    case "crown":
      return [
        { kind: "path", d: "M70,46 L74,20 L88,34 L100,14 L112,34 L126,20 L130,46 Z", fill: "#f2c230", stroke: "#c48f16", strokeWidth: 2 },
        { kind: "circle", cx: 100, cy: 36, r: 3.5, fill: "#d8463c" },
        { kind: "circle", cx: 84, cy: 40, r: 2.5, fill: "#3f74d6" },
        { kind: "circle", cx: 116, cy: 40, r: 2.5, fill: "#2a9d92" },
      ];
    default:
      return [];
  }
}

function accessory(c: AvatarConfig, f: Frame): AvatarShape[] {
  switch (c.accessory) {
    case "glasses":
      return [
        { kind: "circle", cx: 84, cy: 86, r: 11, fill: "#ffffff", opacity: 0.18 },
        { kind: "circle", cx: 116, cy: 86, r: 11, fill: "#ffffff", opacity: 0.18 },
        { kind: "circle", cx: 84, cy: 86, r: 11, stroke: INK, strokeWidth: 3 },
        { kind: "circle", cx: 116, cy: 86, r: 11, stroke: INK, strokeWidth: 3 },
        { kind: "path", d: "M95,85 Q100,82 105,85", stroke: INK, strokeWidth: 3 },
      ];
    case "shades":
      return [
        { kind: "path", d: "M71,80 L97,80 Q97,96 84,96 Q71,96 71,80 Z", fill: INK },
        { kind: "path", d: "M103,80 L129,80 Q129,96 116,96 Q103,96 103,80 Z", fill: INK },
        { kind: "path", d: "M68,80 L132,80", stroke: INK, strokeWidth: 3 },
        { kind: "path", d: "M76,84 L82,84", stroke: "#ffffff", strokeWidth: 2, opacity: 0.5 },
      ];
    case "headphones":
      return [
        { kind: "path", d: "M51,88 C49,26 151,26 149,88", stroke: "#2f3542", strokeWidth: 7 },
        { kind: "rect", x: 44, y: 74, width: 15, height: 28, rx: 7, fill: "#2f3542" },
        { kind: "rect", x: 141, y: 74, width: 15, height: 28, rx: 7, fill: "#2f3542" },
        { kind: "rect", x: 47, y: 79, width: 8, height: 18, rx: 4, fill: "#d8463c" },
        { kind: "rect", x: 145, y: 79, width: 8, height: 18, rx: 4, fill: "#d8463c" },
      ];
    case "badge": {
      const cx = 100 + f.shoulder - 15;
      const cy = TORSO_TOP + 22;
      const star = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 ? 3.4 : 8;
        const angle = (Math.PI / 5) * i - Math.PI / 2;
        return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
      });
      return [{ kind: "path", d: `M${star.join(" L")} Z`, fill: "#f2c230", stroke: "#c48f16", strokeWidth: 1.5 }];
    }
    default:
      return [];
  }
}

/** What the turned view draws differently from the front one. */
function turnedAccessory(c: AvatarConfig, frame: Frame, body: Ball): AvatarShape[] {
  switch (c.accessory) {
    case "glasses":
    case "shades":
      return [
        // The arm reaching back to the ear.
        { kind: "path", d: "M119,84 L134,82", stroke: INK, strokeWidth: 3 },
        ...turnAll(accessory(c, frame), HEAD),
      ];
    case "headphones":
      return [
        { kind: "path", d: "M55,84 C50,26 146,26 138,84", stroke: "#2f3542", strokeWidth: 7 },
        { kind: "rect", x: 50, y: 76, width: 8, height: 24, rx: 4, fill: "#2f3542" },
        { kind: "rect", x: 127, y: 72, width: 20, height: 30, rx: 9, fill: "#2f3542" },
        { kind: "rect", x: 131, y: 77, width: 12, height: 20, rx: 6, fill: "#d8463c" },
      ];
    default:
      return turnAll(accessory(c, frame), body);
  }
}

/** The avatar's shapes, back to front. */
export function avatarLayers(
  c: AvatarConfig,
  variant: AvatarVariant = "full",
  view: AvatarView = "front",
): AvatarShape[] {
  const turned = view === "turned";
  const base = FRAMES[c.body] ?? FRAMES.classic;
  const frame = turned ? { ...base, shoulder: base.shoulder * 0.92, hip: base.hip * 0.94 } : base;
  const skin = hexOf(SKINS, c.skin, "#efc6a0");
  const hair = hexOf(HAIR_COLORS, c.hairColor, INK);
  const buddy = c.body === "buddy";
  const body: Ball = { cx: 100, rx: Math.max(frame.shoulder, frame.hip), turn: 6 };
  const onHead = (shapes: AvatarShape[]) => (turned ? turnAll(shapes, HEAD) : shapes);
  const onBody = (shapes: AvatarShape[]) => (turned ? turnAll(shapes, body) : shapes);

  const outfit = top(c, frame, skin);
  const half = outfit.arms.length / 2;
  const torso: AvatarShape[] = [
    ...outfit.torso,
    ...(buddy ? [{ kind: "ellipse", cx: 100, cy: TORSO_BOTTOM - 22, rx: frame.hip - 12, ry: 16, fill: shade(skin, 0.35), opacity: 0.9 } as AvatarShape] : []),
  ];
  return [
    ...(variant === "full" ? [{ kind: "ellipse", cx: 100, cy: 232, rx: 62, ry: 7, fill: "#1f2b3d", opacity: 0.1 } as AvatarShape] : []),
    ...backHair(c, hair),
    ...(buddy ? [{ kind: "path", d: "M126,182 C150,178 156,160 146,150 C150,166 140,174 124,172 Z", fill: shade(skin, -0.12) } as AvatarShape] : []),
    ...(turned ? moveX(legs(frame, buddy, skin), -2) : legs(frame, buddy, skin)),
    // Turned, the near arm hangs in front of the body and the far one behind.
    ...(turned
      ? [...moveX(outfit.arms.slice(0, half), 3), ...onBody(torso), ...moveX(outfit.arms.slice(half), -6)]
      : [...outfit.arms, ...torso]),
    ...head(c, skin, view),
    ...onHead([
      { kind: "circle", cx: 74, cy: 99, r: 6, fill: "#f08a7a", opacity: 0.3 },
      { kind: "circle", cx: 126, cy: 99, r: 6, fill: "#f08a7a", opacity: 0.3 },
      ...brows(c),
      ...eyes(c),
      ...mouth(c),
      ...frontHair(c, hair),
      ...headwear(c),
    ]),
    ...(turned ? turnedAccessory(c, frame, body) : accessory(c, frame)),
  ];
}

/** True when the avatar uses a fantasy (non-human) color. */
export const isFantasy = (c: AvatarConfig) => FANTASY_SKINS.some((s) => s.id === c.skin);
