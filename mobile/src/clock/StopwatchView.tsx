import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, useSnackbar } from '../components';
import { t } from '../i18n';
import { usePhoneStore, useRecords } from '../personal/PersonalProvider';
import { space, usePalette } from '../theme';
import { MAIN_STOPWATCH, NEW_STOPWATCH, addLap, elapsed, lapList, readStopwatch, startWatch, stopWatch, stopwatchTime, type Stopwatch } from './common';
import { Card } from './parts';

export function StopwatchView() {
  const c = usePalette();
  const store = usePhoneStore();
  const show = useSnackbar();
  const rows = useRecords('clock', 'stopwatch');
  const watch = useMemo(() => readStopwatch(rows?.find(row => row.id === MAIN_STOPWATCH)?.data), [rows]);
  const running = watch.startedAt !== null;
  const now = useFrames(running);
  const laps = useMemo(() => lapList(watch), [watch]);
  const total = elapsed(watch, now);
  const edit = (change: (watch: Stopwatch) => Stopwatch) =>
    void store!
      .edit([{ id: MAIN_STOPWATCH, tool: 'clock', kind: 'stopwatch', change: data => ({ ...data, ...change(readStopwatch(data)) }) }])
      .catch(() => show({ message: t('Your change could not be saved on this device.') }));
  const press = (change: (watch: Stopwatch, at: number) => Stopwatch) => {
    const at = Date.now();
    edit(current => change(current, at));
  };
  const reset = () => {
    edit(() => NEW_STOPWATCH);
    if (watch.laps.length) show({ message: t('Stopwatch reset'), action: { label: t('Undo'), onPress: () => edit(() => watch) } });
  };
  if (!rows) return null;
  const cell = { flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] } as const;
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center', gap: space.lg, paddingVertical: space.xl }}>
        <AppText
          adjustsFontSizeToFit numberOfLines={1} allowFontScaling={false} accessibilityLabel={stopwatchTime(total)}
          style={{ fontSize: 60, lineHeight: 72, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -1.5 }}
        >
          {stopwatchTime(total)}
        </AppText>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          {running
            ? <Button variant="tonal" icon="flag" testID="watch-lap" onPress={() => press(addLap)}>{t('Lap')}</Button>
            : <Button variant="tonal" icon="reset" disabled={total === 0} testID="watch-reset" onPress={reset}>{t('Reset')}</Button>}
          {running
            ? <Button icon="pause" testID="watch-stop" onPress={() => press(stopWatch)}>{t('Stop')}</Button>
            : <Button icon="play" testID="watch-start" onPress={() => press(startWatch)}>{total ? t('Continue') : t('Start')}</Button>}
        </View>
      </View>
      <Card>
        {laps.length ? (
          <>
            <View style={{ flexDirection: 'row' }}>
              <AppText role="secondary" tone="muted" style={{ flex: 1 }}>{t('Lap')}</AppText>
              <AppText role="secondary" tone="muted" style={cell}>{t('Split')}</AppText>
              <AppText role="secondary" tone="muted" style={cell}>{t('Total')}</AppText>
            </View>
            {laps.slice(0, SHOWN).map(lap => {
              const mark = lap.mark && (lap.mark === 'best' ? t('Fastest') : t('Slowest'));
              return (
                <View key={lap.number} accessible accessibilityLabel={[t('Lap {number}', { number: lap.number }), mark, stopwatchTime(lap.split), stopwatchTime(lap.total)].filter(Boolean).join(', ')} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: c.line, paddingTop: space.sm }}>
                  <View style={{ flex: 1 }}>
                    <AppText>{lap.number}</AppText>
                    {mark ? <AppText role="caption" tone={lap.mark === 'best' ? 'primary' : 'danger'}>{mark}</AppText> : null}
                  </View>
                  <AppText style={[cell, lap.mark ? { fontWeight: '700' } : null]}>{stopwatchTime(lap.split)}</AppText>
                  <AppText style={cell}>{stopwatchTime(lap.total)}</AppText>
                </View>
              );
            })}
          </>
        ) : (
          <AppText tone="muted">{t('Laps show here. The fastest and the slowest are marked.')}</AppText>
        )}
      </Card>
    </View>
  );
}
/** Older ones are kept, and shown on the web; a phone would get slow. */
const SHOWN = 200;

function useFrames(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    let frame = requestAnimationFrame(function tick() {
      setNow(Date.now());
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [on]);
  return now;
}
