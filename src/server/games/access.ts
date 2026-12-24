import "server-only";

// Central guard for Famora Play. Every game query and action starts here:
// authenticated + ACTIVE membership (getAccessState), the `games` feature
// flag, and the requested permission — resolved through the existing
// permission system, never by role names.

import { redirect } from "next/navigation";
import { ZodError } from "zod";

import { getAccessState, type AccessState } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/authorization";
import type { PermissionKey } from "@/lib/authorization/permissions";
import { prisma } from "@/lib/prisma/client";
import type { GameKey } from "@/lib/games/game-catalog";
import { FEATURE_KEYS } from "@/lib/realtime/registry";
import type { PublishIssue } from "@/lib/validation/games";

export type GameAccess = Extract<AccessState, { status: "authorized" }>;

/** Stable codes for failures an app shows its own screen for. */
export type GameErrorReason = "LOCKED" | "FULL" | "STARTED" | "FINISHED" | "NOT_FOUND" | "STALE" | "REMOVED" | "BLOCKED";

export type GameResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string; issues?: PublishIssue[]; reason?: GameErrorReason };

/** An expected, user-facing failure. Anything else becomes a generic error. */
export class GameError extends Error {
  constructor(
    message: string,
    readonly issues?: PublishIssue[],
    readonly reason?: GameErrorReason,
  ) {
    super(message);
    this.name = "GameError";
  }
}

export const GAMES_DISABLED = "Famora Play is turned off for your family.";
export const GAME_OFF = "This game is turned off for your family.";
export const NO_PERMISSION = "You don't have permission to do this.";

const GAME_FEATURE = {
  QUIZORA: FEATURE_KEYS.GAME_QUIZORA,
  CHESS: FEATURE_KEYS.GAME_CHESS,
  UNO: FEATURE_KEYS.GAME_UNO,
} as const satisfies Record<GameKey, string>;

/** A switch that was never saved counts as on. */
async function featureOn(familyId: string, key: string): Promise<boolean> {
  const flag = await prisma.familyFeature.findUnique({
    where: { familyId_key: { familyId, key } },
    select: { enabled: true },
  });
  return flag?.enabled !== false;
}

export function isGameEnabled(access: GameAccess, game: GameKey): Promise<boolean> {
  return featureOn(access.familyId, GAME_FEATURE[game]);
}

/**
 * Checks sign-in, membership, the Playroom switch, one game's own switch and
 * the permission. Everything written before the hub belongs to Quizora, so
 * that is the default; pass null for screens that belong to no single game.
 */
export async function requireGameAccess(
  permission: PermissionKey,
  game: GameKey | null = "QUIZORA",
): Promise<GameAccess> {
  const access = await getAccessState();
  if (access.status !== "authorized")
    redirect(access.status === "unauthenticated" ? "/login" : "/access-denied");
  if (!(await featureOn(access.familyId, FEATURE_KEYS.GAMES))) throw new GameError(GAMES_DISABLED);
  if (game && !(await isGameEnabled(access, game))) throw new GameError(GAME_OFF);
  if (!hasPermission(access.membership, permission)) throw new GameError(NO_PERMISSION);
  return access;
}

export function canModerateGames(access: GameAccess): boolean {
  return hasPermission(access.membership, "games.moderate");
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function isRedirect(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

/**
 * Runs an action body and converts expected failures into results. Redirects
 * (unauthenticated users) propagate; unexpected errors are logged without
 * leaking internals to the client.
 */
export async function runGameAction<T>(
  body: () => Promise<T>,
  fallback = "Something went wrong. Please try again.",
  log: (error: unknown) => void = (error) => console.error("[famora-play]", error),
): Promise<GameResult<T>> {
  try {
    return { ok: true, data: await body() };
  } catch (error) {
    if (error instanceof GameError)
      return {
        ok: false,
        error: error.message,
        ...(error.issues ? { issues: error.issues } : {}),
        ...(error.reason ? { reason: error.reason } : {}),
      };
    if (isRedirect(error)) throw error;
    if (error instanceof ZodError)
      return { ok: false, error: error.issues[0]?.message ?? "Check what you entered." };
    log(error);
    return { ok: false, error: fallback };
  }
}
