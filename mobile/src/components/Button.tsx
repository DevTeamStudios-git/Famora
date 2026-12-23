import React from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { radius, space, TARGET, usePalette, type Palette } from '../theme';
import { Icon, type IconName } from '../icons';
import { AppText } from './AppText';

/** `destructiveText` is the quiet form, for a delete next to other actions. */
export type ButtonVariant = 'primary' | 'tonal' | 'text' | 'destructive' | 'destructiveText';

const colors = (c: Palette): Record<ButtonVariant, { fill: string; ink: string }> => ({
  primary: { fill: c.primary, ink: c.onPrimary },
  tonal: { fill: c.subtle, ink: c.text },
  text: { fill: 'transparent', ink: c.primary },
  destructive: { fill: c.danger, ink: c.onDanger },
  destructiveText: { fill: 'transparent', ink: c.danger },
});

/** Use one primary button per screen. */
export function Button({
  children,
  onPress,
  variant = 'primary',
  icon,
  disabled = false,
  testID,
  accessibilityLabel,
  style,
}: {
  children: React.ReactNode;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const c = usePalette();
  const { fill, ink } = colors(c)[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: TARGET,
          minWidth: TARGET,
          flexDirection: 'row',
          gap: space.sm,
          borderRadius: radius.control,
          paddingHorizontal: space.lg,
          paddingVertical: space.sm,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: fill,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {icon ? <Icon name={icon} color={ink} /> : null}
      <AppText style={{ color: ink, fontWeight: '600', textAlign: 'center', flexShrink: 1 }}>
        {children}
      </AppText>
    </Pressable>
  );
}
