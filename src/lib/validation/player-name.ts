// The name a player picks for one game.
import { z } from "zod";

import { PLAYER_NAME_MAX, PLAYER_NAME_MIN, tKey } from "@/lib/games/table/limits";

/** Unseen characters: controls, text direction, zero width and their like. */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0]/gu;

export function cleanPlayerName(raw: string): string {
  // Spaces first, since line breaks are controls too; then the ones that only
  // an invisible character kept apart.
  return raw.normalize("NFKC").replace(/\s+/g, " ").replace(INVISIBLE, "").replace(/ +/g, " ").trim();
}

/** Names that would look the same to a reader compare equal. */
export function sameName(a: string, b: string): boolean {
  const fold = (name: string) => cleanPlayerName(name).toLocaleLowerCase("en");
  return fold(a) === fold(b);
}

/** Empty or missing means "use my family name". */
export const playerNameSchema = z
  .string()
  .max(200)
  .nullish()
  .transform((raw) => cleanPlayerName(raw ?? "") || null)
  .refine((name) => !name || ([...name].length >= PLAYER_NAME_MIN && name.length <= PLAYER_NAME_MAX), tKey("Names have 2 to 20 characters."))
  .refine((name) => !name || /[\p{L}\p{N}]/u.test(name), tKey("Use at least one letter or number in your name."));
