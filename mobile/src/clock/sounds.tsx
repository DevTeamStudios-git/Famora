import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, TextInput, View } from 'react-native';
import { AppText, Button, IconButton, useSnackbar } from '../components';
import { t } from '../i18n';
import { pickFiles } from '../native';
import { toolsNative } from '../personal/native';
import { usePhoneStore, useRecords } from '../personal/PersonalProvider';
import { useToolSettings } from '../personal/settings';
import { CLOCK_SETTINGS } from '../personal/common/clock-settings';
import { radius, space, TARGET, usePalette } from '../theme';
import { notifyError } from '../ui';
import {
  OWN_FILE_BYTES, OWN_SOUNDS, PART_BYTES, SOUND_NAMES, cleanLabel, dropOwnSound, isOwnSound, ownSoundRecords, readOwnSound, soundName, stableId,
  type OwnSound, type Sound,
} from './common';
import { Choice } from './parts';

/** The member's own sounds, oldest first. */
function useOwnSounds() {
  const rows = useRecords('clock', 'sound');
  return useMemo(
    () =>
      (rows ?? [])
        .flatMap(({ id, data }) => {
          const info = readOwnSound(data);
          return info ? [{ ...info, id, sound: `own:${id}` as OwnSound }] : [];
        })
        .sort((a, b) => a.added - b.added),
    [rows],
  );
}

/** Plays a sound for a moment, as loud as an alarm. */
function useListen() {
  const volume = useToolSettings(CLOCK_SETTINGS).values['clock.volume'];
  const [playing, setPlaying] = useState<Sound | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const quiet = () => void toolsNative?.previewSound('', 0).catch(() => {});
  const stop = () => {
    clearTimeout(timer.current);
    setPlaying(null);
    quiet();
  };
  const play = (sound: Sound, percent = volume) => {
    clearTimeout(timer.current);
    setPlaying(sound);
    void toolsNative?.previewSound(sound, percent).catch(() => {});
    timer.current = setTimeout(stop, isOwnSound(sound) ? 8000 : 3000);
  };
  // Only when it played something, as another list may be playing now.
  const mine = useRef(false);
  useEffect(() => {
    mine.current = playing !== null;
  }, [playing]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (mine.current) quiet();
    },
    [],
  );
  return { playing, play, stop };
}

function useAddSound(onAdd?: (sound: OwnSound) => void) {
  const store = usePhoneStore();
  const show = useSnackbar();
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!store || !toolsNative) return;
    setBusy(true);
    try {
      const [file] = await pickFiles(false, OWN_FILE_BYTES);
      if (!file) return;
      if (!file.uri) throw new Error(t('This file is too large.'));
      const read: { ms: number; cut: boolean; parts: string[] } = JSON.parse(
        await toolsNative.readSound(file.uri, PART_BYTES).catch(problem => {
          throw new Error(problem?.code === 'SILENT' ? t('There is no sound in this file.') : t('This file is not a sound Famora can read.'));
        }),
      );
      const now = Date.now();
      const id = stableId(`${now}/${Math.random()}/${Math.random()}`);
      await store.edit(ownSoundRecords(id, soundName(file.name), read.ms, read.parts, now));
      show({ message: read.cut ? t('Sound added. Only its first 30 seconds are used.') : t('Sound added.') });
      onAdd?.(`own:${id}`);
    } catch (problem) {
      notifyError(problem);
    } finally {
      setBusy(false);
    }
  };
  return { busy, add: () => void add() };
}

/** Built-in and own sounds; each plays when it is chosen. */
export function SoundChoice({ label = t('Sound'), value, onChange }: { label?: string; value: Sound; onChange: (sound: Sound) => void }) {
  const own = useOwnSounds();
  const { play } = useListen();
  // One that was deleted rings as the first of the list.
  const shown = isOwnSound(value) && !own.some(item => item.sound === value) ? 'digital' : value;
  const choose = (sound: Sound) => {
    onChange(sound);
    play(sound);
  };
  const { busy, add } = useAddSound(choose);
  return (
    <View style={{ gap: space.sm }}>
      <Choice
        label={label} value={shown} onChange={choose}
        options={[...SOUND_NAMES.map(([sound, name]) => [sound as Sound, t(name)] as const), ...own.map(item => [item.sound as Sound, `♪ ${item.name || t('Your sound')}`] as const)]}
      />
      {own.length < OWN_SOUNDS ? <Button variant="tonal" icon="plus" disabled={busy} onPress={add}>{busy ? t('Adding…') : t('Add your own sound')}</Button> : null}
    </View>
  );
}

const STEP = 10;
const steps = Array.from({ length: 10 }, (_, i) => (i + 1) * STEP);
/** How loud alarms are; every change is heard at once. */
export function AlarmVolume({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const c = usePalette();
  const sound = useToolSettings(CLOCK_SETTINGS).values['clock.sound'];
  const { play } = useListen();
  const width = useRef(0);
  const set = (next: number) => {
    const clean = Math.min(100, Math.max(STEP, next));
    if (clean !== value) onChange(clean);
    play(sound, clean);
  };
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <AppText role="secondary" style={{ fontWeight: '600' }}>{t('Alarm volume')}</AppText>
        <AppText role="secondary" tone="muted">{value}%</AppText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <IconButton icon="chevron-left" label={t('Quieter')} disabled={value <= STEP} onPress={() => set(value - STEP)} />
        <Pressable
          testID="alarm-volume" accessibilityRole="adjustable" accessibilityLabel={t('Alarm volume')} accessibilityValue={{ min: STEP, max: 100, now: value, text: `${value}%` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={event => set(value + (event.nativeEvent.actionName === 'increment' ? STEP : -STEP))}
          onLayout={event => { width.current = event.nativeEvent.layout.width; }}
          onPress={event => { if (width.current) set(Math.ceil((event.nativeEvent.locationX / width.current) * 10) * STEP); }}
          style={{ flex: 1, height: TARGET, flexDirection: 'row', alignItems: 'center', gap: 3 }}
        >
          {steps.map(step => (
            <View key={step} pointerEvents="none" style={{ flex: 1, height: 8 + step * 0.24, borderRadius: 3, backgroundColor: step <= value ? c.primary : c.line }} />
          ))}
        </Pressable>
        <IconButton icon="chevron-right" label={t('Louder')} disabled={value >= 100} onPress={() => set(value + STEP)} />
      </View>
      <AppText role="caption" tone="muted">{t("Alarms use this instead of the phone's own alarm volume, which comes back afterwards.")}</AppText>
    </View>
  );
}

/** Naming and deleting own sounds. */
export function OwnSounds() {
  const c = usePalette();
  const store = usePhoneStore();
  const own = useOwnSounds();
  const { playing, play, stop } = useListen();
  const [draft, setDraft] = useState<{ id: string; name: string } | null>(null);
  const rename = () => {
    const name = cleanLabel(draft?.name);
    if (draft && name) store?.edit([{ id: draft.id, tool: 'clock', kind: 'sound', change: data => data && { ...data, name } }]).catch(notifyError);
    setDraft(null);
  };
  const remove = (item: (typeof own)[number]) =>
    Alert.alert(t('Delete this sound?'), t('Alarms and timers that use it will ring with “Digital”.'), [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Delete'), style: 'destructive',
        onPress: () => {
          stop();
          store?.edit(dropOwnSound(item.id, item.parts)).catch(notifyError);
        },
      },
    ]);
  return (
    <View style={{ gap: space.xs }}>
      <AppText role="secondary" style={{ fontWeight: '600' }}>{t('Your sounds')}</AppText>
      <AppText role="caption" tone="muted">{t('Up to {count} sounds of 30 seconds. They are saved to your account and also ring without a connection.', { count: OWN_SOUNDS })}</AppText>
      {own.map(item => (
        <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <TextInput
            accessibilityLabel={`${t('Name')}: ${item.name}`} value={draft?.id === item.id ? draft.name : item.name} maxLength={60} returnKeyType="done"
            onChangeText={name => setDraft({ id: item.id, name })} onEndEditing={rename}
            style={{ flex: 1, minHeight: TARGET, paddingHorizontal: space.md, color: c.text, backgroundColor: c.input, borderWidth: 1, borderColor: c.inputLine, borderRadius: radius.control }}
          />
          <AppText role="caption" tone="muted">{t('{count} s', { count: Math.max(1, Math.round(item.ms / 1000)) })}</AppText>
          <IconButton icon={playing === item.sound ? 'stop' : 'play'} label={`${playing === item.sound ? t('Stop') : t('Listen')}: ${item.name}`} onPress={() => (playing === item.sound ? stop() : play(item.sound))} />
          <IconButton icon="trash" label={`${t('Delete')}: ${item.name}`} onPress={() => remove(item)} />
        </View>
      ))}
    </View>
  );
}
