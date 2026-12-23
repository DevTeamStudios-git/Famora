import React from 'react';
import { Pressable, View } from 'react-native';
import { radius, space, TARGET, usePalette } from '../theme';
import { t } from '../i18n';
import { Icon } from '../icons';
import { AppText } from './AppText';

/** Two to four views of the same content. More choices belong in chips. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  testID,
}: {
  /** Names the group for TalkBack. */
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Each segment gets `testID-value`. */
  testID?: string;
}) {
  const c = usePalette();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={{ flexDirection: 'row', borderRadius: radius.control, backgroundColor: c.subtle }}
    >
      {options.map(option => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            testID={testID ? `${testID}-${option.value}` : undefined}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: TARGET,
              padding: space.xs,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <View
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: space.xs,
                borderRadius: radius.chip,
                borderWidth: 1,
                borderColor: selected ? c.line : 'transparent',
                backgroundColor: selected ? c.surface : 'transparent',
              }}
            >
              <AppText
                role="secondary"
                tone={selected ? 'text' : 'muted'}
                style={{ textAlign: 'center', fontWeight: selected ? '600' : '400' }}
              >
                {option.label}
              </AppText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A filter or a small choice. The chip looks 36dp tall inside a 48dp target,
 * so neighbors on the next line never share a touch area.
 */
export function Chip({
  label,
  selected = false,
  onPress,
  removable = false,
  accessibilityLabel,
  testID,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  /** An active filter that a tap clears. */
  removable?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const c = usePalette();
  const active = selected || removable;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel ?? (removable ? t('Remove filter: {name}', { name: label }) : label)
      }
      accessibilityState={removable ? undefined : { selected }}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: TARGET,
        minWidth: TARGET,
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          minHeight: 36,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.xs,
          paddingHorizontal: space.md,
          paddingVertical: space.xs,
          borderRadius: radius.chip,
          borderWidth: 1,
          borderColor: active ? c.primary : c.line,
          backgroundColor: active ? c.tint : c.surface,
        }}
      >
        <AppText
          role="secondary"
          style={{ color: active ? c.onTint : c.text, fontWeight: active ? '600' : '400' }}
        >
          {label}
        </AppText>
        {removable ? <Icon name="close" color={c.onTint} size={16} /> : null}
      </View>
    </Pressable>
  );
}
