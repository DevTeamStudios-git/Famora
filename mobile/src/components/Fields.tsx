import React, { useState } from 'react';
import { Pressable, TextInput, useWindowDimensions, View, type TextInputProps } from 'react-native';
import { radius, space, TARGET, typeStyle, usePalette } from '../theme';
import { t } from '../i18n';
import { Icon, type IconName } from '../icons';
import { AppText } from './AppText';
import { IconButton } from './IconButton';

type InputRef = React.Ref<React.ComponentRef<typeof TextInput>>;

/** What is wrong with a field, or else what helps to fill it in. */
export function FieldNote({ error, hint }: { error?: string; hint?: string }) {
  return error ? (
    <AppText role="secondary" tone="danger" accessibilityLiveRegion="polite">
      {error}
    </AppText>
  ) : hint ? (
    <AppText role="secondary" tone="muted">
      {hint}
    </AppText>
  ) : null;
}

/** Looks like a text field, but opens something to choose from. */
export function PickerField({
  label,
  value,
  placeholder = t('Choose'),
  icon = 'chevron-down',
  hint,
  error,
  onPress,
  testID,
  children,
}: {
  label: string;
  value?: string;
  placeholder?: string;
  icon?: IconName;
  hint?: string;
  error?: string;
  onPress: () => void;
  testID?: string;
  /** Extra actions, such as clearing the choice. */
  children?: React.ReactNode;
}) {
  const c = usePalette();
  return (
    <View style={{ gap: space.xs }}>
      <AppText role="secondary">{label}</AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value || placeholder}`}
        accessibilityHint={error || hint}
        testID={testID}
        onPress={onPress}
        style={({ pressed }) => ({
          backgroundColor: pressed ? c.subtle : c.input,
          borderRadius: radius.control,
          paddingHorizontal: space.md - (error ? 1 : 0),
          paddingVertical: space.sm - (error ? 1 : 0),
          minHeight: TARGET,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          borderWidth: error ? 2 : 1,
          borderColor: error ? c.danger : c.inputLine,
        })}
      >
        <AppText tone={value ? 'text' : 'muted'} style={{ flex: 1 }}>
          {value || placeholder}
        </AppText>
        <Icon name={icon} color={c.muted} />
      </Pressable>
      <FieldNote error={error} hint={hint} />
      {children}
    </View>
  );
}

/** A labelled field, with its error shown and announced right below it. */
export function TextField({
  label,
  hint,
  error,
  multiline = false,
  growTo,
  placeholder,
  keyboardType,
  inputRef,
  onFocus,
  onBlur,
  ...rest
}: Omit<TextInputProps, 'style' | 'onChangeText' | 'value'> & {
  label?: string;
  hint?: string;
  error?: string;
  value: string;
  onChangeText: (value: string) => void;
  inputRef?: InputRef;
  /** Starts as one line and grows with the text up to this many. */
  growTo?: number;
}) {
  const c = usePalette();
  const system = useWindowDimensions().fontScale;
  const [focused, setFocused] = useState(false);
  const thick = focused || Boolean(error);
  const { fontSize, lineHeight } = typeStyle('body', c.fontScale);
  return (
    <View style={{ gap: space.xs }}>
      {label ? <AppText role="secondary">{label}</AppText> : null}
      <TextInput
        autoCapitalize={
          keyboardType === 'email-address' || keyboardType === 'url' ? 'none' : 'sentences'
        }
        {...rest}
        ref={inputRef}
        accessibilityLabel={rest.accessibilityLabel || label || placeholder}
        accessibilityHint={error || hint}
        multiline={multiline || Boolean(growTo)}
        placeholder={placeholder}
        placeholderTextColor={c.muted}
        keyboardType={keyboardType}
        onFocus={event => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={event => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={{
          fontSize,
          backgroundColor: c.input,
          color: c.text,
          borderWidth: thick ? 2 : 1,
          borderColor: error ? c.danger : focused ? c.primary : c.inputLine,
          borderRadius: radius.control,
          // Gives back what the thicker border takes, so the text stays put.
          paddingHorizontal: space.md - (thick ? 1 : 0),
          paddingVertical: space.sm - (thick ? 1 : 0),
          minHeight: multiline ? 120 : TARGET,
          maxHeight: growTo ? Number(lineHeight) * system * growTo + space.lg : undefined,
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
      <FieldNote error={error} hint={hint} />
    </View>
  );
}

export function SearchField({
  value,
  onChangeText,
  placeholder = t('Search'),
  autoFocus = false,
  onSubmit,
  inputRef,
  testID,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  onSubmit?: () => void;
  inputRef?: InputRef;
  testID?: string;
}) {
  const c = usePalette();
  const { fontSize } = typeStyle('body', c.fontScale);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: TARGET,
        paddingLeft: space.md,
        borderRadius: radius.control,
        backgroundColor: c.subtle,
      }}
    >
      <Icon name="search" color={c.muted} />
      <TextInput
        ref={inputRef}
        testID={testID}
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.muted}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        style={{
          fontSize,
          flex: 1,
          minHeight: TARGET,
          paddingHorizontal: space.sm,
          paddingVertical: space.sm,
          color: c.text,
        }}
      />
      {value ? (
        <IconButton icon="close" label={t('Clear search')} onPress={() => onChangeText('')} />
      ) : null}
    </View>
  );
}
