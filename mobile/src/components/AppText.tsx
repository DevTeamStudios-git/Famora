import React from 'react';
import { Text, type TextProps } from 'react-native';
import { typeStyle, usePalette, type TypeRole } from '../theme';

/** Text in one of the five type roles, at the member's text size. */
export function AppText({
  role = 'body',
  tone = 'text',
  style,
  ...rest
}: Omit<TextProps, 'role'> & {
  role?: TypeRole;
  tone?: 'text' | 'muted' | 'primary' | 'danger';
}) {
  const c = usePalette();
  return <Text {...rest} style={[{ color: c[tone] }, typeStyle(role, c.fontScale), style]} />;
}
