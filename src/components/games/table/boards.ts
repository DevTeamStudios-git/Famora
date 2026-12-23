import type { ComponentType } from "react";

import { ChessGame } from "@/components/games/chess/chess-game";
import { ChessOptions } from "@/components/games/chess/chess-options";
import type { TableControls } from "@/components/games/table/use-table";
import { END_REASONS } from "@/lib/games/chess";
import type { TableGame } from "@/lib/games/table";

type Part = ComponentType<{ table: TableControls }>;

/** What each game draws while it runs and afterwards, players included. */
export const BOARDS: Partial<Record<TableGame, Part>> = { CHESS: ChessGame };
/** Its options in the lobby: the host changes them, the others read them. */
export const GAME_OPTIONS: Partial<Record<TableGame, Part>> = { CHESS: ChessOptions };
/** Why a game ended, by the reason the server gives. */
export const REASONS: Partial<Record<TableGame, Record<string, string>>> = { CHESS: END_REASONS };
