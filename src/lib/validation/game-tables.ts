// Input for table games. Scores, seats, times and who someone is never come
// from a client: they have no field here, so they are dropped.
import { z } from "zod";

import { playerNameSchema } from "@/lib/validation/player-name";
import { REACTIONS, TABLE_GAMES } from "@/lib/games/table";

const id = z.string().uuid();
const options = z.record(z.string(), z.unknown());

export const tableIdSchema = z.object({ tableId: id });
export const joinTableSchema = z.object({ tableId: id, name: playerNameSchema });
export const createTableSchema = z.object({
  game: z.enum(TABLE_GAMES),
  maxSeats: z.number().int().optional(),
  allowSpectators: z.boolean().default(true),
  settings: options.default({}),
});
export const inviteSchema = z.object({ tableId: id, memberIds: z.array(id).min(1).max(30) });
export const answerSchema = z.object({ tableId: id, accept: z.boolean() });
export const readySchema = z.object({ tableId: id, ready: z.boolean() });
export const tableSettingsSchema = z.object({
  tableId: id,
  maxSeats: z.number().int().optional(),
  allowSpectators: z.boolean().optional(),
  randomNames: z.boolean().optional(),
  settings: options.optional(),
});
export const moveSchema = z.object({
  tableId: id,
  /** The version on the player's screen when they moved. */
  expectedVersion: z.number().int().min(0),
  /** Made by the app once per move and kept when it retries. */
  moveId: id,
  move: z.unknown(),
});
export const reactSchema = z.object({
  tableId: id,
  reaction: z.enum(REACTIONS.map((reaction) => reaction.key)),
});
export const removeSeatSchema = z.object({ tableId: id, seatId: id, block: z.boolean().default(false) });
