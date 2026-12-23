import React from 'react';
import { Pressable } from 'react-native';
import { radius, TARGET, usePalette } from '../theme';
import { Icon, type IconName } from '../icons';

/** Square, icon-only control with a full touch target and an accessible name. */
export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  filled = false,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** The main action next to a field, such as send. */
  filled?: boolean;
  testID?: string;
}) {
  const c = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => ({
        width: TARGET,
        height: TARGET,
        borderRadius: radius.control,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: filled ? c.primary : pressed ? c.subtle : 'transparent',
        opacity: disabled ? 0.45 : filled && pressed ? 0.75 : 1,
      })}
    >
      <Icon name={icon} color={filled ? c.onPrimary : c.muted} />
    </Pressable>
  );
}
