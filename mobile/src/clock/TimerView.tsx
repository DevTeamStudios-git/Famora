import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { AppText, Button, Chip, SwitchRow, TextField, useSnackbar } from '../components';
import { t } from '../i18n';
import { usePhoneStore, useRecords } from '../personal/PersonalProvider';
import { useToolSettings } from '../personal/settings';
import { CLOCK_SETTINGS } from '../personal/common/clock-settings';
import { installId } from '../status/device';
import { space, usePalette } from '../theme';
import {
  LABEL_LIMIT, MAIN_TIMER, TIMER_PRESETS, countdown, deviceZone, draftLength, fromParts, nextDraft, pauseTimer, readTimer, resetTimer, setDuration, snoozeTimer, startTimer, timeLeft,
  timerFraction, timerPhase, toParts, typedNumber, type LengthDraft, type Timer,
} from './common';
import { useNow, type ClockFormat } from './format';
import { Card, Choice, Digits, Part, snoozeOptions } from './parts';
import { SoundChoice } from './sounds';

const SIZE = 264;
const ROUND = 2 * Math.PI * 122;

export function useTimers() {
  const rows = useRecords('clock', 'timer');
  return useMemo(() => rows?.flatMap(({ id, data }) => { const timer = readTimer(data); return timer ? [{ id, ...timer }] : []; }), [rows]);
}

export function TimerView({ format }: { format: ClockFormat }) {
  const c = usePalette();
  const store = usePhoneStore();
  const show = useSnackbar();
  const timers = useTimers();
  const { values } = useToolSettings(CLOCK_SETTINGS);
  const [device, setDevice] = useState<string | null>(null);
  useEffect(() => void installId().then(setDevice, () => {}), []);
  const fresh = useMemo(() => readTimer({ duration: 25 * 60_000, snooze: 10, sound: values['clock.sound'], vibrate: values['clock.vibrate'] })!, [values]);
  const timer: Timer = timers?.find(item => item.id === MAIN_TIMER) ?? fresh;
  const now = useNow(200);
  const phase = timerPhase(timer, now);
  const ready = phase === 'ready';
  // Kept here while typing: 0:00:00 on the way to another time cannot be saved.
  const [draft, setDraft] = useState<LengthDraft | null>(null);
  const length = draftLength(draft, timer.duration);
  const edit = (change: (timer: Timer) => Timer) =>
    void store!
      .edit([{ id: MAIN_TIMER, tool: 'clock', kind: 'timer', change: data => ({ ...data, ...change(readTimer(data) ?? fresh) }) }])
      .catch(() => show({ message: t('Your change could not be saved on this device.') }));
  const setLength = (ms: number) => {
    setDraft(current => nextDraft(current, timer.duration, ms));
    if (ms > 0) edit(current => setDuration(current, ms, Date.now()));
  };
  if (!timers) return null;
  const at = () => Date.now();
  const left = ready ? length : timeLeft(timer, now);
  const parts = toParts(length);
  const part = (key: keyof typeof parts, label: string, max: number) => (
    <Part label={label} value={parts[key]} max={max} disabled={!ready} read={text => typedNumber(text, max)} onChange={value => setLength(fromParts({ ...parts, [key]: value }))} />
  );
  const status = { ready: t('Ready'), paused: t('Paused'), done: t('Time is up'), running: timer.endsAt === null ? '' : t('Ends at {time}', { time: format.time(timer.endsAt, deviceZone()) }) }[phase];
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center', gap: space.lg }}>
        <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
            <Circle cx={SIZE / 2} cy={SIZE / 2} r={122} stroke={c.line} strokeWidth={12} fill="none" />
            <Circle
              cx={SIZE / 2} cy={SIZE / 2} r={122} stroke={phase === 'done' ? c.danger : c.primary} strokeWidth={12} strokeLinecap="round" fill="none"
              strokeDasharray={[ROUND]} strokeDashoffset={ROUND * (1 - (ready ? 1 : timerFraction(timer, now)))} transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
            />
          </Svg>
          {timer.name ? <AppText numberOfLines={1} style={{ maxWidth: 190 }}>{timer.name}</AppText> : null}
          <Digits text={countdown(left)} size={left >= 3_600_000 ? 44 : 58} label={countdown(left)} />
          <AppText role="secondary" tone="muted" accessibilityLiveRegion="polite">{status}</AppText>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md }}>
          <Button variant="tonal" icon="reset" disabled={ready} testID="timer-reset" onPress={() => edit(resetTimer)}>{phase === 'done' ? t('Stop') : t('Reset')}</Button>
          {phase === 'running' ? (
            <Button icon="pause" testID="timer-pause" onPress={() => { const moment = at(); edit(current => pauseTimer(current, moment)); }}>{t('Pause')}</Button>
          ) : phase === 'done' ? (
            timer.snooze ? <Button onPress={() => { const moment = at(); edit(current => snoozeTimer(current, moment)); }}>{t('Snooze {minutes} min', { minutes: timer.snooze })}</Button> : null
          ) : (
            <Button icon="play" testID="timer-start" disabled={!device || !length} onPress={() => { const moment = at(); edit(current => startTimer(current, moment, device)); }}>
              {phase === 'paused' ? t('Continue') : t('Start')}
            </Button>
          )}
        </View>
        {phase === 'running' && timer.device !== device ? <AppText role="secondary" tone="muted">{t('Started on another device. It rings there.')}</AppText> : null}
      </View>
      <Card>
        <AppText role="heading" accessibilityRole="header">{t('Duration')}</AppText>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.sm }}>
          {part('hours', t('Hours'), 99)}
          {part('minutes', t('Minutes'), 59)}
          {part('seconds', t('Seconds'), 59)}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm, opacity: ready ? 1 : 0.5 }}>
          {TIMER_PRESETS.map(minutes => (
            <Chip key={minutes} label={t('{minutes} min', { minutes })} selected={length === minutes * 60_000} testID={`timer-${minutes}`} onPress={() => { if (ready) setLength(minutes * 60_000); }} />
          ))}
        </View>
        {ready ? null : <AppText role="secondary" tone="muted">{t('Reset the timer to change its duration.')}</AppText>}
      </Card>
      <Card index={1}>
        <AppText role="heading" accessibilityRole="header">{t('When it is done')}</AppText>
        <Name key={timer.name} name={timer.name} onSave={name => edit(current => ({ ...current, name }))} />
        <SoundChoice value={timer.sound} onChange={sound => edit(current => ({ ...current, sound }))} />
        <Choice label={t('Snooze')} value={timer.snooze} options={snoozeOptions(timer.snooze)} onChange={snooze => edit(current => ({ ...current, snooze }))} />
        <View style={{ marginHorizontal: -space.lg }}>
          <SwitchRow title={t('Vibrate')} value={timer.vibrate} onChange={vibrate => edit(current => ({ ...current, vibrate }))} />
        </View>
      </Card>
    </View>
  );
}
function Name({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [text, setText] = useState(name);
  return (
    <TextField
      label={t('Name')} value={text} maxLength={LABEL_LIMIT} placeholder={t('Focus, pasta, workout…')} onChangeText={setText}
      onBlur={() => { if (text.trim() !== name) onSave(text); }}
    />
  );
}
