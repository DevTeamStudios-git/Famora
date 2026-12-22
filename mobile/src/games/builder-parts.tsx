import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useClient } from '../client';
import { translateIssue, type PublishIssue } from '../builder';
import { t } from '../i18n';
import { pickFile } from '../native';
import { Button, Label, notifyError, radius, styles, usePalette } from '../ui';
import { QuizIcon, type QuizIconName } from './icons';
import { Chip, IconAction } from './library';

// Controls shared by the quiz builder's overview and question screens.

export const tr = (key: string, vars?: Record<string, string | number>) => t(key, vars);

/** Picks an image from the device and uploads it for this family's quizzes. */
export function useImageUpload(onImage: (image: { path: string; url: string }) => void) {
  const { games } = useClient();
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    setBusy(true);
    try {
      const file = await pickFile();
      if (!file) return;
      if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type))
        throw new Error(t('Use a PNG, JPEG, WebP or GIF image.'));
      if (file.size > 4 * 1024 * 1024) throw new Error(t('Images must be 4 MB or smaller.'));
      onImage(await games.uploadImage(file));
    } catch (problem) {
      notifyError(problem);
    } finally {
      setBusy(false);
    }
  };
  return { busy, pick: () => void pick() };
}

/** The bar at the top of each builder screen. */
export function TopBar({ children }: { children: React.ReactNode }) {
  const c = usePalette();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 56,
        paddingHorizontal: 12,
        paddingVertical: 5,
        borderBottomWidth: 1,
        borderBottomColor: c.line,
        backgroundColor: c.surface,
      }}
    >
      {children}
    </View>
  );
}

/** A panel that rises from the bottom, above the keyboard when it is open. */
export function BottomSheet({
  title,
  focus,
  onClose,
  children,
}: {
  title: string;
  /** The field to type in as soon as the sheet opens. */
  focus?: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const c = usePalette();
  return (
    <Modal
      transparent
      animationType={c.reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      // Not autoFocus: Android only opens the keyboard once the window is up.
      onShow={() => {
        if (!focus) return;
        setTimeout(() => focus.current?.focus(), 100);
        // A slow phone may not have been ready yet: ask once more.
        setTimeout(() => {
          if (Keyboard.isVisible()) return;
          focus.current?.blur();
          focus.current?.focus();
        }, 800);
      }}
      supportedOrientations={['portrait', 'landscape']}
    >
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: '#141813aa' }}>
        <SafeAreaView
          edges={['top', 'left', 'right']}
          style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Close')}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            style={{
              width: '100%',
              maxWidth: 560,
              maxHeight: '94%',
              backgroundColor: c.surface,
              borderTopLeftRadius: radius.panel,
              borderTopRightRadius: radius.panel,
            }}
          >
            <SafeAreaView edges={['bottom']} style={{ flexShrink: 1 }}>
              <View style={[styles.row, { paddingLeft: 20, paddingRight: 8, paddingTop: 8 }]}>
                <Text
                  accessibilityRole="header"
                  style={{ flex: 1, color: c.text, fontSize: 19 * c.fontScale, fontWeight: '500' }}
                >
                  {title}
                </Text>
                <Button quiet testID="sheet-done" onPress={onClose}>
                  {t('Done')}
                </Button>
              </View>
              <ScrollView
                style={{ flexGrow: 0, flexShrink: 1 }}
                contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 18, gap: 14 }}
                keyboardShouldPersistTaps="handled"
              >
                {children}
              </ScrollView>
            </SafeAreaView>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** One line of a menu or picker sheet. */
export function MenuRow({
  icon,
  label,
  value,
  selected,
  danger = false,
  disabled = false,
  testID,
  onPress,
}: {
  icon?: QuizIconName;
  label: string;
  /** The current setting, shown at the end of the line. */
  value?: string;
  /** Set for rows that pick one of several choices. */
  selected?: boolean;
  danger?: boolean;
  disabled?: boolean;
  testID?: string;
  onPress: () => void;
}) {
  const c = usePalette();
  const color = danger ? c.danger : c.text;
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'radio'}
      accessibilityState={selected === undefined ? { disabled } : { disabled, checked: selected }}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: 8,
        borderRadius: radius.control,
        backgroundColor: pressed ? c.subtle : selected ? c.tint : 'transparent',
        opacity: disabled ? 0.4 : 1,
      })}
    >
      {icon ? <QuizIcon name={icon} color={danger ? c.danger : c.muted} /> : null}
      <Text style={{ flex: 1, color, fontSize: 16 * c.fontScale }}>{label}</Text>
      {value ? (
        <Text numberOfLines={1} style={{ maxWidth: '45%', color: c.muted, fontSize: 14 * c.fontScale }}>
          {value}
        </Text>
      ) : null}
      {selected ? <QuizIcon name="check" color={c.primary} /> : null}
    </Pressable>
  );
}

/** A large picture area: tap it to add an image, or replace and remove the one it shows. */
export function MediaBox({
  label,
  url,
  busy,
  fit = 'cover',
  style,
  testID,
  onPick,
  onRemove,
}: {
  label: string;
  url: string | null;
  busy: boolean;
  fit?: 'cover' | 'contain';
  style?: StyleProp<ViewStyle>;
  testID?: string;
  onPick: () => void;
  onRemove: () => void;
}) {
  const c = usePalette();
  const action = busy ? t('Uploading…') : url ? t('Replace image') : t('Add image');
  const box: ViewStyle = {
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.subtle,
    overflow: 'hidden',
  };
  if (!url)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${action}`}
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        testID={testID}
        onPress={onPick}
        style={({ pressed }) => [
          box,
          { alignItems: 'center', justifyContent: 'center', gap: 6, padding: 12, opacity: pressed || busy ? 0.7 : 1 },
          style,
        ]}
      >
        <QuizIcon name="image" color={c.muted} size={32} />
        <Text style={{ color: c.text, fontSize: 15 * c.fontScale, fontWeight: '500' }}>{action}</Text>
        <Text style={{ color: c.muted, fontSize: 12 * c.fontScale, textAlign: 'center' }}>
          {t('PNG, JPEG, WebP or GIF, up to 4 MB.')}
        </Text>
      </Pressable>
    );
  return (
    <View style={[box, style]}>
      <Image
        source={{ uri: url }}
        style={StyleSheet.absoluteFill}
        resizeMode={fit}
        accessible
        accessibilityLabel={label}
        accessibilityIgnoresInvertColors
      />
      <View
        style={{
          position: 'absolute',
          right: 8,
          bottom: 8,
          flexDirection: 'row',
          borderRadius: radius.control,
          borderWidth: 1,
          borderColor: c.line,
          backgroundColor: c.surface,
        }}
      >
        <IconAction compact icon="image" label={action} disabled={busy} testID={testID} onPress={onPick} />
        <IconAction compact icon="trash" label={t('Remove image')} danger disabled={busy} onPress={onRemove} />
      </View>
    </View>
  );
}

export function PresetPicker({
  value,
  presets,
  format,
  min,
  max,
  customLabel,
  testID,
  onChange,
}: {
  value: number;
  presets: readonly number[];
  format: (value: number) => string;
  min: number;
  max: number;
  customLabel: string;
  testID: string;
  onChange: (value: number) => void;
}) {
  const c = usePalette();
  const isPreset = presets.includes(value);
  const [custom, setCustom] = useState(!isPreset);
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    const next = Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  // Closing the sheet drops the field before it can lose focus: keep its number.
  const leave = useRef(commit);
  leave.current = commit;
  useEffect(() => () => leave.current(), []);
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.wrap}>
        {presets.map(preset => (
          <Chip
            key={preset}
            label={format(preset)}
            selected={!custom && value === preset}
            testID={`${testID}-${preset}`}
            onPress={() => {
              setCustom(false);
              onChange(preset);
            }}
          />
        ))}
        <Chip
          label={t('Custom')}
          selected={custom}
          testID={`${testID}-custom`}
          onPress={() => setCustom(true)}
        />
      </View>
      {custom ? (
        <View style={[styles.row, { gap: 8 }]}>
          <TextInput
            testID={`${testID}-input`}
            accessibilityLabel={customLabel}
            keyboardType="number-pad"
            value={draft}
            onChangeText={text => setDraft(text.replace(/[^0-9]/g, '').slice(0, 4))}
            onEndEditing={commit}
            onBlur={commit}
            style={{
              width: 110,
              backgroundColor: c.input,
              color: c.text,
              borderWidth: 1,
              borderColor: c.inputLine,
              borderRadius: radius.control,
              paddingHorizontal: 12,
              minHeight: 46,
              fontSize: 16 * c.fontScale,
            }}
          />
          <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
            {t('Between {min} and {max}', { min, max })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function Field({
  label,
  hint,
  value,
  max,
  multiline = false,
  placeholder,
  problem,
  testID,
  inputRef,
  onChange,
  onSubmit,
}: {
  label: string;
  hint?: string;
  value: string;
  max: number;
  multiline?: boolean;
  placeholder?: string;
  problem?: PublishIssue;
  testID?: string;
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  onChange: (value: string) => void;
  /** The keyboard's own Next/Done key, on one-line fields. */
  onSubmit?: () => void;
}) {
  const c = usePalette();
  return (
    <View style={{ gap: 6 }}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Label>
          {label}
          {hint ? <Text style={{ color: c.muted }}>{`  ${hint}`}</Text> : null}
        </Label>
        {value.length > max * 0.8 ? (
          <Text style={{ color: value.length >= max ? c.danger : c.muted, fontSize: 12 }}>
            {value.length}/{max}
          </Text>
        ) : null}
      </View>
      <TextInput
        ref={inputRef}
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={problem ? translateIssue(problem, tr) : undefined}
        value={value}
        maxLength={max}
        multiline={multiline}
        disableFullscreenUI
        submitBehavior={onSubmit ? 'submit' : undefined}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={c.muted}
        onChangeText={onChange}
        style={{
          backgroundColor: c.input,
          color: c.text,
          borderWidth: problem ? 2 : 1,
          borderColor: problem ? c.danger : c.inputLine,
          borderRadius: radius.control,
          paddingHorizontal: 14,
          paddingVertical: 12,
          fontSize: 16 * c.fontScale,
          minHeight: multiline ? 96 : 48,
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
      {problem ? (
        <Text style={{ color: c.danger, fontSize: 13 * c.fontScale }}>
          {translateIssue(problem, tr)}
        </Text>
      ) : null}
    </View>
  );
}
