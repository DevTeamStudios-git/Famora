import React from 'react';
import { Pressable } from 'react-native';
import { elevation, radius, space, usePalette } from '../theme';
import { Icon, type IconName } from '../icons';
import { AppText } from './AppText';

/** The main action of a list screen. Pass it to `Screen` as `fab`. */
export function FAB({
  label,
  icon = 'plus',
  onPress,
  disabled = false,
  testID,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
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
        position: 'absolute',
        right: space.lg,
        bottom: space.lg,
        maxWidth: '80%',
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingLeft: space.lg,
        paddingRight: space.xl,
        paddingVertical: space.sm,
        borderRadius: radius.full,
        backgroundColor: c.primary,
        elevation: elevation.fab,
        // A solid color while pressed: opacity would show the shadow through.
        transform: [{ scale: pressed && !c.reducedMotion ? 0.97 : 1 }],
      })}
    >
      <Icon name={icon} color={c.onPrimary} />
      <AppText style={{ color: c.onPrimary, fontWeight: '600', flexShrink: 1 }}>{label}</AppText>
    </Pressable>
  );
}
