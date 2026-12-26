import React, { useMemo, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';
import { AppText, BottomSheet, Button, Chip, EmptyState, SwitchRow, TextField, useSnackbar } from '../components';
import { t } from '../i18n';
import { usePhoneStore, useRecords } from '../personal/PersonalProvider';
import { useToolSettings } from '../personal/settings';
import { CLOCK_SETTINGS } from '../personal/common/clock-settings';
import { radius, space, TARGET, usePalette } from '../theme';
import {
  LABEL_LIMIT, REPEATS, alarmProblem, deviceZone, isActive, nextRing, readAlarm, saveAlarm, shownHour, stableId, switchAlarm, typedHour, typedNumber, withHalf,
  type Alarm, type Repeat, type SavedAlarm,
} from './common';
import { leftText, useNow, type ClockFormat } from './format';
import { Choice, Part, snoozeOptions, useMotion } from './parts';
import { SoundChoice } from './sounds';

const repeatNames = (): Record<Repeat, string> => ({
  once: t('Once'), daily: t('Every day'), weekdays: t('Weekdays'), weekends: t('Weekends'), custom: t('Custom'),
});
export function useAlarms(): SavedAlarm[] | undefined {
  const rows = useRecords('clock', 'alarm');
  return useMemo(
    () => rows?.flatMap(({ id, data }) => { const alarm = readAlarm(data); return alarm ? [{ id, ...alarm }] : []; }),
    [rows],
  );
}

type Editing = { id: string; before: Alarm | null; draft: Alarm };
export function AlarmsView({ format }: { format: ClockFormat }) {
  const c = usePalette();
  const store = usePhoneStore();
  const show = useSnackbar();
  const alarms = useAlarms();
  const now = useNow(10_000);
  const zone = deviceZone();
  const motion = useMotion();
  const { values } = useToolSettings(CLOCK_SETTINGS);
  const [editing, setEditing] = useState<Editing | null>(null);
  const failed = () => show({ message: t('Your change could not be saved on this device.') });
  const place = { tool: 'clock', kind: 'alarm' } as const;

  const add = () => {
    const at = Date.now();
    setEditing({
      id: stableId(`${at}/${Math.random()}/${Math.random()}`),
      before: null,
      draft: readAlarm({
        hour: (new Date(at).getHours() + 1) % 24, minute: 0, repeat: 'once', on: true, sound: values['clock.sound'],
        snooze: Number(values['clock.snooze']), vibrate: values['clock.vibrate'], challenge: values['clock.challenge'] ? 'maths' : 'none',
      })!,
    });
  };
  const rings = (alarm: Alarm, at: number) => {
    const next = nextRing(alarm, at, zone);
    if (next) show({ message: t('Rings in {time}', { time: leftText(next - at) }) });
  };
  const save = async ({ id, before }: Editing, draft: Alarm) => {
    const at = Date.now();
    let saved = draft;
    try {
      await store!.edit([{ id, ...place, change: data => ({ ...data, ...(saved = saveAlarm(readAlarm(data) ?? before, draft, at, zone)) }) }]);
      setEditing(null);
      rings(saved, at);
    } catch {
      setEditing(null);
      failed();
    }
  };
  const turn = ({ id, ...alarm }: SavedAlarm, on: boolean) => {
    if (on && alarmProblem(alarm)) return setEditing({ id, before: alarm, draft: alarm });
    const at = Date.now();
    store!.edit([{ id, ...place, change: data => { const read = readAlarm(data); return read ? { ...data, ...switchAlarm(read, on, at, zone) } : data; } }]).catch(failed);
    if (on) rings(switchAlarm(alarm, true, at, zone), at);
  };
  const remove = (id: string, alarm: Alarm) => {
    setEditing(null);
    store!.edit([{ id, ...place, change: () => null }]).then(
      () => show({ message: t('Alarm deleted'), action: { label: t('Undo'), onPress: () => void store!.edit([{ id, ...place, change: () => alarm }]).catch(failed) } }),
      failed,
    );
  };

  const sorted = [...(alarms ?? [])].sort((a, b) => a.hour - b.hour || a.minute - b.minute || a.id.localeCompare(b.id));
  return (
    <View style={{ gap: space.md }}>
      <Button icon="plus" onPress={add} testID="alarm-add">{t('Add alarm')}</Button>
      {alarms && !sorted.length ? <EmptyState icon="alarm" title={t('No alarms yet')} body={t('Alarms can ring on this phone, also when it is locked.')} /> : null}
      {sorted.map(alarm => {
        const { id, ...plain } = alarm;
        const active = isActive(alarm, now, zone);
        const next = nextRing(alarm, now, zone);
        const { digits, half } = format.wallParts(alarm.hour, alarm.minute);
        const repeat = alarm.repeat === 'custom'
          ? format.week.filter(day => alarm.days.includes(day)).map(day => format.dayName(day, 'short')).join(', ') || t('No days chosen')
          : repeatNames()[alarm.repeat];
        const detail = [repeat, alarm.challenge === 'maths' && t('Sum'), next && t('in {time}', { time: leftText(next - now) })].filter(Boolean).join(' · ');
        const name = [format.wallTime(alarm.hour, alarm.minute), alarm.label].filter(Boolean).join(', ');
        return (
          <View key={id} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: radius.card, paddingRight: space.md }}>
            <Pressable
              accessibilityRole="button" accessibilityLabel={[name, detail].join(', ')} accessibilityHint={t('Edit alarm')} testID={`alarm-${id}`}
              onPress={() => setEditing({ id, before: plain, draft: plain })}
              style={({ pressed }) => ({ flex: 1, padding: space.lg, opacity: pressed ? 0.6 : 1 })}
            >
              <AppText style={{ fontSize: 34, lineHeight: 40, fontWeight: active ? '700' : '400', color: active ? c.text : c.muted, fontVariant: ['tabular-nums'] }}>
                {digits}
                {half ? <AppText role="secondary" tone="muted"> {half}</AppText> : null}
              </AppText>
              {alarm.label ? <AppText style={{ fontWeight: '600' }}>{alarm.label}</AppText> : null}
              <AppText role="secondary" tone="muted">{detail}</AppText>
            </Pressable>
            <View style={{ minWidth: TARGET, minHeight: TARGET, justifyContent: 'center' }}>
              <Switch
                accessibilityLabel={name} value={active} onValueChange={on => turn(alarm, on)} testID={`alarm-switch-${id}`}
                hitSlop={12} trackColor={{ true: c.primary, false: c.line }} thumbColor={active ? c.onPrimary : c.muted}
              />
            </View>
          </View>
        );
      })}
      {editing ? (
        <BottomSheet title={editing.before ? t('Edit alarm') : t('New alarm')} closeLabel={t('Cancel')} onClose={() => setEditing(null)}>
          <Editor
            key={editing.id} first={editing.draft} format={format} motion={motion} onSave={draft => void save(editing, draft)}
            onDelete={editing.before ? () => remove(editing.id, editing.before!) : undefined}
          />
        </BottomSheet>
      ) : null}
    </View>
  );
}

function Editor({ first, format, onSave, onDelete }: { first: Alarm; format: ClockFormat; motion: boolean; onSave: (alarm: Alarm) => void; onDelete?: () => void }) {
  const [draft, setDraft] = useState(first);
  const [problem, setProblem] = useState(false);
  const set = (next: Partial<Alarm>) => {
    setProblem(false);
    setDraft(current => ({ ...current, ...next }));
  };
  const names = repeatNames();
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.sm }}>
        <Part label={t('Hours')} value={draft.hour} max={23} shown={String(shownHour(draft.hour, format.twelve)).padStart(2, '0')} read={text => typedHour(text, format.twelve, draft.hour)} onChange={hour => set({ hour })} />
        <Part label={t('Minutes')} value={draft.minute} max={59} read={text => typedNumber(text, 59)} onChange={minute => set({ minute })} />
        {format.twelve ? (
          <View>
            {[false, true].map(pm => <Chip key={String(pm)} label={pm ? 'PM' : 'AM'} selected={draft.hour >= 12 === pm} onPress={() => set({ hour: withHalf(draft.hour, pm) })} />)}
          </View>
        ) : null}
      </View>
      <TextField label={t('Name')} value={draft.label} maxLength={LABEL_LIMIT} placeholder={t('Wake up, gym, school…')} onChangeText={label => set({ label })} testID="alarm-name" />
      <Choice label={t('Repeat')} value={draft.repeat} options={REPEATS.map(value => [value, names[value]] as const)} onChange={repeat => set({ repeat })} />
      {draft.repeat === 'custom' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xs }}>
          {format.week.map(day => (
            <Chip
              key={day} label={format.dayName(day, 'short')} accessibilityLabel={format.dayName(day, 'long')} selected={draft.days.includes(day)}
              onPress={() => set({ days: draft.days.includes(day) ? draft.days.filter(other => other !== day) : [...draft.days, day] })}
            />
          ))}
        </View>
      ) : null}
      {problem ? <AppText tone="danger" accessibilityLiveRegion="assertive">{t('Choose at least one day.')}</AppText> : null}
      <SoundChoice value={draft.sound} onChange={sound => set({ sound })} />
      <Choice label={t('Snooze')} value={draft.snooze} options={snoozeOptions(draft.snooze)} onChange={snooze => set({ snooze })} />
      <View style={{ marginHorizontal: -space.lg }}>
        <SwitchRow title={t('Vibrate')} value={draft.vibrate} onChange={vibrate => set({ vibrate })} />
        <SwitchRow title={t('Solve a sum to stop')} value={draft.challenge === 'maths'} onChange={on => set({ challenge: on ? 'maths' : 'none' })} />
      </View>
      {onDelete && !first.on ? <AppText role="secondary" tone="muted">{t('This alarm is off. Saving does not turn it on.')}</AppText> : null}
      <Button testID="alarm-save" onPress={() => (alarmProblem(draft) ? setProblem(true) : onSave(draft))}>{t('Save')}</Button>
      {onDelete ? <Button variant="destructiveText" icon="trash" onPress={onDelete}>{t('Delete')}</Button> : null}
    </>
  );
}
