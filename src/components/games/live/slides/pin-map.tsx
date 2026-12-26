"use client";

// A picture with pins on it, for map pin slides. Places are fractions of the
// picture's width and height, so every screen size agrees. Used by the editor
// (mark the right spot), players (drop a pin) and the reveal.

import { useRef } from "react";

import type { MapPoint } from "@/lib/games/builder/slides";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const STEP = 0.01;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const at = (p: MapPoint) => ({ left: `${p.x * 100}%`, top: `${p.y * 100}%` });

export type MapMarker = MapPoint & {
  kind: "target" | "mine" | "other";
  /** Said aloud by screen readers. */
  label?: string;
  inside?: boolean;
};

export function PinMap({
  src,
  label,
  markers = [],
  circle,
  onPick,
  onSize,
  className,
}: {
  src: string;
  /** What the picture is, for screen readers. */
  label: string;
  markers?: MapMarker[];
  /** The area a pin must land in. */
  circle?: { target: MapPoint; radius: number };
  /** Makes the picture tappable; arrow keys move the pin too. */
  onPick?: (point: MapPoint) => void;
  /** The picture's width / height, once it has loaded. */
  onSize?: (aspect: number) => void;
  /** Sizes the picture, such as "max-h-[60vh]". */
  className?: string;
}) {
  const t = useT();
  const image = useRef<HTMLImageElement>(null);
  const current = markers.find((m) => m.kind !== "other");

  const pick = (event: React.MouseEvent) => {
    const box = image.current?.getBoundingClientRect();
    if (!onPick || !box?.width || !box.height) return;
    onPick({ x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) });
  };
  const nudge = (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? STEP * 5 : STEP;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    const centred = event.key === "Enter" || event.key === " ";
    if (!onPick || (!move && !centred)) return;
    event.preventDefault();
    const from = current ?? { x: 0.5, y: 0.5 };
    onPick({ x: clamp(from.x + (move?.[0] ?? 0)), y: clamp(from.y + (move?.[1] ?? 0)) });
  };

  return (
    // The box hugs the picture, so percentages inside it are picture places.
    <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-2xl">
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL */}
      <img
        ref={(node) => {
          image.current = node;
          if (node?.complete && node.naturalHeight) onSize?.(node.naturalWidth / node.naturalHeight);
        }}
        src={src}
        alt={onPick ? "" : label}
        draggable={false}
        onLoad={(event) => onSize?.(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
        className={cn("block h-auto w-auto max-w-full select-none", className)}
      />
      {circle ? (
        <span
          aria-hidden
          data-testid="pin-circle"
          className="pointer-events-none absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--play-green)] bg-[var(--play-green)]/20 shadow-[0_0_0_1px_white]"
          style={{ ...at(circle.target), width: `${circle.radius * 200}%` }}
        />
      ) : null}
      {onPick ? (
        <button
          type="button"
          aria-label={t("{picture}: tap to place the pin, or use the arrow keys", { picture: label })}
          onClick={(event) => {
            // A key press "clicks" at 0,0; nudge() already handled it.
            if (event.detail) pick(event);
          }}
          onKeyDown={nudge}
          className="absolute inset-0 cursor-crosshair touch-manipulation rounded-2xl focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
        />
      ) : null}
      {markers.map((marker, i) => (
        <span key={i} className="pointer-events-none absolute" style={at(marker)}>
          {marker.label ? <span className="sr-only">{marker.label}</span> : null}
          <Marker kind={marker.kind} inside={marker.inside} />
        </span>
      ))}
    </div>
  );
}

/** The point of a pin sits exactly on its place; others are small dots. */
function Marker({ kind, inside }: Pick<MapMarker, "kind" | "inside">) {
  if (kind === "other")
    return (
      <span
        aria-hidden
        className={cn(
          "absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow",
          inside ? "bg-[var(--play-green)]" : "bg-[var(--play-coral)]",
        )}
      />
    );
  return (
    <svg aria-hidden viewBox="0 0 24 32" className="absolute h-8 w-6 max-w-none -translate-x-1/2 -translate-y-full drop-shadow-md">
      <path
        d="M12 31C12 31 2 18.5 2 11.5a10 10 0 0 1 20 0C22 18.5 12 31 12 31Z"
        fill={kind === "target" ? "var(--play-green)" : "var(--play-blue)"}
        stroke="white"
        strokeWidth="2"
      />
      {kind === "target" ? (
        <path d="m7.5 11.5 3 3 6-6" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <circle cx="12" cy="11.5" r="3.5" fill="white" />
      )}
    </svg>
  );
}
