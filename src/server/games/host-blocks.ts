import "server-only";

// Reading a host's block list. Kept apart from players.ts so that the pure
// table and engine code doesn't load the database client.

/** Selected with a game's host, so that every check has the list at hand. */
export const hostBlocks = { select: { blockedPlayers: { select: { memberId: true } } } } as const;

export function isBlockedBy(host: { blockedPlayers?: { memberId: string }[] } | null | undefined, memberId: string): boolean {
  return !!host?.blockedPlayers?.some((block) => block.memberId === memberId);
}
