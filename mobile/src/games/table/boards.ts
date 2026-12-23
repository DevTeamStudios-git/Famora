import type { ComponentType } from 'react';
import { END_REASONS } from '../../chess';
import type { TableGame } from '../../table';
import { UNO_END_REASONS } from '../../uno';
import { ChessGame } from '../chess/ChessGame';
import { ChessOptions } from '../chess/ChessOptions';
import { UnoGame } from '../uno/UnoGame';
import { UnoOptions } from '../uno/UnoOptions';
import type { TableControls } from './useTable';

/** What each game draws while it runs and afterwards, players included. */
export const BOARDS: Partial<Record<TableGame, ComponentType<{ table: TableControls }>>> = {
  CHESS: ChessGame,
  UNO: UnoGame,
};
/** Its options in the lobby: the host changes them, the others read them. */
export const GAME_OPTIONS: Partial<Record<TableGame, ComponentType<{ table: TableControls }>>> = {
  CHESS: ChessOptions,
  UNO: UnoOptions,
};
/** Why a game ended, by the reason the server gives. */
export const REASONS: Partial<Record<TableGame, Record<string, string>>> = {
  CHESS: END_REASONS,
  UNO: UNO_END_REASONS,
};
