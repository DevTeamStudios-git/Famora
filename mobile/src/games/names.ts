import { t } from '../i18n';
import type { TableGame } from '../table';

/** Rename a game here (and in the web's src/lib/games/game-catalog.ts). */
export function gameName(game: 'QUIZORA' | TableGame): string {
  return game === 'QUIZORA' ? 'Quizora' : game === 'CHESS' ? t('Chess') : 'UNO';
}
