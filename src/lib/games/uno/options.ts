// UNO's options, moves and what the server sends each viewer.

import { cardName, COLOR_NAMES, type Card, type CardColor } from "./cards";

/** Marks an English string for translation; the screen translates it. */
const tKey = <T extends string>(key: T): T => key;

export const GOAL_POINTS = 500;
/** After this many turns missed in a row, the host may remove a player. */
export const MISSED_LIMIT = 3;
export const TIMERS = [0, 30, 60] as const;

export type UnoSettings = {
  /** One round, or several until someone has 500 points. */
  goal: "ROUND" | "POINTS";
  /** Seconds per turn; 0 is no limit. */
  timer: (typeof TIMERS)[number];
  stack: boolean;
  drawUntil: boolean;
  jumpIn: boolean;
  sevenZero: boolean;
};

export const UNO_DEFAULTS: UnoSettings = {
  goal: "ROUND",
  timer: 0,
  stack: false,
  drawUntil: false,
  jumpIn: false,
  sevenZero: false,
};

export const HOUSE_RULES = [
  { key: "stack", title: tKey("Stack Draw Two"), detail: tKey("Answer a Draw Two with your own; the next player draws them all.") },
  { key: "drawUntil", title: tKey("Draw until you can play"), detail: tKey("Keep drawing until a card fits.") },
  { key: "jumpIn", title: tKey("Jump in"), detail: tKey("Play an identical card even when it isn't your turn.") },
  { key: "sevenZero", title: tKey("Sevens and zeros"), detail: tKey("A 7 swaps hands with someone; a 0 passes every hand along.") },
] as const satisfies readonly { key: keyof UnoSettings; title: string; detail: string }[];

/** Anything missing or unknown falls back to the default. */
export function readUnoSettings(raw: unknown): UnoSettings {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    goal: input.goal === "POINTS" ? "POINTS" : "ROUND",
    timer: TIMERS.find((seconds) => seconds === input.timer) ?? 0,
    stack: input.stack === true,
    drawUntil: input.drawUntil === true,
    jumpIn: input.jumpIn === true,
    sevenZero: input.sevenZero === true,
  };
}

export type UnoMove =
  | {
      type: "PLAY";
      card: Card;
      /** The color a wild becomes. */
      color?: CardColor;
      /** Whose hand a seven takes, with that house rule. */
      swap?: number;
      /** Calls "UNO" while playing the second-to-last card. */
      uno?: boolean;
    }
  | { type: "DRAW" }
  /** Keep the card just drawn. */
  | { type: "PASS" }
  /** Pick the color when the first card turned up is a Wild. */
  | { type: "COLOR"; color: CardColor }
  /** Answer a Wild Draw Four. */
  | { type: "ACCEPT" }
  | { type: "CHALLENGE" }
  | { type: "UNO" }
  | { type: "CATCH" }
  | { type: "NEXT_ROUND" };

/** PLAY, or DREW: may play the card just drawn. */
export type UnoPhase = "PLAY" | "DREW" | "COLOR" | "DRAW_FOUR" | "ROUND_OVER";

/** Something everyone at the table saw. It never names a hidden card. */
export type UnoEvent = { n: number; seat: number | null } & (
  | { type: "ROUND"; round: number }
  | { type: "PLAY"; card: Card; color: CardColor | null }
  | { type: "COLOR"; color: CardColor }
  | { type: "DRAW"; count: number }
  | { type: "PASS" | "SKIPPED" | "UNO" | "ZERO" | "LEAVE" | "TIMEOUT" }
  | { type: "CAUGHT" | "SWAP"; other: number }
  | { type: "CHALLENGE"; other: number; won: boolean }
  | { type: "ROUND_WON"; points: number }
);

export type UnoView = {
  settings: UnoSettings;
  phase: UnoPhase;
  round: number;
  /** Seats still playing, clockwise. */
  order: number[];
  direction: 1 | -1;
  turn: number;
  /** The card on top and the color in play (null until it is chosen). */
  top: Card;
  color: CardColor | null;
  /** Cards the next player must draw or pass on, with stacking. */
  pending: number;
  drawPile: number;
  /** How many cards each seat holds. */
  counts: Record<number, number>;
  /** The viewer's own cards; null for spectators. */
  hand: Card[] | null;
  /** Which of them can be played now, jump-ins included. */
  playable: Card[];
  /** The card the viewer just drew and may play. */
  drawn: Card | null;
  /** Someone with one card left; not called means they can be caught. */
  uno: { seat: number; called: boolean } | null;
  /** Who played the Wild Draw Four now being answered. */
  fourBy: number | null;
  /** The hand a challenge showed, for the challenger only. */
  reveal: { seat: number; cards: Card[] } | null;
  /** The last finished round: points left in each hand. */
  lastRound: { winner: number; points: number; left: Record<number, number> } | null;
  /** Seats the host may take out of the game. */
  removable: number[];
  events: UnoEvent[];
};

export const UNO_END_REASONS: Record<string, string> = {
  OUT: tKey("First to play every card"),
  POINTS: tKey("First to reach 500 points"),
  LEFT: tKey("Everyone else left the game"),
};

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** One line of the game's story, for the list and for screen readers. */
export function describeUnoEvent(event: UnoEvent, nameOf: (seat: number) => string, t: Translate): string {
  const name = event.seat === null ? "" : nameOf(event.seat);
  switch (event.type) {
    case "ROUND":
      return t("Round {round} begins", { round: event.round });
    case "PLAY": {
      const card = cardName(event.card, t);
      return event.card[0] === "W" && event.color
        ? t("{name}: {card}, now {color}", { name, card, color: t(COLOR_NAMES[event.color]) })
        : t("{name}: {card}", { name, card });
    }
    case "COLOR":
      return t("{name} chooses {color}", { name, color: t(COLOR_NAMES[event.color]) });
    case "DRAW":
      return event.count === 1 ? t("{name} draws a card", { name }) : t("{name} draws {count} cards", { name, count: event.count });
    case "PASS":
      return t("{name} passes", { name });
    case "SKIPPED":
      return t("{name} misses a turn", { name });
    case "UNO":
      return t("{name} calls {word}!", { name, word: "UNO" });
    case "ZERO":
      return t("Every hand moves along one player");
    case "LEAVE":
      return t("{name} left the game", { name });
    case "TIMEOUT":
      return t("{name} ran out of time", { name });
    case "CAUGHT":
      return t("{other} caught {name}", { name, other: nameOf(event.other) });
    case "SWAP":
      return t("{name} swaps hands with {other}", { name, other: nameOf(event.other) });
    case "CHALLENGE":
      return event.won
        ? t("{name} challenged {other} and was right", { name, other: nameOf(event.other) })
        : t("{name} challenged {other} and was wrong", { name, other: nameOf(event.other) });
    case "ROUND_WON":
      return t("{name} wins the round: {points} points", { name, points: event.points });
  }
}
