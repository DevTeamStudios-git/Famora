"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Download, FlipVertical2, Handshake, Undo2, Volume2, VolumeX, WifiOff } from "lucide-react";

import { ChessBoard } from "@/components/games/chess/chess-board";
import { QueenStrike } from "@/components/games/chess/effects";
import { ChessPiece } from "@/components/games/chess/piece";
import { playCue, unlockAudio } from "@/components/games/live/sounds";
import { LiveAnnouncer, PlayerAvatar } from "@/components/games/live/ui";
import { useCountdown } from "@/components/games/live/use-countdown";
import { ReactionBubble, seatToken } from "@/components/games/table/seats";
import type { TableControls } from "@/components/games/table/use-table";
import { useTableSound } from "@/components/games/table/use-sound";
import { Button } from "@/components/ui/button";
import type { AvatarConfig } from "@/lib/games/avatar";
import { captureOf, describeMove, kingSquare, lead, positionsOf, squareName, timeControl, timeLeftText, toPgn, type ChessMove, type ChessView, type Position, type Side } from "@/lib/games/chess";
import { chessCue } from "@/lib/games/table";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const LOW_TIME_MS = 20_000;

export function ChessGame({ table }: { table: TableControls }) {
  return table.view.board ? <Loaded table={table} chess={table.view.board as ChessView} /> : null;
}

function Loaded({ table, chess }: { table: TableControls; chess: ChessView }) {
  const t = useT();
  const { view, play, busy } = table;
  const mine: Side | null = view.role !== "PLAYER" || view.seat === null ? null : view.seat === chess.white ? "w" : "b";
  const [flipped, setFlipped] = useState(false);
  /** The move being looked at, or null for the game as it stands. */
  const [ply, setPly] = useState<number | null>(null);
  /** Shown at once, while the server checks it. */
  const [sent, setSent] = useState<{ uci: string; at: number } | null>(null);
  const [sound, setSound] = useTableSound();
  const list = useRef<HTMLOListElement>(null);

  const waiting = sent && sent.at === chess.moves.length ? sent.uci : null;
  const moves = useMemo(() => (waiting ? [...chess.moves, waiting] : chess.moves), [chess.moves, waiting]);
  const positions = useMemo(() => positionsOf(moves), [moves]);
  const shown = ply !== null && ply < moves.length ? ply : moves.length;
  const live = shown === moves.length;
  const position = positions[shown];
  const toMove: Side = chess.moves.length % 2 ? "b" : "w";
  const active = view.status === "ACTIVE";
  const lastSan = chess.san[shown - 1] ?? "";
  const checkedKing = squareName(kingSquare(position.board, shown % 2 ? "b" : "w"));
  const checked = /[+#]$/.test(lastSan) ? checkedKing : null;
  const checkmated =
    live && view.status === "FINISHED" && view.result?.reason === "CHECKMATE" ? checkedKing : null;
  const bottom: Side = (mine === "b") !== flipped ? "b" : "w";
  const top: Side = bottom === "w" ? "b" : "w";

  // Only a move made while this screen is open gets a capture effect, never
  // one that was already there or that someone is looking back at.
  const [seen, setSeen] = useState(moves.length);
  if (moves.length < seen) setSeen(moves.length);
  const taken = live && shown > seen ? captureOf(positions[shown - 1], moves[shown - 1]) : null;
  const captured = taken && { ...taken, ply: shown };
  const strike = captured?.piece.kind === "q" && mine !== null && captured.piece.side !== mine;
  const look = (to: number | null) => {
    setSeen(moves.length);
    setPly(to);
  };

  // A sound for each new move, and a short buzz when it becomes your turn.
  const count = chess.moves.length;
  const heard = useRef(count);
  useEffect(() => {
    if (count > heard.current) {
      const san = chess.san[count - 1];
      const queen = captureOf(positions[count - 1], chess.moves[count - 1])?.piece;
      playCue(chessCue(san, queen?.kind === "q" && mine !== null && queen.side !== mine), sound);
      if (active && mine === toMove) navigator.vibrate?.(30);
    }
    heard.current = count;
  }, [count, chess.san, chess.moves, positions, sound, active, mine, toMove]);
  useEffect(() => {
    // Scroll the list only, never the page.
    const row = list.current?.querySelector<HTMLElement>("[aria-current]");
    if (row && list.current) list.current.scrollTop = row.offsetTop - list.current.clientHeight / 2;
  }, [shown]);

  const send = (move: ChessMove) => void play(move);
  const move = async (uci: string) => {
    unlockAudio();
    setSent({ uci, at: count });
    await play({ type: "MOVE", uci } satisfies ChessMove);
    setSent(null);
  };

  const nameOf = (side: Side) => view.seats.find((seat) => seat.seat === (side === "w" ? chess.white : chess.black))?.name ?? "";
  const download = () => {
    const winners = view.result?.winners ?? [];
    const result = !view.result ? "*" : winners.includes(chess.white) ? "1-0" : winners.includes(chess.black) ? "0-1" : "1/2-1/2";
    const pgn = toPgn({ white: nameOf("w"), black: nameOf("b"), startedAt: chess.startedAt, san: chess.san, result });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([pgn], { type: "application/x-chess-pgn" }));
    link.download = `famora-chess-${chess.startedAt.slice(0, 10)}.pgn`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const status = !active
    ? null
    : !live
      ? t("Looking at an earlier move")
      : [
          mine === toMove && !waiting ? t("Your turn") : toMove === "w" ? t("White to move") : t("Black to move"),
          checked && !waiting ? t("Check!") : "",
        ]
          .filter(Boolean)
          .join(" · ");
  const offer = active ? chess.offer : null;
  const said = count ? describeMove(positions[count - 1], chess.moves[count - 1], chess.san[count - 1], t) : "";
  const strip = (side: Side) => <PlayerStrip table={table} chess={chess} side={side} position={position} />;
  const tool = "size-12 rounded-xl";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,min(100%,calc(100dvh-250px)))_minmax(260px,1fr)] lg:items-start">
      <LiveAnnouncer message={said} />
      {strike ? <QueenStrike key={captured.ply} square={captured.square} /> : null}
      <div className="mx-auto w-full max-w-[640px] space-y-2 lg:max-w-none">
        {strip(top)}
        <ChessBoard
          board={position.board}
          bottom={bottom}
          legal={active && live && !waiting && !busy ? chess.legal : []}
          lastMove={shown ? moves[shown - 1] : null}
          checked={checked}
          checkmated={checkmated}
          captured={captured}
          onMove={(uci) => void move(uci)}
        />
        {strip(bottom)}
      </div>

      <div className="space-y-3">
        {status ? <p className="text-[15px] font-medium">{status}</p> : null}
        {offer && offer.seat !== view.seat ? (
          <div role="status" className="space-y-3 rounded-2xl border border-[var(--play-amber)]/40 bg-[var(--play-amber-soft)] p-4">
            <p className="text-[15px]">
              {offer.kind === "DRAW"
                ? t("{name} offers a draw.", { name: seatName(table, offer.seat) })
                : t("{name} asks to take back a move.", { name: seatName(table, offer.seat) })}
            </p>
            {mine ? (
              <div className="flex gap-2">
                <Button className="h-12 flex-1 rounded-xl" disabled={busy} onClick={() => send({ type: "ANSWER", accept: true })}>{t("Accept")}</Button>
                <Button variant="outline" className="h-12 flex-1 rounded-xl" disabled={busy} onClick={() => send({ type: "ANSWER", accept: false })}>{t("Decline")}</Button>
              </div>
            ) : null}
          </div>
        ) : offer ? (
          <p role="status" className="rounded-2xl bg-muted px-4 py-3 text-sm">
            {offer.kind === "DRAW" ? t("You offered a draw. Waiting for an answer.") : t("You asked to take back a move. Waiting for an answer.")}
          </p>
        ) : null}
        {mine && active ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-12 rounded-xl" disabled={busy || !chess.can.draw} onClick={() => send({ type: "OFFER", kind: "DRAW" })}>
              <Handshake aria-hidden /> {t("Offer a draw")}
            </Button>
            {chess.settings.takebacks ? (
              <Button variant="outline" className="h-12 rounded-xl" disabled={busy || !chess.can.takeback} onClick={() => send({ type: "OFFER", kind: "TAKEBACK" })}>
                <Undo2 aria-hidden /> {t("Take back")}
              </Button>
            ) : null}
          </div>
        ) : null}

        <section aria-label={t("Moves")} className="rounded-2xl border border-border bg-card">
          <ol ref={list} className="relative grid max-h-52 grid-cols-[2.75rem_1fr_1fr] overflow-y-auto p-2 text-[15px] lg:max-h-80">
            {moves.length ? null : <li className="col-span-3 px-2 py-3 text-sm text-muted-foreground">{t("No moves yet.")}</li>}
            {moves.map((uci, index) => (
              <li key={index} className="contents">
                {index % 2 ? null : <span className="flex h-12 items-center px-2 text-muted-foreground tabular-nums" aria-hidden>{index / 2 + 1}.</span>}
                <button
                  type="button"
                  aria-current={index === shown - 1 ? "step" : undefined}
                  aria-label={describeMove(positions[index], uci, chess.san[index] ?? "", t)}
                  onClick={() => look(index + 1 === moves.length ? null : index + 1)}
                  className={cn("h-12 rounded-lg px-2 text-left hover:bg-muted", index === shown - 1 && "bg-[var(--play-teal-soft)] font-semibold")}
                >
                  {chess.san[index] ?? "…"}
                </button>
              </li>
            ))}
          </ol>
          <div className="flex justify-between border-t border-border p-1">
            <Button variant="ghost" className={tool} aria-label={t("First position")} disabled={!shown} onClick={() => look(0)}><ChevronFirst aria-hidden /></Button>
            <Button variant="ghost" className={tool} aria-label={t("Previous move")} disabled={!shown} onClick={() => look(shown - 1)}><ChevronLeft aria-hidden /></Button>
            <Button variant="ghost" className={tool} aria-label={t("Next move")} disabled={live} onClick={() => look(shown + 1)}><ChevronRight aria-hidden /></Button>
            <Button variant="ghost" className={tool} aria-label={t("Latest position")} disabled={live} onClick={() => look(null)}><ChevronLast aria-hidden /></Button>
          </div>
        </section>
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" className="h-12 rounded-xl" onClick={() => setFlipped(!flipped)}><FlipVertical2 aria-hidden /> {t("Flip board")}</Button>
          <Button
            variant="ghost"
            className="h-12 rounded-xl"
            aria-pressed={sound}
            onClick={() => {
              unlockAudio();
              setSound(!sound);
            }}
          >
            {sound ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />} {sound ? t("Sound on") : t("Sound off")}
          </Button>
          <Button variant="ghost" className="h-12 rounded-xl" disabled={!count} onClick={download}><Download aria-hidden /> {t("Export PGN")}</Button>
        </div>
      </div>
    </div>
  );
}

const seatName = (table: TableControls, seat: number) => table.view.seats.find((other) => other.seat === seat)?.name ?? "";

function PlayerStrip({ table, chess, side, position }: { table: TableControls; chess: ChessView; side: Side; position: Position }) {
  const t = useT();
  const { view, clock } = table;
  const seat = view.seats.find((other) => other.seat === (side === "w" ? chess.white : chess.black));
  const running = view.status === "ACTIVE" && (chess.moves.length % 2 ? "b" : "w") === side;
  const countdown = useCountdown(running ? view.deadlineAt : null, clock);
  const left = running && countdown ? countdown.msLeft : chess.clock ? chess.clock[side] : null;
  const low = running && left !== null && left < LOW_TIME_MS && timeControl(chess.settings.time).perMove === null;
  const ahead = lead(position.board, side);
  if (!seat) return null;
  return (
    <div className="flex min-h-12 items-center gap-2.5">
      <PlayerAvatar token={seatToken(seat.seat)} avatar={seat.avatar as AvatarConfig | null} imageUrl={seat.imageUrl} name={seat.name} size={36} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[15px] font-medium">
          <span className="truncate">{seat.name}</span>
          {seat.isYou ? <span className="shrink-0 text-[13px] font-normal text-muted-foreground">{t("(you)")}</span> : null}
          <span className="sr-only">{side === "w" ? t("White") : t("Black")}</span>
          {!seat.connected && view.status === "ACTIVE" ? <WifiOff className="size-3.5 shrink-0 text-muted-foreground" aria-label={t("Away")} /> : null}
        </p>
        <div className="flex h-5 items-center">
          {position.taken[side].map((kind, index) => (
            <ChessPiece key={index} piece={{ side: side === "w" ? "b" : "w", kind }} className={cn("size-5", index && "-ml-2")} />
          ))}
          {ahead > 0 ? <span className="ml-1 text-[13px] text-muted-foreground">+{ahead}</span> : null}
        </div>
      </div>
      {seat.reaction ? <ReactionBubble key={seat.reaction.at} reaction={seat.reaction} now={clock.now} /> : null}
      {left !== null ? (
        <span
          role="timer"
          className={cn(
            "shrink-0 rounded-xl px-3 py-1.5 text-lg font-semibold tabular-nums",
            running ? "bg-[var(--play-teal)] text-white dark:text-[#141c29]" : "bg-muted text-muted-foreground",
            low && "bg-[var(--play-coral)]",
          )}
        >
          {timeLeftText(left, t)}
        </span>
      ) : null}
    </div>
  );
}
