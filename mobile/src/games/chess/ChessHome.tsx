import React from 'react';
import { t } from '../../i18n';
import type { Route } from '../../types';
import { GameHomeScreen } from '../table/GameHomeScreen';
import { NewChessGame } from './ChessOptions';

export function ChessHome({ navigate }: { navigate: (route: Route) => void }) {
  return (
    <GameHomeScreen
      game="CHESS"
      navigate={navigate}
      finishedHint={t('Finished games appear here, to replay move by move.')}
      newGame={(busy, create) => <NewChessGame busy={busy} onCreate={create} />}
    />
  );
}
