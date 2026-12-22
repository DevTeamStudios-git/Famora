"use client";

import { useEffect, useState } from "react";

export type GameClock = {
  /** Current server time in ms (local clock corrected by the last offset). */
  now: () => number;
};

/** Seconds left until an ISO deadline, ticking ~4×/s; null without a deadline. */
export function useCountdown(deadline: string | null, clock: GameClock): { msLeft: number; seconds: number } | null {
  const [, force] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const id = window.setInterval(() => force((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  const msLeft = Math.max(0, Date.parse(deadline) - clock.now());
  return { msLeft, seconds: Math.ceil(msLeft / 1000) };
}
