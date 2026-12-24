import "server-only";

// The Android app's way into table games. route.ts passes on anything it does
// not know under `games/…` and every action starting with `game-table-`.

import {
  answerInvitation,
  closeTable,
  createTable,
  inviteToTable,
  joinTable,
  leaveTable,
  makeMove,
  reactAtTable,
  rematchTable,
  removeFromTable,
  resignTable,
  setReady,
  setTableName,
  skipAwayPlayer,
  startTable,
  syncTable,
  updateTableSettings,
} from "@/server/actions/game-tables";
import { listBlockedPlayers } from "@/server/actions/game-players";
import type { GameResult } from "@/server/games/access";
import { TABLE_GAMES } from "@/lib/games/table";
import { getGameHistory } from "@/server/queries/game-history";
import { findByCode, getGameHome, getHub, listInvitees } from "@/server/queries/game-tables";

/** GET games/hub, games/blocked, games/home/{game}, games/tables/{id}, games/invitees/{id}, games/enter/{code},
 *  games/history/{game or ALL}/{before}. */
export async function mobileTables(path: readonly string[]): Promise<GameResult<unknown> | null> {
  const [target, id, before] = path;
  if (target === "blocked") return listBlockedPlayers();
  if (target === "hub") return { ok: true, data: await getHub() };
  if (!id) return null;
  if (target === "home") {
    const game = TABLE_GAMES.find((key) => key === id);
    return game ? { ok: true, data: await getGameHome(game) } : null;
  }
  if (target === "history") return { ok: true, data: await getGameHistory({ game: id, before }) };
  if (target === "tables") return syncTable({ tableId: id });
  if (target === "invitees") return listInvitees({ tableId: id });
  if (target === "enter") return findByCode(id);
  return null;
}

const ACTIONS: Record<string, (input: unknown) => Promise<GameResult<unknown>>> = {
  create: createTable,
  join: joinTable,
  answer: answerInvitation,
  invite: inviteToTable,
  ready: setReady,
  name: setTableName,
  settings: updateTableSettings,
  remove: removeFromTable,
  start: startTable,
  move: makeMove,
  skip: skipAwayPlayer,
  react: reactAtTable,
  resign: resignTable,
  leave: leaveTable,
  close: closeTable,
  rematch: rematchTable,
};

export const TABLE_ACTION = "game-table-";

export async function mobileTableAction(
  action: string,
  tableId: string,
  data: Record<string, unknown>,
): Promise<GameResult<unknown> | null> {
  const name = action.slice(TABLE_ACTION.length);
  return Object.hasOwn(ACTIONS, name) ? ACTIONS[name]({ ...data, tableId }) : null;
}
