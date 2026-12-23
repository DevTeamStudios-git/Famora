// UNO's cards as short codes: "R5" is red five; "GS", "BR" and "YD" are a
// green Skip, a blue Reverse and a yellow Draw Two; "W" and "W4" are the
// wilds. A card carries no number of its own, so equal cards look the same.

/** Marks an English string for translation; the screen translates it. */
const tKey = <T extends string>(key: T): T => key;

export const COLORS = ["R", "Y", "G", "B"] as const;
export type CardColor = (typeof COLORS)[number];
export type Card = string;

const KINDS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "S", "R", "D"] as const;

/** Each color also has a shape, so nobody has to tell colors apart. */
export const COLOR_NAMES: Record<CardColor, string> = {
  R: tKey("Red"),
  Y: tKey("Yellow"),
  G: tKey("Green"),
  B: tKey("Blue"),
};

export const isWild = (card: Card) => card[0] === "W";
export const colorOf = (card: Card): CardColor | null => (isWild(card) ? null : (card[0] as CardColor));
export const kindOf = (card: Card) => (isWild(card) ? card : card.slice(1));

/** The 108 cards, in a fixed order; the server shuffles them. */
export function fullDeck(): Card[] {
  const colored = COLORS.flatMap((color) => KINDS.flatMap((kind) => (kind === "0" ? [color + kind] : [color + kind, color + kind])));
  return [...colored, ...Array<Card>(4).fill("W"), ...Array<Card>(4).fill("W4")];
}

export function pointsOf(card: Card): number {
  if (isWild(card)) return 50;
  const kind = kindOf(card);
  return /\d/.test(kind) ? Number(kind) : 20;
}

/** Whether a card may follow the top card under the color in play. */
export function follows(card: Card, top: Card, color: CardColor | null): boolean {
  return isWild(card) || colorOf(card) === color || (!isWild(top) && kindOf(card) === kindOf(top));
}

/** By color, then number, then action cards; wilds last. */
export function sortHand(hand: readonly Card[]): Card[] {
  const rank = (card: Card) =>
    isWild(card) ? 1000 + card.length : COLORS.indexOf(colorOf(card)!) * 100 + KINDS.indexOf(kindOf(card) as (typeof KINDS)[number]);
  return [...hand].sort((a, b) => rank(a) - rank(b));
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

export function cardName(card: Card, t: Translate): string {
  if (card === "W") return t("Wild");
  if (card === "W4") return t("Wild Draw Four");
  const kind = kindOf(card);
  const value = kind === "S" ? t("Skip Turn") : kind === "R" ? t("Reverse") : kind === "D" ? t("Draw Two") : kind;
  return t("{color} {value}", { color: t(COLOR_NAMES[colorOf(card)!]), value });
}
