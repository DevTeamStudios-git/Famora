import "server-only";

// UNO for the shared table core. The state holds every hand and the order of
// the deck, so only `view` below may turn it into something a client sees,
// and log entries and events may only carry what the whole table saw.

import { z } from "zod";

import {
  COLORS,
  GOAL_POINTS,
  MISSED_LIMIT,
  colorOf,
  follows,
  fullDeck,
  isWild,
  kindOf,
  pointsOf,
  readUnoSettings,
  sortHand,
  type Card,
  type CardColor,
  type UnoEvent,
  type UnoMove,
  type UnoPhase,
  type UnoSettings,
  type UnoView,
} from "@/lib/games/uno";
import { tKey } from "@/lib/games/table";
import { GameError } from "@/server/games/access";
import type { EngineContext, GameEngine, LogEntry, Step } from "@/server/games/tables/engine";

const HAND_SIZE = 7;
const EVENTS_KEPT = 12;
/** With a turn timer, the next round starts by itself after this long. */
const BETWEEN_ROUNDS_MS = 30_000;

export type UnoState = {
  settings: UnoSettings;
  phase: UnoPhase;
  round: number;
  order: number[];
  dealer: number;
  direction: 1 | -1;
  turn: number;
  /** Hands by seat. Secret. */
  hands: Record<string, Card[]>;
  /** The next card is the last one. Secret. */
  draw: Card[];
  /** The top card is the last one. */
  discard: Card[];
  color: CardColor | null;
  pending: number;
  /** The card just drawn. Secret. */
  drawn: Card | null;
  uno: { seat: number; called: boolean } | null;
  /** The Wild Draw Four being answered; whether it was legal is secret. */
  four: { by: number; legal: boolean } | null;
  reveal: { to: number; seat: number; cards: Card[] } | null;
  scores: Record<string, number>;
  missed: Record<string, number>;
  lastRound: UnoView["lastRound"];
  events: UnoEvent[];
  count: number;
  deadline: number | null;
  result: Step<UnoState>["result"];
};

type EventBody = UnoEvent extends infer E ? (E extends UnoEvent ? Omit<E, "n"> : never) : never;

const color = z.enum(COLORS);
const moveSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("PLAY"),
    card: z.string().regex(/^(W4?|[RYGB][0-9SRD])$/),
    color: color.optional(),
    swap: z.number().int().optional(),
    uno: z.boolean().optional(),
  }),
  z.object({ type: z.literal("COLOR"), color }),
  ...(["DRAW", "PASS", "ACCEPT", "CHALLENGE", "UNO", "CATCH", "NEXT_ROUND"] as const).map((type) => z.object({ type: z.literal(type) })),
]);

const NOT_YOUR_TURN = tKey("It isn't your turn.");
const NOT_NOW = tKey("You can't do that right now.");

/** One move or timeout being worked out, on a copy of the state. */
class Turn {
  readonly s: UnoState;
  readonly log: LogEntry[] = [];

  constructor(
    state: UnoState,
    private readonly ctx: EngineContext,
  ) {
    this.s = structuredClone(state);
  }

  tell(event: EventBody) {
    const { type, seat, ...payload } = event;
    this.log.push({ type, seat, payload });
    this.s.events = [...this.s.events, { ...event, n: ++this.s.count } as UnoEvent].slice(-EVENTS_KEPT);
  }

  done(): Step<UnoState> {
    const { s } = this;
    return {
      state: s,
      log: this.log,
      turnSeats: s.phase === "ROUND_OVER" ? s.order : [s.turn],
      deadlineAt: s.deadline === null ? null : new Date(s.deadline),
      scores: Object.fromEntries(Object.entries(s.scores).map(([seat, points]) => [Number(seat), points])),
      result: s.result,
    };
  }

  // --- Cards ---------------------------------------------------------------

  shuffle(cards: Card[]): Card[] {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = this.ctx.randomInt(i + 1);
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  }

  /** Takes one card, turning the discard pile over when needed. */
  takeCard(): Card | null {
    const { s } = this;
    if (!s.draw.length) {
      const top = s.discard.pop()!;
      s.draw = this.shuffle(s.discard);
      s.discard = [top];
    }
    return s.draw.pop() ?? null;
  }

  /** Gives a player cards; fewer when both piles are empty. */
  give(seat: number, count: number) {
    let given = 0;
    for (; given < count; given++) {
      const card = this.takeCard();
      if (!card) break;
      this.s.hands[seat].push(card);
    }
    this.tell({ type: "DRAW", seat, count: given });
  }

  // --- Turns ---------------------------------------------------------------

  after(seat: number, steps = 1): number {
    const { order, direction } = this.s;
    const at = order.indexOf(seat) + direction * steps;
    return order[((at % order.length) + order.length) % order.length];
  }

  begin(seat: number, phase: UnoPhase = "PLAY") {
    const { s } = this;
    s.turn = seat;
    s.phase = phase;
    s.drawn = null;
    s.deadline = s.settings.timer ? this.ctx.now.getTime() + s.settings.timer * 1000 : null;
  }

  /** Passes over the player after `seat`. */
  skipAfter(seat: number) {
    const skipped = this.after(seat);
    this.tell({ type: "SKIPPED", seat: skipped });
    this.begin(this.after(seat, 2));
  }

  startRound() {
    const { s } = this;
    s.round += 1;
    s.direction = 1;
    s.pending = 0;
    s.uno = s.four = s.reveal = null;
    s.draw = this.shuffle(fullDeck());
    s.hands = Object.fromEntries(s.order.map((seat) => [seat, s.draw.splice(-HAND_SIZE)]));
    while (s.draw.at(-1) === "W4") this.shuffle(s.draw);
    const first = s.draw.pop()!;
    s.discard = [first];
    s.color = colorOf(first);
    this.tell({ type: "ROUND", seat: null, round: s.round });
    const starter = this.after(s.dealer);
    const kind = kindOf(first);
    if (first === "W") this.begin(starter, "COLOR");
    else if (kind === "S") this.skipAfter(s.dealer);
    else if (kind === "R") {
      // The dealer starts, going the other way.
      s.direction = -1;
      this.begin(s.dealer);
    } else if (kind === "D") {
      this.give(starter, 2);
      this.skipAfter(s.dealer);
    } else this.begin(starter);
  }

  endRound(winner: number) {
    const { s } = this;
    const left = Object.fromEntries(s.order.map((seat) => [seat, s.hands[seat].reduce((sum, card) => sum + pointsOf(card), 0)]));
    const points = Object.values(left).reduce((sum, value) => sum + value, 0);
    s.scores[winner] += points;
    s.lastRound = { winner, points, left };
    s.uno = s.four = s.reveal = s.drawn = null;
    s.pending = 0;
    this.tell({ type: "ROUND_WON", seat: winner, points });
    if (s.settings.goal === "ROUND") s.result = { reason: "OUT", winners: [winner] };
    else if (s.scores[winner] >= GOAL_POINTS) s.result = { reason: "POINTS", winners: [winner] };
    s.phase = "ROUND_OVER";
    s.deadline = !s.result && s.settings.timer ? this.ctx.now.getTime() + BETWEEN_ROUNDS_MS : null;
  }

  // --- Moves ---------------------------------------------------------------

  play(seat: number, move: Extract<UnoMove, { type: "PLAY" }>) {
    const { s } = this;
    const { card } = move;
    if (!canPlay(s, seat, card)) throw new GameError(s.turn === seat ? tKey("You can't play that card.") : NOT_YOUR_TURN);
    if (isWild(card) && !move.color) throw new GameError(tKey("Choose a color."));
    const hand = s.hands[seat];
    const swaps = s.settings.sevenZero && hand.length > 1;
    const kind = kindOf(card);
    if (swaps && kind === "7" && (move.swap === undefined || move.swap === seat || !s.order.includes(move.swap)))
      throw new GameError(tKey("Choose whose hand to take."));

    hand.splice(hand.indexOf(card), 1);
    // Decided by the color before this card, and by what is still in hand.
    const legal = !hand.some((other) => colorOf(other) === s.color);
    s.discard.push(card);
    s.color = colorOf(card) ?? move.color!;
    s.uno = hand.length === 1 ? { seat, called: move.uno === true } : null;
    this.tell({ type: "PLAY", seat, card, color: s.color });
    if (s.uno?.called) this.tell({ type: "UNO", seat });

    if (card === "W4") {
      s.four = { by: seat, legal };
      return this.begin(this.after(seat), "DRAW_FOUR");
    }
    if (!hand.length) {
      if (kind === "D") this.give(this.after(seat), s.pending + 2);
      return this.endRound(seat);
    }
    if (swaps && kind === "7") {
      [s.hands[seat], s.hands[move.swap!]] = [s.hands[move.swap!], s.hands[seat]];
      s.uno = null;
      this.tell({ type: "SWAP", seat, other: move.swap! });
    }
    if (swaps && kind === "0") {
      const next = Object.fromEntries(s.order.map((from) => [this.after(from), s.hands[from]]));
      s.hands = { ...s.hands, ...next };
      s.uno = null;
      this.tell({ type: "ZERO", seat });
    }
    if (kind === "R" && s.order.length > 2) s.direction = s.direction === 1 ? -1 : 1;
    if (kind === "S" || (kind === "R" && s.order.length === 2)) return this.skipAfter(seat);
    if (kind === "D") {
      if (s.settings.stack) s.pending += 2;
      else {
        this.give(this.after(seat), 2);
        return this.skipAfter(seat);
      }
    }
    this.begin(this.after(seat));
  }

  /** Draws for the player to move, then lets them play the card or moves on. */
  drawFor(seat: number, mayPlay: boolean) {
    const { s } = this;
    s.uno = null;
    if (s.pending) {
      const owed = s.pending;
      s.pending = 0;
      this.give(seat, owed);
      return this.begin(this.after(seat));
    }
    let card: Card | null;
    let count = 0;
    do {
      card = this.takeCard();
      if (!card) break;
      s.hands[seat].push(card);
      count++;
    } while (mayPlay && s.settings.drawUntil && !follows(card, s.discard.at(-1)!, s.color));
    this.tell({ type: "DRAW", seat, count });
    if (mayPlay && card && follows(card, s.discard.at(-1)!, s.color)) {
      s.phase = "DREW";
      s.drawn = card;
    } else this.begin(this.after(seat));
  }

  /** The Wild Draw Four stands: the player to move draws and is passed over. */
  sufferFour(count: number) {
    const { s } = this;
    const { by } = s.four!;
    const seat = s.turn;
    s.four = null;
    this.give(seat, count);
    if (!s.hands[by].length) this.endRound(by);
    else this.begin(this.after(seat));
  }

  challenge() {
    const { s } = this;
    const { by, legal } = s.four!;
    const cards = sortHand(s.hands[by]);
    this.tell({ type: "CHALLENGE", seat: s.turn, other: by, won: !legal });
    const challenger = s.turn;
    if (legal) this.sufferFour(6);
    else {
      s.four = null;
      s.uno = null;
      this.give(by, 4);
      this.begin(challenger);
    }
    // For the challenger's eyes only; there is nothing to see after a last card.
    if (s.phase !== "ROUND_OVER" && cards.length) s.reveal = { to: challenger, seat: by, cards };
  }

  catchOut(seat: number) {
    const { s } = this;
    if (!s.uno || s.uno.called || s.uno.seat === seat) throw new GameError(tKey("Too late: there is nobody to catch."));
    const caught = s.uno.seat;
    s.uno = null;
    this.tell({ type: "CAUGHT", seat: caught, other: seat });
    this.give(caught, 2);
  }

  leave(seat: number) {
    const { s } = this;
    if (!s.order.includes(seat) || s.result) return;
    const next = this.after(seat);
    this.tell({ type: "LEAVE", seat });
    // Nobody may know where their cards went.
    s.draw = this.shuffle([...s.draw, ...s.hands[seat]]);
    s.hands[seat] = [];
    if (s.dealer === seat) s.dealer = s.order.at(s.order.indexOf(seat) - 1)!;
    s.order = s.order.filter((other) => other !== seat);
    if (s.uno?.seat === seat) s.uno = null;
    if (s.reveal && (s.reveal.to === seat || s.reveal.seat === seat)) s.reveal = null;
    if (s.order.length === 1) {
      s.result = { reason: "LEFT", winners: [...s.order] };
      s.phase = "ROUND_OVER";
      s.deadline = null;
      return;
    }
    if (s.phase === "ROUND_OVER") return;
    if (s.four?.by === seat) {
      // Their card no longer asks anything of the player to move.
      s.four = null;
      this.begin(s.turn);
    } else if (s.turn === seat) {
      const by = s.four?.by;
      s.four = null;
      if (by !== undefined && !s.hands[by].length) this.endRound(by);
      else this.begin(next, s.phase === "COLOR" ? "COLOR" : "PLAY");
    }
  }
}

/** Whether this seat may play this card from their hand right now. */
function canPlay(s: UnoState, seat: number, card: Card): boolean {
  if (!s.order.includes(seat) || !s.hands[seat].includes(card)) return false;
  const top = s.discard.at(-1)!;
  if (s.turn !== seat) return s.settings.jumpIn && s.phase === "PLAY" && !isWild(card) && card === top;
  if (s.phase === "DREW") return card === s.drawn;
  if (s.phase !== "PLAY") return false;
  return s.pending ? kindOf(card) === "D" : follows(card, top, s.color);
}

export const unoEngine: GameEngine<UnoState, UnoMove> = {
  parseSettings: (raw) => ({ ...readUnoSettings(raw) }),

  start: (seats, raw, ctx) => {
    const zeros = () => Object.fromEntries(seats.map((seat) => [seat, 0]));
    const turn = new Turn(
      {
        settings: readUnoSettings(raw),
        phase: "PLAY",
        round: 0,
        order: [...seats],
        dealer: seats[ctx.randomInt(seats.length)],
        direction: 1,
        turn: seats[0],
        hands: {},
        draw: [],
        discard: [],
        color: null,
        pending: 0,
        drawn: null,
        uno: null,
        four: null,
        reveal: null,
        scores: zeros(),
        missed: zeros(),
        lastRound: null,
        events: [],
        count: 0,
        deadline: null,
        result: null,
      },
      ctx,
    );
    turn.startRound();
    return turn.done();
  },

  parseMove: (raw) => {
    const parsed = moveSchema.safeParse(raw);
    if (!parsed.success) throw new GameError(tKey("That move isn't allowed."));
    return parsed.data as UnoMove;
  },

  // Catching, calling and jumping in do not wait for a turn; `move` checks.
  outOfTurn: () => true,

  move: (state, seat, move, ctx) => {
    if (!state.order.includes(seat)) throw new GameError(tKey("You are no longer in this game."));
    const turn = new Turn(state, ctx);
    const { s } = turn;
    s.missed[seat] = 0;
    // Once the challenger acts, they have seen enough.
    if (s.reveal?.to === seat && move.type !== "CATCH" && move.type !== "UNO") s.reveal = null;

    if (move.type === "UNO") {
      if (s.uno?.seat !== seat || s.uno.called) throw new GameError(NOT_NOW);
      s.uno.called = true;
      turn.tell({ type: "UNO", seat });
    } else if (move.type === "CATCH") turn.catchOut(seat);
    else if (move.type === "PLAY") turn.play(seat, move);
    else if (move.type === "NEXT_ROUND") {
      if (s.phase !== "ROUND_OVER" || s.result) throw new GameError(NOT_NOW);
      s.dealer = s.order[(s.order.indexOf(s.dealer) + 1) % s.order.length];
      turn.startRound();
    } else {
      if (s.turn !== seat) throw new GameError(NOT_YOUR_TURN);
      const phase = { DRAW: "PLAY", PASS: "DREW", COLOR: "COLOR", ACCEPT: "DRAW_FOUR", CHALLENGE: "DRAW_FOUR" }[move.type];
      if (s.phase !== phase) throw new GameError(NOT_NOW);
      if (move.type === "DRAW") turn.drawFor(seat, true);
      else if (move.type === "PASS") {
        turn.tell({ type: "PASS", seat });
        turn.begin(turn.after(seat));
      } else if (move.type === "COLOR") {
        s.color = move.color;
        turn.tell({ type: "COLOR", seat, color: move.color });
        turn.begin(seat);
      } else {
        // Answering is acting: the last card can no longer be caught.
        s.uno = null;
        if (move.type === "ACCEPT") turn.sufferFour(4);
        else turn.challenge();
      }
    }
    return turn.done();
  },

  /** Draw one and pass, or whatever the player owed. */
  timeout: (state, ctx) => {
    const turn = new Turn(state, ctx);
    const { s } = turn;
    if (s.phase === "ROUND_OVER") {
      s.dealer = s.order[(s.order.indexOf(s.dealer) + 1) % s.order.length];
      turn.startRound();
      return turn.done();
    }
    const seat = s.turn;
    s.missed[seat] += 1;
    s.uno = null;
    if (s.reveal?.to === seat) s.reveal = null;
    turn.tell({ type: "TIMEOUT", seat });
    if (s.phase === "DRAW_FOUR") turn.sufferFour(4);
    else if (s.phase === "DREW") turn.begin(turn.after(seat));
    else {
      if (s.phase === "COLOR") {
        s.color = COLORS[ctx.randomInt(COLORS.length)];
        turn.tell({ type: "COLOR", seat, color: s.color });
      }
      turn.drawFor(seat, false);
    }
    return turn.done();
  },

  leave: (state, seat, ctx) => {
    const turn = new Turn(state, ctx);
    turn.leave(seat);
    return turn.done();
  },

  mayRemove: (state, seat) => !state.result && state.order.includes(seat) && state.missed[seat] >= MISSED_LIMIT,
  hostMaySkip: (state) => state.phase !== "ROUND_OVER",

  view: (state, seat): UnoView => {
    const playing = seat !== null && state.order.includes(seat);
    const hand = playing ? sortHand(state.hands[seat]) : null;
    return {
      settings: state.settings,
      phase: state.phase,
      round: state.round,
      order: state.order,
      direction: state.direction,
      turn: state.turn,
      top: state.discard[state.discard.length - 1],
      color: state.color,
      pending: state.pending,
      drawPile: state.draw.length,
      counts: Object.fromEntries(state.order.map((other) => [other, state.hands[other].length])),
      hand,
      playable: playing && hand ? [...new Set(hand)].filter((card) => canPlay(state, seat, card)) : [],
      drawn: playing && state.turn === seat ? state.drawn : null,
      uno: state.uno && { seat: state.uno.seat, called: state.uno.called },
      fourBy: state.four ? state.four.by : null,
      reveal: playing && state.reveal?.to === seat ? { seat: state.reveal.seat, cards: state.reveal.cards } : null,
      lastRound: state.lastRound,
      removable: state.result ? [] : state.order.filter((other) => state.missed[other] >= MISSED_LIMIT),
      events: state.events,
    };
  },
};
