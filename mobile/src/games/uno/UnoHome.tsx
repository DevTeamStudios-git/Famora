import React from 'react';
import { t } from '../../i18n';
import type { Route } from '../../types';
import { GameHomeScreen } from '../table/GameHomeScreen';
import { NewUnoGame } from './UnoOptions';

export function UnoHome({ navigate }: { navigate: (route: Route) => void }) {
  return (
    <GameHomeScreen
      game="UNO"
      navigate={navigate}
      finishedHint={t('Finished games appear here, with the final scores.')}
      newGame={(busy, create) => <NewUnoGame busy={busy} onCreate={create} />}
    />
  );
}
