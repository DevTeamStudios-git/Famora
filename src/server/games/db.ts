import "server-only";

// Database helpers for the live game engine. Time always comes from
// Postgres, realtime notifications are published inside the same
// transaction as the state change (delivered on commit), and per-session row
// locks serialize joins, settings changes and transitions.

import type { Prisma } from "@/generated/prisma/client";
import type { QuizEvent } from "@/lib/realtime/channels";

export type Tx = Prisma.TransactionClient;

export async function dbNow(tx: Tx): Promise<Date> {
  const rows = await tx.$queryRaw<{ now: Date }[]>`select clock_timestamp() as now`;
  return new Date(rows[0].now);
}

/** Serializes concurrent writers on one session (joins, settings, transitions). */
export async function lockSession(tx: Tx, sessionId: string): Promise<void> {
  await tx.$queryRaw`select id from quiz_sessions where id = ${sessionId}::uuid for update`;
}

/** Payload-light private broadcast on `quiz:{sessionId}` (see *_famora_play_rls.sql). */
export async function publishQuizEvent(
  tx: Tx,
  sessionId: string,
  event: QuizEvent,
  stateVersion: number,
): Promise<void> {
  await tx.$executeRaw`select private.famora_quiz_notify(${sessionId}::uuid, ${event}, ${stateVersion}::int)`;
}
