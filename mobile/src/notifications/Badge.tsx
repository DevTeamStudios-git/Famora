import React from 'react';
import { View } from 'react-native';
import { AppText } from '../components/AppText';
import { radius, usePalette } from '../theme';

/** How many are unread, on the corner of an icon. The control says it in words. */
export function Badge({ count, right = 2 }: { count: number; right?: number }) {
  const c = usePalette();
  if (!count) return null;
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{
        position: 'absolute',
        top: 2,
        right,
        minWidth: 20,
        paddingHorizontal: 4,
        borderRadius: radius.full,
        alignItems: 'center',
        backgroundColor: c.primary,
      }}
    >
      <AppText role="caption" allowFontScaling={false} style={{ color: c.onPrimary, fontWeight: '600' }}>
        {count > 99 ? '99+' : count}
      </AppText>
    </View>
  );
}
