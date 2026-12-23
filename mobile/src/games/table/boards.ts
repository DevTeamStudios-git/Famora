import type { ComponentType } from 'react';
import type { TableGame } from '../../table';
import type { TableControls } from './useTable';

/** What each game draws while it runs, and its options in the lobby. */
export const BOARDS: Partial<Record<TableGame, ComponentType<{ table: TableControls }>>> = {};
export const GAME_OPTIONS: Partial<Record<TableGame, ComponentType<{ table: TableControls }>>> = {};
