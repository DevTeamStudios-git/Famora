import "server-only";

// Database access for table games. `loadState` and `saveState` are the only
// functions in the app that touch `game_states`, which holds hidden cards.

import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/server/games/db";
import { hostBlocks } from "@/server/games/host-blocks";

const tableInclude = {
  host: hostBlocks,
  seats: {
    orderBy: { joinedAt: "asc" },
    include: { member: { select: { user: { select: { displayName: true } } } } },
  },
  invitations: {
    orderBy: { createdAt: "asc" },
    include: { member: { select: { user: { select: { displayName: true } } } } },
  },
  rematch: { select: { id: true, status: true } },
} satisfies Prisma.GameTableInclude;

/** A table without its hidden state. */
export type LoadedTable = Prisma.GameTableGetPayload<{ include: typeof tableInclude }>;
export type LoadedSeat = LoadedTable["seats"][number];
export type TakenSeat = LoadedSeat & { seat: number };

type Reader = Pick<Tx, "gameTable">;

export function loadTable(db: Reader, familyId: string, tableId: string): Promise<LoadedTable | null> {
  return db.gameTable.findFirst({ where: { id: tableId, familyId }, include: tableInclude });
}

/** Serializes everything that changes one table. */
export async function lockTable(tx: Tx, tableId: string): Promise<void> {
  await tx.$queryRaw`select id from game_tables where id = ${tableId}::uuid for update`;
}

export async function loadState(tx: Pick<Tx, "gameState">, tableId: string): Promise<unknown> {
  const row = await tx.gameState.findUnique({ where: { tableId }, select: { state: true } });
  return row?.state ?? null;
}

export async function saveState(tx: Tx, tableId: string, state: unknown): Promise<void> {
  const json = state as Prisma.InputJsonObject;
  await tx.gameState.upsert({
    where: { tableId },
    create: { tableId, state: json },
    update: { state: json },
    // Nothing is read back.
    select: { tableId: true },
  });
}

/** Tells open screens to read again; carries nothing about the game. */
export async function publishTable(tx: Tx, tableId: string, stateVersion: number): Promise<void> {
  await tx.$executeRaw`select private.famora_game_notify(${tableId}::uuid, ${stateVersion}::int)`;
}

/** People sitting at the table now. */
export function seated(table: Pick<LoadedTable, "seats">): TakenSeat[] {
  return table.seats
    .filter((seat): seat is TakenSeat => seat.status === "SEATED" && seat.seat !== null)
    .sort((a, b) => a.seat - b.seat);
}
