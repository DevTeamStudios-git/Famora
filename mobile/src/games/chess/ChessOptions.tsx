import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppText, BottomSheet, Button, ListGroup, ListRow, SegmentedControl, SwitchRow } from '../../components';
import {
  CHESS_DEFAULTS,
  TIME_CONTROLS,
  readChessSettings,
  timeLabel,
  type ChessSettings,
  type ColorChoice,
} from '../../chess';
import { t } from '../../i18n';
import { Icon } from '../../icons';
import { space, TARGET, usePalette } from '../../theme';
import type { TableControls } from '../table/useTable';

const colorName = (color: ColorChoice) =>
  color === 'RANDOM' ? t('Random') : color === 'WHITE' ? t('White') : t('Black');

function Fields({
  value,
  disabled,
  onChange,
}: {
  value: ChessSettings;
  disabled: boolean;
  onChange: (value: ChessSettings) => void;
}) {
  const c = usePalette();
  const [choosing, setChoosing] = useState(false);
  return (
    <View style={{ gap: space.md }}>
      <AppText role="secondary" tone="muted">
        {t('You play')}
      </AppText>
      <SegmentedControl
        testID="chess-color"
        label={t('You play')}
        options={(['RANDOM', 'WHITE', 'BLACK'] as const).map(color => ({ value: color, label: colorName(color) }))}
        value={value.color}
        onChange={color => {
          if (!disabled) onChange({ ...value, color });
        }}
      />
      <ListGroup>
        <ListRow
          testID="chess-time"
          title={t('Time')}
          detail={timeLabel(value.time, t)}
          onPress={() => {
            if (!disabled) setChoosing(true);
          }}
        />
        <SwitchRow
          testID="chess-takebacks"
          title={t('Takebacks')}
          detail={t('The other player must agree.')}
          value={value.takebacks}
          disabled={disabled}
          onChange={takebacks => onChange({ ...value, takebacks })}
        />
      </ListGroup>
      {choosing ? (
        <BottomSheet title={t('Time')} onClose={() => setChoosing(false)}>
          {TIME_CONTROLS.map(({ key }) => (
            <Pressable
              key={key}
              testID={`chess-time-${key}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: key === value.time }}
              onPress={() => {
                setChoosing(false);
                onChange({ ...value, time: key });
              }}
              style={{ minHeight: TARGET, flexDirection: 'row', alignItems: 'center' }}
            >
              <AppText style={{ flex: 1 }}>{timeLabel(key, t)}</AppText>
              {key === value.time ? <Icon name="check" color={c.primary} /> : null}
            </Pressable>
          ))}
        </BottomSheet>
      ) : null}
    </View>
  );
}

/** In the lobby: the host changes the options, everyone else reads them. */
export function ChessOptions({ table }: { table: TableControls }) {
  const { view, act, busy } = table;
  const settings = readChessSettings(view.settings);
  if (view.isHost)
    return <Fields value={settings} disabled={busy} onChange={next => void act('settings', { settings: next })} />;
  return (
    <ListGroup>
      <ListRow title={t('Time')} detail={timeLabel(settings.time, t)} />
      <ListRow title={t("Host's color")} detail={colorName(settings.color)} />
      <ListRow title={t('Takebacks')} detail={settings.takebacks ? t('Allowed') : t('Not allowed')} />
    </ListGroup>
  );
}

/** On the Chess page: choose the options, then open the table. */
export function NewChessGame({ busy, onCreate }: { busy: boolean; onCreate: (settings: ChessSettings) => void }) {
  const [settings, setSettings] = useState(CHESS_DEFAULTS);
  return (
    <View style={{ gap: space.lg }}>
      <Fields value={settings} disabled={busy} onChange={setSettings} />
      <Button testID="chess-create" disabled={busy} onPress={() => onCreate(settings)}>
        {t('Create the game')}
      </Button>
    </View>
  );
}
