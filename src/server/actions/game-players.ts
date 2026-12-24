"use server";

// A host's own list of blocked players. Blocking happens from inside a game
// (game-session.ts and game-tables.ts), where the host can see who is who.

import { z } from "zod";

import { prisma } from "@/lib/prisma/client";
import type { BlockedPlayer } from "@/lib/games/table";
import { requireGameAccess, runGameAction, type GameResult } from "@/server/games/access";
import { blockedPlayersOf } from "@/server/games/players";

type BlockedResult = Promise<GameResult<{ items: BlockedPlayer[] }>>;

export async function listBlockedPlayers(): BlockedResult {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.host", null);
    return { items: await blockedPlayersOf(prisma, access) };
  });
}

/** They may come in again, starting with the host's next game. */
export async function unblockPlayer(raw: unknown): BlockedResult {
  return runGameAction(async () => {
    const access = await requireGameAccess("games.host", null);
    const { memberId } = z.object({ memberId: z.string().uuid() }).parse(raw);
    await prisma.gameBlock.deleteMany({ where: { hostMemberId: access.memberId, memberId } });
    return { items: await blockedPlayersOf(prisma, access) };
  });
}
