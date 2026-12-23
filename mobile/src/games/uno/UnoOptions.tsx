import React, { useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, ListGroup, ListRow, SegmentedControl, SwitchRow } from '../../components';
import { t } from '../../i18n';
import { space } from '../../theme';
import { GOAL_POINTS, HOUSE_RULES, TIMERS, UNO_DEFAULTS, readUnoSettings, type UnoSettings } from '../../uno';
import type { TableControls } from '../table/useTable';

const goalText = (goal: UnoSettings['goal']) =>
  goal === 'ROUND' ? t('One round') : t('First to {points} points', { points: GOAL_POINTS });
const timerText = (seconds: number) => (seconds ? t('{count} seconds', { count: seconds }) : t('No limit'));

function Fields({
  value,
  disabled,
  onChange,
}: {
  value: UnoSettings;
  disabled: boolean;
  onChange: (value: UnoSettings) => void;
}) {
  const change = (next: Partial<UnoSettings>) => {
    if (!disabled) onChange({ ...value, ...next });
  };
  return (
    <View style={{ gap: space.md }}>
      <SegmentedControl
        testID="uno-goal"
        label={t('Play')}
        options={(['ROUND', 'POINTS'] as const).map(goal => ({ value: goal, label: goalText(goal) }))}
        value={value.goal}
        onChange={goal => change({ goal })}
      />
      <AppText role="secondary" tone="muted">
        {t('Time per turn')}
      </AppText>
      <SegmentedControl
        testID="uno-timer"
        label={t('Time per turn')}
        options={TIMERS.map(seconds => ({ value: String(seconds), label: timerText(seconds) }))}
        value={String(value.timer)}
        onChange={seconds => change({ timer: Number(seconds) as UnoSettings['timer'] })}
      />
      <ListGroup>
        {HOUSE_RULES.map(({ key, title, detail }) => (
          <SwitchRow
            key={key}
            testID={`uno-${key}`}
            title={t(title)}
            detail={t(detail)}
            value={value[key]}
            disabled={disabled}
            onChange={on => change({ [key]: on })}
          />
        ))}
      </ListGroup>
    </View>
  );
}

/** In the lobby: the host changes the options, everyone else reads them. */
export function UnoOptions({ table }: { table: TableControls }) {
  const { view, act, busy } = table;
  const settings = readUnoSettings(view.settings);
  if (view.isHost)
    return <Fields value={settings} disabled={busy} onChange={next => void act('settings', { settings: next })} />;
  const rules = HOUSE_RULES.filter(({ key }) => settings[key]);
  return (
    <ListGroup>
      <ListRow title={goalText(settings.goal)} />
      <ListRow title={t('Time per turn')} detail={timerText(settings.timer)} />
      {rules.length ? null : <ListRow title={t('Classic rules')} />}
      {rules.map(({ key, title, detail }) => (
        <ListRow key={key} title={t(title)} detail={t(detail)} />
      ))}
    </ListGroup>
  );
}

/** On UNO's page: choose the options, then open the table. */
export function NewUnoGame({ busy, onCreate }: { busy: boolean; onCreate: (settings: UnoSettings) => void }) {
  const [settings, setSettings] = useState(UNO_DEFAULTS);
  return (
    <View style={{ gap: space.lg }}>
      <Fields value={settings} disabled={busy} onChange={setSettings} />
      <Button testID="uno-create" disabled={busy} onPress={() => onCreate(settings)}>
        {t('Create the game')}
      </Button>
    </View>
  );
}
