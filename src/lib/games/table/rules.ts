// Lobby rules as plain functions, so the server and both apps agree.
import { AWAY_AFTER_MS, HOST_GONE_AFTER_MS, SEAT_LIMITS, type TableGame } from "./limits";
import type { StartBlock } from "./views";

export type LobbySeat = { memberId: string; seat: number; ready: boolean; lastSeenAt: Date };

/** Why the game cannot start yet, or null. The host is always ready. */
export function startBlock(game: TableGame, seats: readonly LobbySeat[], hostMemberId: string | null): StartBlock {
  if (seats.length < SEAT_LIMITS[game].min) return "NEED_PLAYERS";
  if (seats.some((seat) => !seat.ready && seat.memberId !== hostMemberId)) return "NOT_READY";
  return null;
}

/** The lowest empty seat, or null when the table is full. */
export function freeSeat(seats: readonly { seat: number }[], maxSeats: number): number | null {
  for (let seat = 0; seat < maxSeats; seat++) if (!seats.some((taken) => taken.seat === seat)) return seat;
  return null;
}

export function isConnected(lastSeenAt: Date, now: Date): boolean {
  return now.getTime() - lastSeenAt.getTime() <= AWAY_AFTER_MS;
}

/** Who hosts next: the first player with the table open, else the first one. */
export function nextHost(seats: readonly LobbySeat[], leaving: string | null, now: Date): string | null {
  const others = [...seats].filter((seat) => seat.memberId !== leaving).sort((a, b) => a.seat - b.seat);
  return (others.find((seat) => isConnected(seat.lastSeenAt, now)) ?? others[0])?.memberId ?? null;
}

/** True once the host has been away from the lobby long enough to be replaced. */
export function hostIsGone(seats: readonly LobbySeat[], hostMemberId: string | null, now: Date): boolean {
  const host = seats.find((seat) => seat.memberId === hostMemberId);
  return !host || now.getTime() - host.lastSeenAt.getTime() > HOST_GONE_AFTER_MS;
}

/** Newer views win; at the same version, the later answer does. */
export function isNewerView(
  next: { stateVersion: number; serverNow: string },
  current: { stateVersion: number; serverNow: string } | null,
): boolean {
  if (!current || next.stateVersion !== current.stateVersion) return !current || next.stateVersion > current.stateVersion;
  return Date.parse(next.serverNow) >= Date.parse(current.serverNow);
}

/** Your turn first, then running games, then lobbies; otherwise as given. */
export function sortForHub<T extends { yourTurn: boolean; status: string }>(tables: readonly T[]): T[] {
  const rank = (table: T) => (table.yourTurn ? 0 : table.status === "ACTIVE" ? 1 : 2);
  return [...tables].sort((a, b) => rank(a) - rank(b));
}

/**
 * A random UUID for one move. It only has to differ from the table's other
 * moves, so the plain generator (all the Android engine has) is enough.
 */
export function newMoveId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (slot) => {
    const digit = Math.floor(Math.random() * 16);
    return (slot === "x" ? digit : (digit & 3) | 8).toString(16);
  });
}
