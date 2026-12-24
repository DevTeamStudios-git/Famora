"use client";

import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { BOLT, BOLT_SPARKS, CAPTURE_CHIPS, PIECE_COLORS, type Side } from "@/lib/games/chess";

/** A ring and a few chips in the colour of the piece just taken. */
export function CaptureBurst({ side }: { side: Side }) {
  const colors = PIECE_COLORS[side];
  return (
    <span aria-hidden data-effect="capture" className="chess-effect pointer-events-none absolute inset-0 z-20">
      <span className="chess-capture-ring absolute inset-0 rounded-full border-[3px]" style={{ borderColor: colors.shade }} />
      {CAPTURE_CHIPS.map((chip, index) => (
        <span
          key={index}
          className="chess-chip absolute rounded-[28%]"
          style={
            {
              width: `${chip.size * 100}%`,
              height: `${chip.size * 100}%`,
              left: `${50 - chip.size * 50}%`,
              top: `${50 - chip.size * 50}%`,
              background: chip.light ? colors.base : colors.shade,
              // A chip's own size is the base of its shares.
              "--chip-x": `${Math.round((chip.x / chip.size) * 100)}%`,
              "--chip-y": `${Math.round((chip.y / chip.size) * 100)}%`,
              "--chip-turn": `${chip.turn}deg`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

/** Lightning down the whole screen, through the square where a queen was taken. */
export function QueenStrike({ square }: { square: string }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = document.querySelector(`[data-square="${square}"]`)?.getBoundingClientRect();
    if (!box || !root.current) return;
    root.current.style.setProperty("--strike-x", `${box.left + box.width / 2}px`);
    root.current.style.setProperty("--strike-y", `${box.top + box.height / 2}px`);
    root.current.style.setProperty("--strike-cell", `${box.width}px`);
  }, [square]);
  return createPortal(
    <div ref={root} aria-hidden data-effect="strike" className="chess-effect chess-strike">
      <span className="chess-strike-flash" />
      <svg className="chess-bolt chess-bolt-above" viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points={BOLT.above} fill={BOLT.color} />
      </svg>
      <svg className="chess-bolt chess-bolt-below" viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points={BOLT.below} fill={BOLT.color} />
      </svg>
      {BOLT_SPARKS.map((spark, index) => (
        <svg
          key={index}
          className="chess-spark"
          viewBox="0 0 100 100"
          style={{ "--spark-x": spark.x, "--spark-y": spark.y, "--spark-size": spark.size, "--spark-turn": `${spark.turn}deg` } as CSSProperties}
        >
          <polygon points={BOLT.spark} fill={BOLT.color} stroke={BOLT.edge} strokeWidth={6} strokeLinejoin="round" />
        </svg>
      ))}
    </div>,
    document.body,
  );
}
