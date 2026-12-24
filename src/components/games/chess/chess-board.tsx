"use client";

import { useRef, useState, type CSSProperties } from "react";

import { CaptureBurst } from "@/components/games/chess/effects";
import { ChessPiece } from "@/components/games/chess/piece";
import {
  BOARD_COLORS,
  KING_ROCK_BOX,
  KING_RUBBLE,
  RUBBLE_COLORS,
  PIECE_NAMES,
  PROMOTIONS,
  isDark,
  squareIndex,
  squareName,
  type Board,
  type Capture,
  type Piece,
  type Side,
} from "@/lib/games/chess";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const DRAG_START_PX = 6;
type Drag = { from: string; x: number; y: number };

/**
 * The board. Tap a piece and then a square, drag it, or use the arrow keys
 * and Enter. It only offers the moves the server listed as legal.
 */
export function ChessBoard({
  board,
  bottom,
  legal,
  lastMove,
  checked,
  checkmated,
  captured = null,
  onMove,
}: {
  board: Board;
  /** The side shown at the bottom. */
  bottom: Side;
  legal: readonly string[];
  lastMove: string | null;
  /** The square of a king in check. */
  checked: string | null;
  /** The square of a king checkmated on the latest move, which then bursts. */
  checkmated: string | null;
  /** The piece just taken, for its effect, and the move that took it. */
  captured?: (Capture & { ply: number }) | null;
  onMove: (uci: string) => void;
}) {
  const t = useT();
  const grid = useRef<HTMLDivElement>(null);
  const start = useRef<{ from: string; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [focus, setFocus] = useState("e2");
  const [promoting, setPromoting] = useState<string | null>(null);

  const order = Array.from({ length: 64 }, (_, index) => (bottom === "w" ? index : 63 - index));
  const from = drag?.from ?? selected;
  const targets = new Set(from ? legal.filter((move) => move.startsWith(from)).map((move) => move.slice(2, 4)) : []);
  const movable = new Set(legal.map((move) => move.slice(0, 2)));

  const attempt = (origin: string, to: string) => {
    const moves = legal.filter((move) => move.startsWith(origin + to));
    if (!moves.length) return false;
    setSelected(null);
    if (moves.length > 1) setPromoting(origin + to);
    else onMove(moves[0]);
    return true;
  };
  const press = (name: string) => {
    if (selected && attempt(selected, name)) return;
    setSelected(movable.has(name) && name !== selected ? name : null);
  };
  const squareAt = (x: number, y: number): string | null => {
    const box = grid.current?.getBoundingClientRect();
    if (!box) return null;
    const [column, row] = [Math.floor(((x - box.left) / box.width) * 8), Math.floor(((y - box.top) / box.height) * 8)];
    return column < 0 || column > 7 || row < 0 || row > 7 ? null : squareName(order[row * 8 + column]);
  };
  const place = (event: React.PointerEvent, origin: string): Drag => {
    const box = grid.current!.getBoundingClientRect();
    return { from: origin, x: ((event.clientX - box.left) / box.width) * 100, y: ((event.clientY - box.top) / box.height) * 100 };
  };
  const stop = () => {
    start.current = null;
    setDrag(null);
  };
  const dragged = drag ? board[squareIndex(drag.from)] : null;
  const side = legal.length && board[squareIndex(legal[0].slice(0, 2))]?.side;

  return (
    <div className="relative aspect-square w-full select-none">
      <div
        ref={grid}
        role="group"
        aria-label={t("Chessboard")}
        className="grid h-full w-full grid-cols-8 grid-rows-8 overflow-hidden rounded-xl ring-1 ring-black/20"
        onPointerDown={(event) => {
          const name = squareAt(event.clientX, event.clientY);
          if (event.button === 0 && name && movable.has(name)) start.current = { from: name, x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          const origin = start.current;
          if (!origin) return;
          if (!drag) {
            if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < DRAG_START_PX) return;
            // Taking the pointer only now keeps plain taps as clicks.
            event.currentTarget.setPointerCapture(event.pointerId);
            setSelected(null);
          }
          setDrag(place(event, origin.from));
        }}
        onPointerUp={(event) => {
          if (drag) {
            const to = squareAt(event.clientX, event.clientY);
            if (to) attempt(drag.from, to);
          }
          stop();
        }}
        onPointerCancel={stop}
        onKeyDown={(event) => {
          if (event.key === "Escape") return setSelected(null);
          const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
          if (!step) return;
          event.preventDefault();
          const at = order.findIndex((index) => squareName(index) === focus);
          const [column, row] = [(at % 8) + step[0], Math.floor(at / 8) + step[1]];
          if (column < 0 || column > 7 || row < 0 || row > 7) return;
          const next = squareName(order[row * 8 + column]);
          setFocus(next);
          grid.current?.querySelector<HTMLButtonElement>(`[data-square="${next}"]`)?.focus();
        }}
      >
        {order.map((index, at) => {
          const name = squareName(index);
          const piece = board[index];
          const dark = isDark(index);
          const target = targets.has(name);
          const last = lastMove?.slice(0, 2) === name || lastMove?.slice(2, 4) === name;
          const mate = piece?.kind === "k" && name === checkmated;
          const lands = captured && lastMove?.slice(2, 4) === name;
          const check = piece?.kind === "k" && name === checked && !mate;
          const words = [
            name,
            piece ? t(PIECE_NAMES[piece.side][piece.kind]) : t("empty"),
            name === checked ? t("in check") : "",
            target ? t("you can move here") : "",
          ];
          return (
            <button
              key={name}
              type="button"
              data-square={name}
              tabIndex={name === focus ? 0 : -1}
              aria-label={words.filter(Boolean).join(", ")}
              aria-pressed={name === selected}
              onFocus={() => setFocus(name)}
              onClick={() => press(name)}
              style={{ background: dark ? BOARD_COLORS.dark : BOARD_COLORS.light, color: dark ? BOARD_COLORS.darkText : BOARD_COLORS.lightText }}
              className={cn(
                "relative flex items-center justify-center outline-none focus-visible:z-10 focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[#2f5fbd]",
                movable.has(name) ? "touch-none cursor-grab" : "touch-manipulation",
                target && "cursor-pointer",
                (mate || captured?.square === name) && "z-20",
              )}
            >
              {last ? <span className="absolute inset-0 bg-[#e7b65a]/60" aria-hidden /> : null}
              {name === from ? <span className="absolute inset-0 border-[3px] border-[#1f2b3d] bg-[#e7b65a]/50" aria-hidden /> : null}
              {name === checked ? <span className={cn("absolute inset-0 border-4 border-[#b3261e] bg-[#b3261e]/35", mate && "chess-mate-mark")} aria-hidden /> : null}
              {at % 8 === 0 ? <span className="absolute left-0.5 top-0 text-[10px] font-semibold sm:text-xs" aria-hidden>{name[1]}</span> : null}
              {at >= 56 ? <span className="absolute bottom-0 right-0.5 text-[10px] font-semibold sm:text-xs" aria-hidden>{name[0]}</span> : null}
              {piece ? (
                <>
                  <ChessPiece
                    key={lands ? captured.ply : "still"}
                    piece={piece}
                    className={cn(
                      "relative h-[88%] w-[88%]",
                      drag?.from === name && "opacity-30",
                      lands && "chess-lands",
                      check && "chess-king-tremble",
                      mate && "chess-king-burst",
                    )}
                  />
                  {mate ? <KingRubble piece={piece} /> : null}
                </>
              ) : null}
              {captured?.square === name ? <CaptureBurst key={`taken-${captured.ply}`} side={captured.piece.side} /> : null}
              {target ? (
                <span
                  aria-hidden
                  className={cn("absolute rounded-full", piece ? "inset-[4%] border-[5px] border-[#1f2b3d]/55" : "size-[30%] bg-[#1f2b3d]/45")}
                />
              ) : null}
            </button>
          );
        })}
      </div>
      {drag && dragged ? (
        <span
          aria-hidden
          className="pointer-events-none absolute z-20 size-[14%] -translate-x-1/2 -translate-y-1/2 drop-shadow-lg"
          style={{ left: `${drag.x}%`, top: `${drag.y}%` }}
        >
          <ChessPiece piece={dragged} className="h-full w-full" />
        </span>
      ) : null}
      {promoting && side ? (
        <div
          role="dialog"
          aria-modal
          aria-label={t("Choose a piece")}
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 rounded-xl bg-[#141c29]/80 p-3 text-white"
          onKeyDown={(event) => event.key === "Escape" && setPromoting(null)}
        >
          <p className="text-sm font-medium">{t("Your pawn becomes…")}</p>
          <div className="flex gap-2">
            {PROMOTIONS.map((kind, index) => (
              <button
                key={kind}
                type="button"
                autoFocus={index === 0}
                aria-label={t(PIECE_NAMES[side][kind])}
                className="size-16 rounded-xl bg-[#7fa8a1] p-1.5 hover:brightness-110"
                onClick={() => {
                  setPromoting(null);
                  onMove(promoting + kind);
                }}
              >
                <ChessPiece piece={{ side, kind }} className="h-full w-full" />
              </button>
            ))}
          </div>
          <button type="button" className="h-12 rounded-xl px-5 text-sm hover:bg-white/10" onClick={() => setPromoting(null)}>
            {t("Cancel")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The checkmated king's rubble: it flies out, then settles on the square. */
function KingRubble({ piece }: { piece: Piece }) {
  const { rock, dark } = RUBBLE_COLORS[piece.side];
  const half = KING_ROCK_BOX / 2;
  return (
    <span aria-hidden className="chess-rubble pointer-events-none absolute inset-0 z-10">
      {KING_RUBBLE.map((part, index) => (
        <span
          key={index}
          className="chess-shard absolute size-1/2"
          style={
            {
              left: `${(25 + part.x * 100).toFixed(1)}%`,
              top: `${(25 + part.y * 100).toFixed(1)}%`,
              // The box is half a square, so shares of the square count double.
              "--shard-x": `${(part.x * 200).toFixed(1)}%`,
              "--shard-y": `${(part.y * 200).toFixed(1)}%`,
              "--shard-turn": `${part.turn}deg`,
              "--shard-delay": `${Math.round(part.delay * 800)}ms`,
            } as CSSProperties
          }
        >
          <svg viewBox={`${-half} ${-half} ${KING_ROCK_BOX} ${KING_ROCK_BOX}`} className="block h-full w-full overflow-visible" strokeWidth={1} strokeLinejoin="round">
            <polygon points={part.rock} fill={rock} stroke={rock} />
            {part.dark.map((points) => <polygon key={points} points={points} fill={dark} stroke={dark} />)}
          </svg>
        </span>
      ))}
    </span>
  );
}
