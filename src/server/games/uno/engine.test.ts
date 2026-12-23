import { randomInt } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { colorOf, fullDeck, pointsOf, sortHand, type Card, type UnoMove, type UnoSettings, type UnoView } from "@/lib/games/uno";
import type { Step } from "@/server/games/tables/engine";
import { unoEngine, type UnoState } from "@/server/games/uno/engine";

const T0 = Date.parse("2026-12-23T12:00:00.000Z");
const words = (text: string) => text.split(/\s+/).filter(Boolean);

/** A game whose hands and piles a test can lay out. Seat 0 is to move. */
class Game {
  now = T0;
  last: Step<UnoState>;
  constructor(players = 3, settings: Partial<UnoSettings> = {}) {
    this.last = unoEngine.start(Array.from({ length: players }, (_, seat) => seat), settings, this.ctx(), 0);
  }
  ctx() {
    return { now: new Date(this.now), randomInt };
  }
  get s() {
    return this.last.state;
  }
  /** Hands by seat, the top card, and the next cards to be drawn in order. */
  lay(hands: string[], top: string, draw = "G1 G2 G3 G4 G5 G6 G7 G8 G9") {
    Object.assign(this.s, {
      phase: "PLAY", turn: 0, direction: 1, pending: 0, drawn: null, uno: null, four: null, reveal: null, events: [], count: 0,
      hands: Object.fromEntries(hands.map((hand, seat) => [seat, words(hand)])),
      discard: [top], color: colorOf(top), draw: words(draw).reverse(),
    } satisfies Partial<UnoState>);
    return this;
  }
  do(seat: number, move: UnoMove) {
    this.last = unoEngine.move(this.s, seat, unoEngine.parseMove(move), this.ctx());
    return this;
  }
  play(seat: number, card: Card, more: Partial<Extract<UnoMove, { type: "PLAY" }>> = {}) {
    return this.do(seat, { type: "PLAY", card, ...more });
  }
  timeout() {
    this.last = unoEngine.timeout(this.s, this.ctx());
    return this;
  }
  leave(seat: number) {
    this.last = unoEngine.leave(this.s, seat, this.ctx());
    return this;
  }
  view(seat: number | null) {
    return unoEngine.view(this.s, seat, new Date(this.now)) as UnoView;
  }
  hand(seat: number) {
    return sortHand(this.s.hands[seat]).join(" ");
  }
}
const fails = (run: () => unknown, message: string) => expect(run).toThrow(message);

describe("the deck", () => {
  it("is the classic 108 cards", () => {
    const deck = fullDeck();
    const count = (test: (card: Card) => boolean) => deck.filter(test).length;
    expect(deck).toHaveLength(108);
    expect(count((card) => card === "R0")).toBe(1);
    expect(count((card) => card === "B9")).toBe(2);
    for (const action of ["GS", "YR", "RD"]) expect(count((card) => card === action)).toBe(2);
    expect(count((card) => card === "W")).toBe(4);
    expect(count((card) => card === "W4")).toBe(4);
  });
  it("counts points", () => {
    expect(["R0", "B7", "GS", "YR", "RD", "W", "W4"].map(pointsOf)).toEqual([0, 7, 20, 20, 20, 50, 50]);
  });
});

describe("playing cards", () => {
  it("matches color, number or symbol, and refuses the rest", () => {
    const hand = "R1 G5 B2 W W4 YS";
    const game = new Game().lay([hand, "R1 R1", "R1 R1"], "R5");
    expect(game.view(0).playable.sort()).toEqual(["G5", "R1", "W", "W4"]);
    fails(() => game.play(0, "B2"), "You can't play that card.");
    fails(() => game.play(0, "R9"), "You can't play that card.");
    fails(() => game.play(1, "R1"), "It isn't your turn.");
    game.play(0, "G5");
    expect(game.s).toMatchObject({ turn: 1, color: "G" });
  });
  it("a Wild takes the chosen color, and only that color follows it", () => {
    const game = new Game().lay(["W R1 R2", "B3 R3 W", "R1"], "R5");
    fails(() => game.play(0, "W"), "Choose a color.");
    game.play(0, "W", { color: "B" });
    expect(game.view(1).playable).toEqual(["B3", "W"]);
  });
  it("Skip passes one player over", () => {
    expect(new Game().lay(["RS R1", "R1", "R1"], "R5").play(0, "RS").s.turn).toBe(2);
  });
  it("Reverse turns the game around, or acts as Skip with two players", () => {
    const three = new Game().lay(["RR R1", "R1", "R1"], "R5").play(0, "RR");
    expect(three.s).toMatchObject({ turn: 2, direction: -1 });
    expect(new Game(2).lay(["RR R1", "R1"], "R5").play(0, "RR").s.turn).toBe(0);
  });
  it("Draw Two gives two cards and takes the turn", () => {
    const game = new Game().lay(["RD R1", "R1", "R1"], "R5").play(0, "RD");
    expect(game.hand(1)).toBe("R1 G1 G2");
    expect(game.s.turn).toBe(2);
  });
});

describe("drawing", () => {
  it("lets you play the card you drew, and only that one", () => {
    const game = new Game().lay(["R1 B2", "R1", "R1"], "R5", "R7 G2").do(0, { type: "DRAW" });
    expect(game.view(0)).toMatchObject({ phase: "DREW", drawn: "R7", playable: ["R7"] });
    expect(game.view(1).drawn).toBeNull();
    fails(() => game.play(0, "R1"), "You can't play that card.");
    fails(() => game.do(0, { type: "DRAW" }), "You can't do that right now.");
    expect(new Game().lay(["R1", "R1", "R1"], "R5", "R7").do(0, { type: "DRAW" }).do(0, { type: "PASS" }).s.turn).toBe(1);
    expect(game.play(0, "R7").s.turn).toBe(1);
  });
  it("passes by itself when the drawn card does not fit", () => {
    const game = new Game().lay(["B2", "R1", "R1"], "R5", "G1").do(0, { type: "DRAW" });
    expect(game.s.turn).toBe(1);
    expect(game.hand(0)).toBe("G1 B2");
  });
  it("turns the discard pile over when the draw pile is empty", () => {
    const game = new Game().lay(["B2", "R1", "R1"], "R5", "");
    game.s.discard = ["W4", "R9", "R5"];
    game.do(0, { type: "DRAW" });
    expect(game.s.discard).toEqual(["R5"]);
    expect([...game.s.draw, ...game.s.hands[0]].sort()).toEqual(["B2", "R9", "W4"]);
  });
  it("does nothing but pass when both piles are empty", () => {
    const game = new Game().lay(["B2", "R1", "R1"], "R5", "").do(0, { type: "DRAW" });
    expect(game.hand(0)).toBe("B2");
    expect(game.s.turn).toBe(1);
  });
});

describe("the first card of a round", () => {
  /** Deals until the wanted card turns up, which a real shuffle does soon. */
  const deal = (first: string, players = 3) => {
    for (let i = 0; i < 20_000; i++) {
      const game = new Game(players);
      if (game.s.discard[0].slice(1) === first || game.s.discard[0] === first) return game;
    }
    throw new Error(`Never saw ${first}`);
  };
  const next = (game: Game, steps: number) => (game.s.dealer + steps + game.s.order.length) % game.s.order.length;

  it("deals seven each and starts left of the dealer", () => {
    const game = deal("5", 10);
    expect(Object.values(game.view(0).counts)).toEqual(Array(10).fill(7));
    expect(game.s.turn).toBe(next(game, 1));
    expect(game.s.draw).toHaveLength(108 - 70 - 1);
  });
  it("applies Skip, Reverse and Draw Two", () => {
    const skip = deal("S");
    expect(skip.s.turn).toBe(next(skip, 2));
    const reverse = deal("R");
    expect(reverse.s).toMatchObject({ turn: reverse.s.dealer, direction: -1 });
    const two = deal("D");
    expect(two.s.hands[next(two, 1)]).toHaveLength(9);
    expect(two.s.turn).toBe(next(two, 2));
  });
  it("lets the first player choose the color of a Wild, then play", () => {
    const game = deal("W");
    const first = next(game, 1);
    expect(game.s).toMatchObject({ phase: "COLOR", turn: first, color: null });
    fails(() => game.do(first, { type: "DRAW" }), "You can't do that right now.");
    fails(() => game.do(next(game, 2), { type: "COLOR", color: "B" }), "It isn't your turn.");
    expect(game.do(first, { type: "COLOR", color: "B" }).s).toMatchObject({ phase: "PLAY", turn: first, color: "B" });
  });
  it("is never a Wild Draw Four", () => {
    for (let i = 0; i < 400; i++) expect(new Game(2).s.discard[0]).not.toBe("W4");
  });
});

describe("Wild Draw Four", () => {
  const played = (hand: string, others = ["R1 R2", "R1"]) =>
    new Game().lay([`W4 ${hand}`, ...others], "R5").play(0, "W4", { color: "B" });

  it("accepted: draw four and miss the turn", () => {
    const game = played("B1 B2");
    expect(game.view(1)).toMatchObject({ phase: "DRAW_FOUR", fourBy: 0, turn: 1, playable: [] });
    game.do(1, { type: "ACCEPT" });
    expect(game.s.hands[1]).toHaveLength(6);
    expect(game.s).toMatchObject({ turn: 2, color: "B", four: null });
  });
  it("challenged and illegal: its player draws four and the challenger plays on", () => {
    const game = played("R9 B2").do(1, { type: "CHALLENGE" });
    expect(game.hand(0)).toBe("R9 G1 G2 G3 G4 B2");
    expect(game.s).toMatchObject({ turn: 1, phase: "PLAY" });
    expect(game.s.hands[1]).toHaveLength(2);
  });
  it("challenged and legal: the challenger draws six", () => {
    // Matching the number does not matter, only the color.
    const game = played("B5 G2").do(1, { type: "CHALLENGE" });
    expect(game.s.hands[1]).toHaveLength(8);
    expect(game.s.turn).toBe(2);
  });
  it("shows the hand to the challenger alone, until they act again", () => {
    const game = played("R9 B2").do(1, { type: "CHALLENGE" });
    expect(game.view(1).reveal).toEqual({ seat: 0, cards: ["R9", "B2"] });
    for (const other of [0, 2, null]) expect(game.view(other).reveal).toBeNull();
    expect(game.do(1, { type: "DRAW" }).view(1).reveal).toBeNull();
  });
  it("never tells anyone whether it was legal", () => {
    for (const seat of [1, 2, null]) expect(played("R9 B2").view(seat)).toEqual(played("B9 B2").view(seat));
    expect(JSON.stringify(played("R9 B2").last.log)).toBe(JSON.stringify(played("B9 B2").last.log));
  });
  it("only the next player answers", () => {
    fails(() => played("B1").do(2, { type: "CHALLENGE" }), "It isn't your turn.");
    fails(() => played("B1").do(1, { type: "DRAW" }), "You can't do that right now.");
  });
});

describe("calling UNO", () => {
  const down = (uno = false) => new Game().lay(["R1 R2", "R3 R4", "R5 R6"], "R9").play(0, "R1", { uno });
  it("forgotten: anyone may catch it for two cards, once", () => {
    const game = down();
    expect(game.view(2).uno).toEqual({ seat: 0, called: false });
    fails(() => game.do(0, { type: "CATCH" }), "Too late");
    game.do(2, { type: "CATCH" });
    expect(game.s.hands[0]).toHaveLength(3);
    expect(game.s.turn).toBe(1);
    fails(() => game.do(1, { type: "CATCH" }), "Too late");
  });
  it("called with the card or just after: safe", () => {
    fails(() => down(true).do(1, { type: "CATCH" }), "Too late");
    fails(() => down().do(0, { type: "UNO" }).do(1, { type: "CATCH" }), "Too late");
    fails(() => down().do(1, { type: "UNO" }), "You can't do that right now.");
  });
  it("too late once the next player has acted", () => {
    fails(() => down().play(1, "R3", { uno: true }).do(2, { type: "CATCH" }), "Too late");
    fails(() => down().do(1, { type: "DRAW" }).do(2, { type: "CATCH" }), "Too late");
  });
});

describe("ending and scoring", () => {
  it("one round: whoever is out first wins everyone's points", () => {
    const game = new Game().lay(["R1", "R3 W", "GS B7"], "R9").play(0, "R1");
    expect(game.last.result).toEqual({ reason: "OUT", winners: [0] });
    expect(game.last.scores).toEqual({ 0: 80, 1: 0, 2: 0 });
    expect(game.view(1).lastRound).toEqual({ winner: 0, points: 80, left: { 0: 0, 1: 53, 2: 27 } });
    fails(() => game.do(1, { type: "NEXT_ROUND" }), "You can't do that right now.");
  });
  it("a last Draw Two is drawn before counting", () => {
    const game = new Game().lay(["RD", "R3", "B7"], "R9").play(0, "RD");
    expect(game.last.scores).toEqual({ 0: 3 + 1 + 2 + 7, 1: 0, 2: 0 });
  });
  it("a last Wild Draw Four is answered before counting", () => {
    const game = new Game().lay(["W4", "R3", "B7"], "R9").play(0, "W4", { color: "R" });
    expect(game.last.result).toBeNull();
    game.do(1, { type: "ACCEPT" });
    expect(game.last.scores![0]).toBe(3 + 1 + 2 + 3 + 4 + 7);
    expect(game.last.result?.winners).toEqual([0]);
  });
  it("first to 500: rounds go on, the deal moves, and points add up", () => {
    const game = new Game(3, { goal: "POINTS" }).lay(["R1", "W W W", "W W"], "R9");
    const { dealer } = game.s;
    game.play(0, "R1");
    expect(game.last).toMatchObject({ result: null, turnSeats: [0, 1, 2], scores: { 0: 250 } });
    game.do(2, { type: "NEXT_ROUND" });
    expect(game.s).toMatchObject({ round: 2, dealer: (dealer + 1) % 3 });
    fails(() => game.do(2, { type: "NEXT_ROUND" }), "You can't do that right now.");
    game.lay(["R1", "W W W", "W W"], "R9").play(0, "R1");
    expect(game.last).toMatchObject({ result: { reason: "POINTS", winners: [0] }, scores: { 0: 500 } });
  });
});

describe("house rules", () => {
  it("stacking passes a growing Draw Two along", () => {
    const game = new Game(3, { stack: true }).lay(["RD R1", "GD R1", "R1 R2"], "R9").play(0, "RD");
    expect(game.view(1)).toMatchObject({ pending: 2, playable: ["GD"] });
    fails(() => game.play(1, "R1"), "You can't play that card.");
    game.play(1, "GD", { uno: true });
    expect(game.view(2).pending).toBe(4);
    game.do(2, { type: "DRAW" });
    expect(game.s.hands[2]).toHaveLength(6);
    expect(game.s).toMatchObject({ turn: 0, pending: 0 });
  });
  it("draw until playable", () => {
    const game = new Game(3, { drawUntil: true }).lay(["B1", "R1", "R1"], "R9", "G1 G2 B3 R4 R5").do(0, { type: "DRAW" });
    expect(game.s.hands[0]).toHaveLength(5);
    expect(game.view(0)).toMatchObject({ phase: "DREW", drawn: "R4" });
  });
  it("jump-in needs the identical card and moves the turn", () => {
    const lay = (jumpIn: boolean) => new Game(4, { jumpIn }).lay(["B1", "R1", "R9 G9 B1", "R1"], "R9");
    fails(() => lay(false).play(2, "R9"), "It isn't your turn.");
    fails(() => lay(true).play(2, "G9"), "It isn't your turn.");
    expect(lay(true).view(2).playable).toEqual(["R9"]);
    expect(lay(true).play(2, "R9").s.turn).toBe(3);
  });
  it("a seven swaps two hands and a zero passes them all along", () => {
    const seven = new Game(3, { sevenZero: true }).lay(["R7 R1", "B1 B2", "G1 G2 G3"], "R9");
    fails(() => seven.play(0, "R7"), "Choose whose hand to take.");
    fails(() => seven.play(0, "R7", { swap: 0 }), "Choose whose hand to take.");
    seven.play(0, "R7", { swap: 2 });
    expect([0, 1, 2].map((seat) => seven.hand(seat))).toEqual(["G1 G2 G3", "B1 B2", "R1"]);
    const zero = new Game(3, { sevenZero: true }).lay(["R0 R1", "B1 B2", "G1 G2 G3"], "R9").play(0, "R0");
    expect([0, 1, 2].map((seat) => zero.hand(seat))).toEqual(["G1 G2 G3", "R1", "B1 B2"]);
  });
  it("a last seven or zero just wins", () => {
    expect(new Game(3, { sevenZero: true }).lay(["R7", "B1", "G1"], "R9").play(0, "R7").last.result?.winners).toEqual([0]);
  });
});

describe("time, absence and leaving", () => {
  it("has no deadline without a timer, and one per turn with it", () => {
    expect(new Game().last.deadlineAt).toBeNull();
    const game = new Game(3, { timer: 30 }).lay(["R1 R2", "R3 R4", "R5 R6"], "R9");
    game.now += 10_000;
    expect(game.play(0, "R1").last.deadlineAt?.getTime()).toBe(game.now + 30_000);
    const { deadlineAt } = game.last;
    game.now += 5_000;
    // Catching someone buys the player to move no extra time.
    expect(game.do(2, { type: "CATCH" }).last.deadlineAt).toEqual(deadlineAt);
  });
  it("a missed turn draws one and passes; three in a row make a player removable", () => {
    const game = new Game(2, { timer: 30 }).lay(["R1", "R2 R3 R4 R5"], "R9", "R1 R2 R3 R4 R5 R6").timeout();
    expect(game.s.hands[0]).toHaveLength(2);
    expect(game.s.turn).toBe(1);
    game.play(1, "R2").timeout().play(1, "R3");
    expect(unoEngine.mayRemove!(game.s, 0)).toBe(false);
    game.timeout();
    expect(game.view(1).removable).toEqual([0]);
    expect(unoEngine.mayRemove!(game.s, 0)).toBe(true);
  });
  it("acting again clears the missed turns", () => {
    const game = new Game(2, { timer: 30 }).lay(["R1 R2 R3", "R2 R3 R4 R5"], "R9").timeout().play(1, "R2").play(0, "R1");
    expect(game.s.missed[0]).toBe(0);
  });
  it("running out of time takes the Draw Four, keeps a drawn card, and picks a color", () => {
    const four = new Game().lay(["W4 B1", "R1", "R1"], "R5").play(0, "W4", { color: "B" }).timeout();
    expect(four.s.hands[1]).toHaveLength(5);
    const drew = new Game().lay(["B1", "R1", "R1"], "R5", "R7").do(0, { type: "DRAW" }).timeout();
    expect(drew.hand(0)).toBe("R7 B1");
    const wild = new Game().lay(["B1", "R1", "R1"], "R5");
    Object.assign(wild.s, { phase: "COLOR", color: null });
    expect(wild.timeout().s.color).toMatch(/[RYGB]/);
    expect(wild.s.turn).toBe(1);
  });
  it("a leaver's cards go back into the draw pile and play goes on", () => {
    const game = new Game().lay(["R1 R2", "R3", "R4"], "R9", "G1").leave(0);
    expect([...game.s.draw].sort()).toEqual(["G1", "R1", "R2"]);
    expect(game.s).toMatchObject({ turn: 1, order: [1, 2] });
    expect(game.view(0)).toMatchObject({ hand: null, playable: [] });
    fails(() => game.do(0, { type: "DRAW" }), "You are no longer in this game.");
    expect(game.leave(0).last).toMatchObject({ log: [], result: null });
    expect(game.leave(2).last.result).toEqual({ reason: "LEFT", winners: [1] });
  });
  it("leaving in the middle of a Wild Draw Four does not block the game", () => {
    const four = () => new Game().lay(["W4 B1", "R1", "R1"], "R5").play(0, "W4", { color: "B" });
    expect(four().leave(0).s).toMatchObject({ phase: "PLAY", turn: 1, four: null });
    expect(four().leave(1).s).toMatchObject({ phase: "PLAY", turn: 2, four: null });
    const last = new Game().lay(["W4", "R1", "R1"], "R5").play(0, "W4", { color: "B" }).leave(1);
    expect(last.last.result).toEqual({ reason: "OUT", winners: [0] });
  });
});

describe("whole games", () => {
  const pick = <T,>(items: readonly T[]) => items[randomInt(items.length)];
  /** Something the viewer's own screen says they may do. */
  function choose(view: UnoView, seat: number): UnoMove {
    const others = view.order.filter((other) => other !== seat);
    if (view.phase === "ROUND_OVER") return { type: "NEXT_ROUND" };
    if (view.phase === "COLOR") return { type: "COLOR", color: pick(["R", "Y", "G", "B"] as const) };
    if (view.phase === "DRAW_FOUR") return { type: pick(["ACCEPT", "CHALLENGE"] as const) };
    if (!view.playable.length) return { type: view.phase === "DREW" ? "PASS" : "DRAW" };
    return { type: "PLAY", card: pick(view.playable), color: pick(["R", "Y", "G", "B"] as const), swap: pick(others), uno: randomInt(2) === 0 };
  }
  /** Every card the viewer must not know, replaced by another. */
  function disguise(state: UnoState, seat: number | null): UnoState {
    const other = structuredClone(state);
    const scramble = (cards: Card[]) => cards.map(() => pick(fullDeck()));
    for (const holder of state.order) if (holder !== seat) other.hands[holder] = scramble(other.hands[holder]);
    other.draw = scramble(other.draw);
    if (state.turn !== seat) other.drawn = other.drawn && pick(fullDeck());
    if (other.four) other.four.legal = !other.four.legal;
    if (other.reveal?.to !== seat) other.reveal = other.reveal && { ...other.reveal, cards: ["R1"] };
    return other;
  }

  it.each([
    [2, {}],
    [10, {}],
    [4, { stack: true, drawUntil: true, jumpIn: true, sevenZero: true }],
    [3, { goal: "POINTS" as const, timer: 30 as const }],
  ])("%i players with %o: ends, keeps all 108 cards, and shows nobody a hidden one", (players, settings) => {
    const games = "goal" in settings ? 1 : 3;
    for (let n = 0; n < games; n++) {
      const game = new Game(players, settings);
      let moves = 0;
      while (!game.last.result) {
        if (++moves > 6000) throw new Error("This game never ends");
        const seat = game.s.phase === "ROUND_OVER" ? pick(game.s.order) : game.s.turn;
        if (randomInt(40) === 0) game.timeout();
        else game.do(seat, choose(game.view(seat), seat));
        const { hands, draw, discard } = game.s;
        const all = [...Object.values(hands).flat(), ...draw, ...discard].sort();
        expect(all.join()).toBe(fullDeck().sort().join());
        if (moves % 5 === 0)
          for (const viewer of [...game.s.order, null])
            expect(unoEngine.view(disguise(game.s, viewer), viewer, new Date(T0))).toEqual(game.view(viewer));
      }
      expect(game.last.scores![game.last.result.winners[0]]).toBeGreaterThanOrEqual(game.s.settings.goal === "POINTS" ? 500 : 0);
    }
  }, 20_000);
});

it("reads settings and moves strictly", () => {
  expect(unoEngine.parseSettings({ timer: 45, stack: "yes", goal: "POINTS", extra: 1 })).toEqual({
    goal: "POINTS", timer: 0, stack: false, drawUntil: false, jumpIn: false, sevenZero: false,
  });
  for (const bad of [null, {}, { type: "PLAY", card: "R10" }, { type: "PLAY", card: "W", color: "P" }, { type: "PEEK" }])
    fails(() => unoEngine.parseMove(bad), "That move isn't allowed.");
});
