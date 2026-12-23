import type { ComponentType } from "react";

import type { TableControls } from "@/components/games/table/use-table";
import type { TableGame } from "@/lib/games/table";

/** What each game draws while it runs, and its options in the lobby. */
export const BOARDS: Partial<Record<TableGame, ComponentType<{ table: TableControls }>>> = {};
export const GAME_OPTIONS: Partial<Record<TableGame, ComponentType<{ table: TableControls }>>> = {};
