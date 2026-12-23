import React, { useState } from 'react';
import { TextInput, useWindowDimensions, View, type TextInputProps } from 'react-native';
import { radius, space, TARGET, typeStyle, usePalette } from '../theme';
import { t } from '../i18n';
import { Icon } from '../icons';
import { AppText } from './AppText';
import { IconButton } from './IconButton';

type InputRef = React.Ref<React.ComponentRef<typeof TextInput>>;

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
      {error ? (
        <AppText role="secondary" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : hint ? (
        <AppText role="secondary" tone="muted">
          {hint}
        </AppText>
      ) : null}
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
