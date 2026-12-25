import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, TextInput, View } from 'react-native';
import { AppText, Chip } from '../components';
import { Icon, type IconName } from '../icons';
import { t } from '../i18n';
import { radius, space, TARGET, usePalette } from '../theme';
import { SNOOZES, SOUNDS, step, type Sound } from './common';
import { toolsNative } from '../personal/native';

/** Off when the member or the phone asks for less movement. */
export function useMotion() {
  const { reducedMotion } = usePalette();
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled?.()?.then(setReduced, () => {});
    const change = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduced);
    return () => change?.remove?.();
  }, []);
  return !reducedMotion && !reduced;
}

/** A surface that rises into place. */
export function Card({ children, index = 0, style }: { children: React.ReactNode; index?: number; style?: object }) {
  const c = usePalette();
  const motion = useMotion();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const rise = Animated.timing(shown, { toValue: 1, duration: motion ? 320 : 0, delay: motion ? Math.min(index, 8) * 45 : 0, useNativeDriver: true });
    rise.start();
    return () => rise.stop();
  }, [shown, motion, index]);
  return (
    <Animated.View
      style={[
        {
          backgroundColor: c.surface, borderRadius: radius.card, borderWidth: 1, borderColor: c.line, padding: space.lg, gap: space.md,
          opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Large figures; only the ones that change move. TalkBack hears `label` instead. */
export function Digits({ text, size, label, color }: { text: string; size: number; label?: string; color?: string }) {
  return (
    <View accessible={!!label} accessibilityLabel={label} importantForAccessibility={label ? 'yes' : 'no-hide-descendants'} style={{ flexDirection: 'row', justifyContent: 'center' }}>
      {[...text].map((char, index) => (
        <Digit key={text.length - index} char={char} size={size} color={color} />
      ))}
    </View>
  );
}
function Digit({ char, size, color }: { char: string; size: number; color?: string }) {
  const c = usePalette();
  const motion = useMotion();
  const [roll] = useState(() => new Animated.Value(1));
  const last = useRef(char);
  useEffect(() => {
    if (last.current === char) return;
    last.current = char;
    if (!motion) return;
    roll.setValue(0);
    Animated.spring(roll, { toValue: 1, speed: 26, bounciness: 7, useNativeDriver: true }).start();
  }, [char, motion, roll]);
  return (
    <Animated.Text
      allowFontScaling={false}
      style={{
        color: color ?? c.text, fontSize: size, lineHeight: size * 1.14, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -size * 0.02,
        opacity: roll, transform: [{ translateY: roll.interpolate({ inputRange: [0, 1], outputRange: [size * 0.28, 0] }) }],
      }}
    >
      {char}
    </Animated.Text>
  );
}

/** One part of a time: type it, or use the buttons. */
export function Part({ label, value, max, shown, read, disabled = false, onChange }: {
  label: string; value: number; max: number; shown?: string; read: (text: string) => number | null; disabled?: boolean; onChange: (value: number) => void;
}) {
  const c = usePalette();
  const [draft, setDraft] = useState<string | null>(null);
  const text = shown ?? String(value).padStart(2, '0');
  const move = (by: number) => {
    setDraft(null);
    onChange(step(value, by, max));
  };
  const button = (by: number, icon: IconName, name: string) => (
    <Pressable
      accessibilityRole="button" accessibilityLabel={t(name, { name: label })} accessibilityState={{ disabled }} disabled={disabled} onPress={() => move(by)}
      style={({ pressed }) => ({ width: 72, height: TARGET, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, backgroundColor: pressed ? c.subtle : 'transparent' })}
    >
      <Icon name={icon} color={c.muted} />
    </Pressable>
  );
  return (
    <View style={{ alignItems: 'center', opacity: disabled ? 0.55 : 1 }}>
      {button(1, 'chevron-up', MORE)}
      <TextInput
        accessibilityLabel={label} editable={!disabled} keyboardType="number-pad" selectTextOnFocus maxLength={3} value={draft ?? text}
        onChangeText={typed => {
          const clean = typed.replace(/\D/g, '').slice(-2);
          setDraft(clean);
          const number = read(clean);
          if (number !== null) onChange(number);
        }}
        onBlur={() => setDraft(null)}
        style={{ width: 76, height: 64, padding: 0, textAlign: 'center', fontSize: 32, fontWeight: '700', color: c.text, backgroundColor: c.input, borderWidth: 1, borderColor: c.inputLine, borderRadius: radius.control }}
      />
      {button(-1, 'chevron-down', LESS)}
      <AppText role="caption" tone="muted" importantForAccessibility="no">{label}</AppText>
    </View>
  );
}
const tKey = (key: string) => key;
const MORE = tKey('{name}: more');
const LESS = tKey('{name}: less');

export function Choice<T extends string | number>({ label, options, value, disabled = false, onChange }: {
  label: string; options: readonly (readonly [T, string])[]; value: T; disabled?: boolean; onChange: (value: T) => void;
}) {
  return (
    <View style={{ gap: space.xs }} accessibilityLabel={label}>
      <AppText role="secondary" style={{ fontWeight: '600' }}>{label}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm, opacity: disabled ? 0.5 : 1 }}>
        {options.map(([option, text]) => (
          <Chip key={option} label={text} selected={option === value} accessibilityLabel={`${label}: ${text}`} onPress={() => { if (!disabled) onChange(option); }} />
        ))}
      </View>
    </View>
  );
}
export const snoozeOptions = (current: number) =>
  [...new Set<number>([...SNOOZES, current])].sort((a, b) => a - b).map(minutes => [minutes, minutes ? t('{minutes} min', { minutes }) : t('Off')] as const);

/** Plays each sound when it is chosen, for a moment. */
export function SoundChoice({ value, onChange }: { value: Sound; onChange: (sound: Sound) => void }) {
  const names: Record<Sound, string> = { digital: t('Digital'), classic: t('Classic'), gentle: t('Gentle'), loud: t('Loud') };
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const quiet = () => void toolsNative?.previewSound('').catch(() => {});
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      void toolsNative?.previewSound('').catch(() => {});
    },
    [],
  );
  return (
    <Choice
      label={t('Sound')} value={value} options={SOUNDS.map(sound => [sound, names[sound]] as const)}
      onChange={sound => {
        onChange(sound);
        clearTimeout(timer.current);
        void toolsNative?.previewSound(sound).catch(() => {});
        timer.current = setTimeout(quiet, 3000);
      }}
    />
  );
}
