"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Hourglass, UserMinus, Volume2, VolumeX, WifiOff } from "lucide-react";

import { playCue, unlockAudio } from "@/components/games/live/sounds";
import { LiveAnnouncer, PlayerAvatar } from "@/components/games/live/ui";
import { useCountdown } from "@/components/games/live/use-countdown";
import { ReactionBubble, seatToken } from "@/components/games/table/seats";
import type { TableControls } from "@/components/games/table/use-table";
import { useTableSound } from "@/components/games/table/use-sound";
import { ColorChip, ColorShape, UnoCard } from "@/components/games/uno/card";
import type { AvatarConfig } from "@/lib/games/avatar";
import { GAME_NAMES } from "@/lib/games/game-catalog";
import type { TableSeat } from "@/lib/games/table";
import { CARD_COLORS, COLORS, COLOR_NAMES, cardName, describeUnoEvent, isWild, kindOf, type Card, type CardColor, type UnoMove, type UnoView } from "@/lib/games/uno";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { removeFromTable, skipAwayPlayer } from "@/server/actions/game-tables";

const PLAIN = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white/10 px-5 py-2 text-sm font-medium hover:bg-white/20 disabled:opacity-50";
const STRONG = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--play-coral)] px-5 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:text-[#141c29]";

/** A card waiting for a color or for someone to swap hands with. */
type Choice = { card: Card; at: number };

export function UnoGame({ table }: { table: TableControls }) {
  return table.view.board ? <Loaded table={table} uno={table.view.board as UnoView} /> : null;
}

function Loaded({ table, uno }: { table: TableControls; uno: UnoView }) {
  const t = useT();
  const { view, play, busy, act } = table;
  const { seat: me, stateVersion } = view;
  const [sound, setSound] = useTableSound();
  const [picked, setPicked] = useState<Choice | null>(null);
  /** The version at which "UNO" was pressed ahead of the card. */
  const [calledAt, setCalledAt] = useState<number | null>(null);

  const active = view.status === "ACTIVE";
  const inGame = active && uno.hand !== null;
  const myTurn = inGame && uno.turn === me && uno.phase !== "ROUND_OVER";
  const hand = uno.hand ?? [];
  const choice = picked?.at === stateVersion ? picked.card : null;
  const calling = calledAt === stateVersion;
  const seatOf = (seat: number) => view.seats.find((other) => other.seat === seat);
  const nameOf = (seat: number) => seatOf(seat)?.name ?? "";
  const word = GAME_NAMES.UNO;

  // A sound for what just happened, and a short buzz when it is your turn.
  const latest = uno.events.at(-1)?.n ?? 0;
  const heard = useRef(latest);
  useEffect(() => {
    const fresh = uno.events.filter((event) => event.n > heard.current);
    heard.current = latest;
    if (!fresh.length) return;
    const types = fresh.map((event) => event.type);
    playCue(types.includes("UNO") || types.includes("CAUGHT") ? "check" : types.includes("PLAY") ? "capture" : "move", sound);
    if (myTurn) navigator.vibrate?.(30);
  }, [latest, uno.events, sound, myTurn]);

  const send = (move: UnoMove) => {
    unlockAudio();
    setPicked(null);
    void play(move);
  };
  const canCall = inGame && ((hand.length === 2 && uno.playable.length > 0) || (hand.length === 1 && uno.uno?.seat === me && !uno.uno.called));
  const playCard = (card: Card, more: { color?: CardColor; swap?: number } = {}) => {
    const swaps = uno.settings.sevenZero && kindOf(card) === "7" && hand.length > 1;
    if ((isWild(card) && !more.color) || (swaps && more.swap === undefined)) return setPicked({ card, at: stateVersion });
    send({ type: "PLAY", card, ...more, uno: calling });
  };
  const call = () => {
    if (hand.length === 1) return send({ type: "UNO" });
    setCalledAt(calling ? null : stateVersion);
  };

  const others = inGame ? [...uno.order.slice(uno.order.indexOf(me!) + 1), ...uno.order.slice(0, uno.order.indexOf(me!))] : uno.order;
  const story = uno.events.map((event) => ({ n: event.n, text: describeUnoEvent(event, nameOf, t) }));
  const said = story.slice(-3).map((line) => line.text).join(". ");
  const catchable = inGame && uno.uno && !uno.uno.called && uno.uno.seat !== me ? uno.uno.seat : null;
  const away = active && view.isHost && !view.deadlineAt && uno.phase !== "ROUND_OVER" && uno.turn !== me && seatOf(uno.turn)?.connected === false;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
      <LiveAnnouncer message={said} />
      <section className="play-stage space-y-4 rounded-3xl p-3 sm:p-6" aria-label={word}>
        <Seats table={table} uno={uno} seats={others} />

        {active ? (
          <div className="flex items-end justify-center gap-6 sm:gap-10">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                disabled={busy || !myTurn || uno.phase !== "PLAY"}
                onClick={() => send({ type: "DRAW" })}
                aria-label={uno.pending ? t("Draw {count} cards", { count: uno.pending }) : t("Draw a card")}
                className="rounded-xl outline-offset-4 enabled:hover:-translate-y-1 enabled:motion-safe:transition-transform"
              >
                <UnoCard className="w-20 sm:w-24" />
              </button>
              <span className="flex h-9 items-center text-[13px] text-[var(--play-stage-muted)]">{t("{count} left", { count: uno.drawPile })}</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <div key={latest} role="img" aria-label={t("Top card: {card}", { card: cardName(uno.top, t) })} className="uno-land">
                <UnoCard card={uno.top} className="w-20 sm:w-24" />
              </div>
              {uno.color ? <ColorChip color={uno.color} /> : <span className="h-9" />}
            </div>
          </div>
        ) : null}

        {active ? <Prompt table={table} uno={uno} myTurn={myTurn} nameOf={nameOf} /> : <Scores table={table} uno={uno} />}

        {uno.phase === "ROUND_OVER" && active ? (
          <div className="space-y-3">
            <Scores table={table} uno={uno} />
            {inGame ? (
              <div className="text-center">
                <button type="button" className={STRONG} disabled={busy} onClick={() => send({ type: "NEXT_ROUND" })}>{t("Next round")}</button>
              </div>
            ) : null}
          </div>
        ) : null}

        {myTurn && uno.phase === "COLOR" ? <ColorPicker busy={busy} onPick={(color) => send({ type: "COLOR", color })} /> : null}
        {choice && isWild(choice) ? <ColorPicker busy={busy} onPick={(color) => playCard(choice, { color })} onCancel={() => setPicked(null)} /> : null}
        {choice && !isWild(choice) ? (
          <Panel title={t("Swap hands with")}>
            {others.map((seat) => (
              <button key={seat} type="button" className={PLAIN} disabled={busy} onClick={() => playCard(choice, { swap: seat })}>
                {nameOf(seat)} ({uno.counts[seat]})
              </button>
            ))}
            <button type="button" className={PLAIN} onClick={() => setPicked(null)}>{t("Cancel")}</button>
          </Panel>
        ) : null}
        {myTurn && uno.phase === "DRAW_FOUR" ? (
          <Panel
            title={t("{name} played a Wild Draw Four", { name: nameOf(uno.fourBy ?? -1) })}
            body={t("It is only allowed without a card of the color before it. Challenge: if they had one, they draw 4. If not, you draw 6.")}
          >
            <button type="button" className={STRONG} disabled={busy} onClick={() => send({ type: "ACCEPT" })}>{t("Draw 4")}</button>
            <button type="button" className={PLAIN} disabled={busy} onClick={() => send({ type: "CHALLENGE" })}>{t("Challenge")}</button>
          </Panel>
        ) : null}
        {uno.reveal ? (
          <Panel title={t("{name}'s cards, shown only to you", { name: nameOf(uno.reveal.seat) })}>
            {uno.reveal.cards.map((card, index) => (
              <span key={index} role="img" aria-label={cardName(card, t)}><UnoCard card={card} className="w-12" /></span>
            ))}
          </Panel>
        ) : null}
        {catchable !== null ? (
          <div className="text-center">
            <button type="button" className={STRONG} disabled={busy} onClick={() => send({ type: "CATCH" })}>
              {t("{name} forgot to call {word}: catch them!", { name: nameOf(catchable), word })}
            </button>
          </div>
        ) : null}

        {inGame && uno.phase !== "ROUND_OVER" ? (
          <div className="space-y-2">
            <div className="flex min-h-14 flex-wrap items-center justify-center gap-2">
              {myTurn && uno.phase === "PLAY" ? (
                <button type="button" className={PLAIN} disabled={busy} onClick={() => send({ type: "DRAW" })}>
                  {uno.pending ? t("Draw {count} cards", { count: uno.pending }) : t("Draw a card")}
                </button>
              ) : null}
              {myTurn && uno.drawn ? (
                <button type="button" className={PLAIN} disabled={busy} onClick={() => send({ type: "PASS" })}>{t("Keep it and pass")}</button>
              ) : null}
              <button
                type="button"
                disabled={busy || !canCall}
                aria-pressed={hand.length === 2 ? calling : undefined}
                onClick={call}
                className={cn(
                  "h-14 min-w-32 rounded-2xl border-2 px-6 text-xl font-bold tracking-wide disabled:opacity-40",
                  calling ? "border-white bg-[var(--play-coral)] text-white dark:text-[#141c29]" : "border-[var(--play-coral)] hover:bg-white/10",
                )}
              >
                {word}!
              </button>
            </div>
            {canCall && hand.length === 2 ? (
              <p className="text-center text-[13px] text-[var(--play-stage-muted)]">
                {calling ? t("Now play your card.") : t("Press {word} before you play your second-to-last card.", { word: `${word}!` })}
              </p>
            ) : null}
            <Hand hand={hand} playable={busy ? [] : uno.playable} chosen={choice} onPlay={playCard} />
          </div>
        ) : null}
      </section>

      <aside className="space-y-3">
        <section aria-label={t("What happened")} className="rounded-2xl border border-border bg-card p-4">
          <h2 className="text-[15px] font-semibold">{t("What happened")}</h2>
          <ol className="mt-2 max-h-48 space-y-1.5 overflow-y-auto text-sm lg:max-h-80">
            {[...story].reverse().map((line, index) => (
              <li key={line.n} className={index ? "text-muted-foreground" : "font-medium"}>{line.text}</li>
            ))}
          </ol>
        </section>
        {view.isHost && active ? (
          <div className="flex flex-col gap-2">
            {away ? (
              <button type="button" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-muted" disabled={busy} onClick={() => void act(() => skipAwayPlayer({ tableId: view.tableId }))}>
                <Hourglass className="size-4" aria-hidden /> {t("{name} is away: skip their turn", { name: nameOf(uno.turn) })}
              </button>
            ) : null}
            {uno.removable.filter((seat) => seat !== me).map((seat) => (
              <button key={seat} type="button" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-muted" disabled={busy} onClick={() => void act(() => removeFromTable({ tableId: view.tableId, seatId: seatOf(seat)?.id }))}>
                <UserMinus className="size-4" aria-hidden /> {t("{name} missed 3 turns: remove", { name: nameOf(seat) })}
              </button>
            ))}
          </div>
        ) : null}
        <button
          type="button"
          aria-pressed={sound}
          onClick={() => {
            unlockAudio();
            setSound(!sound);
          }}
          className="inline-flex h-12 items-center gap-2 rounded-xl px-4 text-sm font-medium hover:bg-muted"
        >
          {sound ? <Volume2 className="size-4" aria-hidden /> : <VolumeX className="size-4" aria-hidden />} {sound ? t("Sound on") : t("Sound off")}
        </button>
      </aside>
    </div>
  );
}

function Panel({ title, body, children }: { title: string; body?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="mx-auto max-w-xl space-y-3 rounded-2xl bg-black/20 p-4 text-center">
      <p className="text-[15px] font-semibold">{title}</p>
      {body ? <p className="text-sm text-[var(--play-stage-muted)]">{body}</p> : null}
      <div className="flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  );
}

function ColorPicker({ busy, onPick, onCancel }: { busy: boolean; onPick: (color: CardColor) => void; onCancel?: () => void }) {
  const t = useT();
  return (
    <Panel title={t("Choose a color")}>
      {COLORS.map((color) => (
        <button
          key={color}
          type="button"
          disabled={busy}
          onClick={() => onPick(color)}
          className="inline-flex h-14 min-w-[8.5rem] items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-semibold hover:brightness-110 disabled:opacity-50"
          style={{ background: CARD_COLORS[color].fill, color: CARD_COLORS[color].ink }}
        >
          <ColorShape color={color} /> {t(COLOR_NAMES[color])}
        </button>
      ))}
      {onCancel ? <button type="button" className={PLAIN} onClick={onCancel}>{t("Cancel")}</button> : null}
    </Panel>
  );
}

/** Whose turn it is, what they may do, and the time left. */
function Prompt({ table, uno, myTurn, nameOf }: { table: TableControls; uno: UnoView; myTurn: boolean; nameOf: (seat: number) => string }) {
  const t = useT();
  const countdown = useCountdown(table.view.deadlineAt, table.clock);
  const text =
    uno.phase === "ROUND_OVER"
      ? t("The round is over")
      : !myTurn
        ? t("{name} is playing", { name: nameOf(uno.turn) })
        : uno.phase === "DREW" && uno.drawn
          ? t("You drew {card}. Play it or keep it.", { card: cardName(uno.drawn, t) })
          : uno.pending
            ? t("Your turn: add a Draw Two or draw {count} cards", { count: uno.pending })
            : t("Your turn");
  return (
    <p className="flex flex-wrap items-center justify-center gap-3 text-center text-[17px] font-semibold">
      {text}
      {countdown ? (
        <span role="timer" className={cn("rounded-xl px-3 py-1 tabular-nums", countdown.seconds <= 10 ? "bg-[var(--play-coral)] text-white dark:text-[#141c29]" : "bg-white/10")}>
          {countdown.seconds}
        </span>
      ) : null}
    </p>
  );
}

/** The others clockwise from you, with an arrow for the way play goes. */
function Seats({ table, uno, seats }: { table: TableControls; uno: UnoView; seats: number[] }) {
  const t = useT();
  const forward = uno.direction === 1;
  const Arrow = forward ? ArrowRight : ArrowLeft;
  return (
    <div className="space-y-2">
      <ul className={cn("grid gap-2 sm:flex sm:flex-wrap sm:justify-center", seats.length > 2 ? "grid-cols-3" : seats.length === 2 ? "grid-cols-2" : "mx-auto w-fit")} aria-label={t("Players in turn order")}>
        {seats.map((number) => {
          const seat = table.view.seats.find((other) => other.seat === number);
          return seat ? <SeatChip key={number} table={table} uno={uno} seat={seat} crowded={seats.length > 3} /> : null;
        })}
      </ul>
      {table.view.status === "ACTIVE" && uno.order.length > 2 ? (
        <p className="flex items-center justify-center gap-2 text-[13px] text-[var(--play-stage-muted)]">
          {forward ? t("Play goes to the right") : t("Play goes to the left")} <Arrow className="size-4" aria-hidden />
        </p>
      ) : null}
    </div>
  );
}

function SeatChip({ table, uno, seat, crowded }: { table: TableControls; uno: UnoView; seat: TableSeat; crowded: boolean }) {
  const t = useT();
  const count = uno.counts[seat.seat] ?? 0;
  const turn = table.view.status === "ACTIVE" && uno.phase !== "ROUND_OVER" && uno.turn === seat.seat;
  const last = uno.uno?.seat === seat.seat && uno.uno.called;
  return (
    <li
      aria-current={turn || undefined}
      className={cn("flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-1.5 sm:flex-row sm:gap-2", turn ? "border-[var(--play-stage-foreground)] bg-white/15" : "border-transparent bg-white/5")}
    >
      <span className={cn("shrink-0", crowded && "hidden sm:block")}>
        <PlayerAvatar token={seatToken(seat.seat)} avatar={seat.avatar as AvatarConfig | null} imageUrl={seat.imageUrl} name={seat.name} size={36} />
      </span>
      <span className="min-w-0 max-w-full">
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 truncate text-sm font-medium sm:max-w-24">{seat.name}</span>
          {!seat.connected && table.view.status === "ACTIVE" ? <WifiOff className="size-3.5 shrink-0" aria-label={t("Away")} /> : null}
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-[var(--play-stage-muted)]">
          <UnoCard className="hidden w-3 sm:block" /> {count === 1 ? t("1 card") : t("{count} cards", { count })}
          {last ? <span className="rounded-full bg-[var(--play-coral)] px-2 text-xs font-bold text-white dark:text-[#141c29]">{GAME_NAMES.UNO}</span> : null}
        </span>
      </span>
      {seat.reaction ? <ReactionBubble key={seat.reaction.at} reaction={seat.reaction} now={table.clock.now} /> : null}
    </li>
  );
}

function Hand({ hand, playable, chosen, onPlay }: { hand: Card[]; playable: Card[]; chosen: Card | null; onPlay: (card: Card) => void }) {
  const t = useT();
  return (
    <div className="-mx-3 overflow-x-auto px-3 pb-2 pt-4 sm:-mx-6 sm:px-6" tabIndex={-1}>
      <ul className="mx-auto flex w-max" aria-label={t("Your cards")}>
        {hand.map((card, index) => {
          const can = playable.includes(card);
          return (
            <li key={index} className={cn(index && "-ml-5 sm:-ml-6")}>
              <button
                type="button"
                aria-disabled={!can}
                aria-label={can ? t("{card}, can be played", { card: cardName(card, t) }) : cardName(card, t)}
                onClick={() => can && onPlay(card)}
                className={cn(
                  "relative block rounded-xl outline-offset-2 focus-visible:z-10 motion-safe:transition-transform",
                  can ? "-translate-y-3 cursor-pointer hover:-translate-y-4" : "cursor-default brightness-75",
                  chosen === card && "ring-4 ring-white",
                )}
              >
                <UnoCard card={card} className="w-[76px] sm:w-[92px]" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** After a round or the whole game: points left in each hand and in total. */
function Scores({ table, uno }: { table: TableControls; uno: UnoView }) {
  const t = useT();
  const { lastRound } = uno;
  const seats = [...table.view.seats].sort((a, b) => b.score - a.score);
  return (
    <table className="mx-auto w-full max-w-md text-[15px]">
      <thead>
        <tr className="text-[13px] text-[var(--play-stage-muted)]">
          <th scope="col" className="py-2 text-left font-medium">{t("Player")}</th>
          {lastRound ? <th scope="col" className="px-2 py-2 text-right font-medium">{t("Left in hand")}</th> : null}
          <th scope="col" className="py-2 text-right font-medium">{t("Points")}</th>
        </tr>
      </thead>
      <tbody>
        {seats.map((seat) => (
          <tr key={seat.id} className="border-t border-white/10">
            <th scope="row" className="max-w-40 truncate py-2.5 text-left font-medium">
              {seat.name} {seat.isYou ? <span className="text-[13px] font-normal text-[var(--play-stage-muted)]">{t("(you)")}</span> : null}
            </th>
            {lastRound ? <td className="px-2 py-2.5 text-right tabular-nums text-[var(--play-stage-muted)]">{lastRound.left[seat.seat] ?? "–"}</td> : null}
            <td className="py-2.5 text-right font-semibold tabular-nums">{seat.score}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
