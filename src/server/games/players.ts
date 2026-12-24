import "server-only";

// Who may come into a host's games, and under which name.

import { hasPermission } from "@/lib/authorization/authorization";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { tKey, type BlockedPlayer } from "@/lib/games/table";
import { sameName } from "@/lib/validation/player-name";
import { GameError, NO_PERMISSION, type GameAccess } from "@/server/games/access";
import type { Tx } from "@/server/games/db";
import { isBlockedBy } from "@/server/games/host-blocks";

export const BLOCKED = tKey("This host has blocked you from their games.");
export const TAKEN_OUT = tKey("The host took you out of this game.");
const NAME_TAKEN = tKey("Someone already uses that name. Choose another one.");

/** Why someone without a place in a quiz doesn't see it. */
export function notInGame(
  session: { host?: { blockedPlayers: { memberId: string }[] }; participants: { memberId: string; removedAt?: Date | null }[] },
  memberId: string,
): GameError {
  if (isBlockedBy(session.host, memberId)) return new GameError(BLOCKED, undefined, "BLOCKED");
  if (session.participants.some((p) => p.memberId === memberId && p.removedAt)) return new GameError(TAKEN_OUT, undefined, "REMOVED");
  return new GameError("Join this game with its code first.");
}

/**
 * The name to play under, or null for the family name. Nobody may pass for
 * someone else: not for another player, nor for a relative who isn't playing.
 */
export async function chosenName(
  tx: Pick<Tx, "familyMember">,
  access: GameAccess,
  wanted: string | null | undefined,
  /** Names the other players in this game go by. */
  taken: readonly string[],
): Promise<string | null> {
  if (!wanted) return null;
  // Members the player can't see are left out: refusing would give them away.
  const family = await tx.familyMember.findMany({
    where: { familyId: access.familyId, status: "ACTIVE", ...visibleMemberFilter(access.internalRole) },
    select: { id: true, user: { select: { displayName: true } } },
  });
  if (family.some((member) => member.id === access.memberId && sameName(member.user.displayName, wanted))) return null;
  const relatives = family.filter((member) => member.id !== access.memberId).map((member) => member.user.displayName);
  if ([...taken, ...relatives].some((name) => sameName(name, wanted))) throw new GameError(NAME_TAKEN);
  return wanted;
}

/** Keeps someone out of every game this host opens, until unblocked. */
export async function blockPlayer(tx: Pick<Tx, "gameBlock">, access: GameAccess, memberId: string): Promise<void> {
  const key = { hostMemberId: access.memberId, memberId };
  await tx.gameBlock.upsert({
    where: { hostMemberId_memberId: key },
    create: key,
    update: {},
    select: { id: true },
  });
}

export async function blockedPlayersOf(db: Pick<Tx, "gameBlock">, access: GameAccess): Promise<BlockedPlayer[]> {
  if (!hasPermission(access.membership, "games.host")) throw new GameError(NO_PERMISSION);
  const blocks = await db.gameBlock.findMany({
    where: { hostMemberId: access.memberId },
    orderBy: { createdAt: "desc" },
    select: { memberId: true, member: { select: { user: { select: { displayName: true } } } } },
  });
  return blocks.map((block) => ({ memberId: block.memberId, name: block.member.user.displayName }));
}
