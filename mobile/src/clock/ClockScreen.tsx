import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';
import { AppText, Button, ListGroup, ListRow, SwitchRow } from '../components';
import { Icon, type IconName } from '../icons';
import { notifyError } from '../ui';
import { t } from '../i18n';
import { usePhoneStore } from '../personal/PersonalProvider';
import { useToolSettings } from '../personal/settings';
import { CLOCK_SETTINGS } from '../personal/common/clock-settings';
import { SUITE_SETTINGS } from '../personal/common/settings';
import { CONTENT_WIDTH, radius, space, TARGET, usePalette } from '../theme';
import { countdown, deviceZone, greetingAt, nextRing, offsetLabel, timeLeft, timerPhase, wallAt } from './common';
import { AlarmsView, useAlarms } from './AlarmsView';
import { StopwatchView } from './StopwatchView';
import { TimerView, useTimers } from './TimerView';
import { WorldView } from './WorldView';
import { leftText, useClockFormat, useClockState, useNow, type ClockFormat } from './format';
import { clockProblems, openClockSetting, type ClockState } from './native';
import { Card, Choice, Digits, useMotion } from './parts';
import { AlarmVolume, OwnSounds, SoundChoice } from './sounds';

const TABS = ['clock', 'alarms', 'timer', 'stopwatch', 'world', 'more'] as const;
type Tab = (typeof TABS)[number];
const ICONS: Record<Tab, IconName> = { clock: 'clock', alarms: 'alarm', timer: 'hourglass', stopwatch: 'stopwatch', world: 'globe', more: 'sliders' };
/** Stays while the app runs, so going away and back opens the same part. */
let lastTab: Tab = 'clock';

export function ClockScreen() {
  const c = usePalette();
  const store = usePhoneStore();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>(lastTab);
  const phone = useClockState();
  const format = useClockFormat(phone);
  const names: Record<Tab, string> = { clock: t('Clock'), alarms: t('Alarms'), timer: t('Timer'), stopwatch: t('Stopwatch'), world: t('World'), more: t('More') };
  const open = (next: Tab) => {
    lastTab = next;
    setTab(next);
  };
  if (!store) return null;
  const labels = width >= 560;
  return (
    <View style={{ flex: 1 }}>
      <View accessibilityRole="tablist" accessibilityLabel={t('Clock')} style={{ flexDirection: 'row', alignSelf: 'center', width: '100%', maxWidth: CONTENT_WIDTH, paddingHorizontal: space.md, paddingVertical: space.sm }}>
        {TABS.map(name => {
          const on = name === tab;
          return (
            <Pressable
              key={name} accessibilityRole="tab" accessibilityLabel={names[name]} accessibilityState={{ selected: on }} testID={`clock-tab-${name}`} onPress={() => open(name)}
              style={({ pressed }) => ({ flex: 1, minHeight: TARGET, minWidth: TARGET, flexDirection: 'row', gap: space.sm, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: on ? c.primary : pressed ? c.subtle : 'transparent' })}
            >
              <Icon name={ICONS[name]} color={on ? c.onPrimary : c.muted} size={22} />
              {labels ? <AppText role="secondary" style={{ color: on ? c.onPrimary : c.muted, fontWeight: '600' }}>{names[name]}</AppText> : null}
            </Pressable>
          );
        })}
      </View>
      <ScrollView
        key={tab} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ width: '100%', maxWidth: CONTENT_WIDTH, alignSelf: 'center', paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 160, gap: space.md }}
      >
        <AppText role="title" accessibilityRole="header" style={tab === 'clock' ? { display: 'none' } : undefined}>{names[tab]}</AppText>
        {tab === 'alarms' || tab === 'timer' || tab === 'more' ? <Problems state={phone} always={tab === 'more'} /> : null}
        {tab === 'clock' ? <Face format={format} open={open} /> : null}
        {tab === 'alarms' ? <AlarmsView format={format} /> : null}
        {tab === 'timer' ? <TimerView format={format} /> : null}
        {tab === 'stopwatch' ? <StopwatchView /> : null}
        {tab === 'world' ? <WorldView format={format} /> : null}
        {tab === 'more' ? <More /> : null}
      </ScrollView>
    </View>
  );
}

/** What stands between an alarm and the member, with the way to fix it. */
function Problems({ state, always }: { state: ClockState | null; always: boolean }) {
  const c = usePalette();
  if (!state) return null;
  const problems = clockProblems(state);
  if (!problems.length)
    return always ? (
      <Card>
        <AppText role="heading" accessibilityRole="header">{t('Ringing on this phone')}</AppText>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Icon name="check" color={c.success} />
          <AppText style={{ flex: 1 }}>{t('Alarms can ring on this phone, also when it is locked.')}</AppText>
        </View>
      </Card>
    ) : null;
  return (
    <>
      {problems.map((problem, index) => (
        <Card key={problem.setting} index={index} style={{ borderColor: problem.serious ? c.danger : c.line }}>
          <AppText role="heading" tone={problem.serious ? 'danger' : 'text'} accessibilityRole="header">{problem.title}</AppText>
          <AppText tone="muted">{problem.text}</AppText>
          <Button variant="tonal" testID={`clock-fix-${problem.setting}`} onPress={() => void openClockSetting(problem.setting).catch(notifyError)}>{t('Open the setting')}</Button>
        </Card>
      ))}
    </>
  );
}

function Face({ format, open }: { format: ClockFormat; open: (tab: Tab) => void }) {
  const c = usePalette();
  const { width } = useWindowDimensions();
  const { values } = useToolSettings(CLOCK_SETTINGS);
  const now = useNow();
  const zone = deviceZone();
  const wall = wallAt(now, zone);
  const { digits, half } = format.wallParts(wall.hour, wall.minute, wall.second);
  const greeting = { morning: t('Good morning'), afternoon: t('Good afternoon'), evening: t('Good evening'), night: t('Good night') }[greetingAt(wall.hour)];
  const alarms = useAlarms();
  const next = (alarms ?? [])
    .flatMap(alarm => { const at = nextRing(alarm, now, zone); return at ? [{ alarm, at }] : []; })
    .sort((a, b) => a.at - b.at)[0];
  const running = useTimers()?.find(timer => timerPhase(timer, now) === 'running');
  const face = values['clock.face'];
  const size = Math.min(width - 2 * space.lg - 2 * space.lg, 520);
  return (
    <>
      <View>
        <AppText role="title" accessibilityRole="header">{greeting}</AppText>
        <AppText tone="muted">{format.date(now, zone)}</AppText>
        <AppText role="secondary" tone="muted">{`${zone.replace(/_/g, ' ')} · ${offsetLabel(now, zone)}`}</AppText>
      </View>
      <Card style={{ alignItems: 'center', gap: space.xl, paddingVertical: space.xl }}>
        {face === 'analog' ? null : (
          <View accessible accessibilityLabel={format.time(now, zone)} style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
            <Digits text={digits} size={size / (half ? 5.6 : 4.8)} />
            {half ? <AppText role="heading" tone="muted">{half}</AppText> : null}
          </View>
        )}
        {face === 'digital' ? null : <Analog seconds={wall.hour * 3600 + wall.minute * 60 + wall.second} size={Math.min(size * 0.86, 320)} label={format.time(now, zone)} />}
      </Card>
      <ListGroup>
        <ListRow
          title={next ? format.time(next.at, zone) : t('No alarm set')} leading={<Icon name="alarm" color={c.primary} />} onPress={() => open('alarms')}
          detail={next ? [next.alarm.label, t('in {time}', { time: leftText(next.at - now) })].filter(Boolean).join(' · ') : t('Set an alarm')}
        />
        <ListRow
          title={running ? countdown(timeLeft(running, now)) : t('No timer running')} leading={<Icon name="hourglass" color={c.primary} />} onPress={() => open('timer')}
          detail={running ? running.name || t('Timer') : t('Start a timer')}
        />
      </ListGroup>
    </>
  );
}

function Analog({ seconds, size, label }: { seconds: number; size: number; label: string }) {
  const c = usePalette();
  const motion = useMotion();
  // Goes on counting past midnight, or the hands would spin back once a day.
  const [turn] = useState(() => new Animated.Value(seconds));
  const last = useRef({ seconds, total: seconds });
  useEffect(() => {
    const before = last.current;
    const total = before.total + ((seconds - before.seconds + 86_400) % 86_400);
    last.current = { seconds, total };
    if (motion && total - before.total === 1) Animated.spring(turn, { toValue: total, speed: 30, bounciness: 9, useNativeDriver: true }).start();
    else turn.setValue(total);
  }, [seconds, motion, turn]);
  const hand = (round: number, length: number, thick: number, color: string) => (
    <Animated.View
      style={{ position: 'absolute', width: size, height: size, alignItems: 'center', transform: [{ rotate: turn.interpolate({ inputRange: [0, round], outputRange: ['0deg', '360deg'] }) }] }}
    >
      <View style={{ position: 'absolute', top: size / 2 - length, height: length + size * 0.05, width: thick, borderRadius: thick, backgroundColor: color }} />
    </Animated.View>
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 200 200">
        <Circle cx={100} cy={100} r={98} fill={c.background} stroke={c.line} strokeWidth={2} />
        {Array.from({ length: 60 }, (_, i) => (
          <Line key={i} x1={100} x2={100} y1={9} y2={i % 5 ? 13 : 18} stroke={i % 5 ? c.line : c.muted} strokeWidth={i % 5 ? 1 : 2.4} strokeLinecap="round" transform={`rotate(${i * 6} 100 100)`} />
        ))}
        {[12, 3, 6, 9].map(n => (
          <SvgText key={n} x={100 + 69 * Math.sin((n * Math.PI) / 6)} y={105 - 69 * Math.cos((n * Math.PI) / 6)} fontSize={14} fontWeight="600" fill={c.text} textAnchor="middle">{String(n)}</SvgText>
        ))}
      </Svg>
      {hand(43_200, size * 0.24, size * 0.032, c.text)}
      {hand(3600, size * 0.35, size * 0.02, c.text)}
      {hand(60, size * 0.39, size * 0.009, c.primary)}
      <View style={{ position: 'absolute', left: size / 2 - size * 0.022, top: size / 2 - size * 0.022, width: size * 0.044, height: size * 0.044, borderRadius: size, backgroundColor: c.primary }} />
    </View>
  );
}

function More() {
  const suite = useToolSettings(SUITE_SETTINGS);
  const clock = useToolSettings(CLOCK_SETTINGS);
  const save = (change: Promise<void>) => void change.catch(notifyError);
  const options = <T extends string>(list: readonly (readonly [T, string])[]) => list.map(([value, label]) => [value, t(label)] as const);
  const { values } = clock;
  return (
    <>
      <Card index={1}>
        <AppText role="heading" accessibilityRole="header">{t('Display')}</AppText>
        <Choice label={t('Time format')} value={suite.values.timeFormat} options={options(SUITE_SETTINGS.timeFormat.options)} onChange={value => save(suite.set('timeFormat', value))} />
        <Choice label={t('Clock shows')} value={values['clock.face']} options={options(CLOCK_SETTINGS['clock.face'].options)} onChange={value => save(clock.set('clock.face', value))} />
      </Card>
      <Card index={2}>
        <AppText role="heading" accessibilityRole="header">{t('New alarms')}</AppText>
        <Choice label={t('Snooze')} value={values['clock.snooze']} options={options(CLOCK_SETTINGS['clock.snooze'].options)} onChange={value => save(clock.set('clock.snooze', value))} />
        <View style={{ marginHorizontal: -space.lg }}>
          <SwitchRow title={t('Vibrate')} value={values['clock.vibrate']} onChange={value => save(clock.set('clock.vibrate', value))} />
          <SwitchRow title={t('Solve a sum to stop')} value={values['clock.challenge']} onChange={value => save(clock.set('clock.challenge', value))} />
        </View>
      </Card>
      <Card index={3}>
        <AppText role="heading" accessibilityRole="header">{t('Alarm sound')}</AppText>
        <AlarmVolume value={values['clock.volume']} onChange={value => save(clock.set('clock.volume', value))} />
        <SoundChoice label={t('Sound for new alarms')} value={values['clock.sound']} onChange={value => save(clock.set('clock.sound', value))} />
        <OwnSounds />
      </Card>
      <Card index={4}>
        <AppText role="heading" accessibilityRole="header">{t('About')}</AppText>
        <AppText tone="muted">{t("Clock is one of Famora's personal tools. Only you can see your alarms, timers and cities. They work without a connection and follow you to your other devices.")}</AppText>
        <AppText tone="muted">{t('To bring over the old Clock app, open Clock in Famora on the web.')}</AppText>
      </Card>
    </>
  );
}
