import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../components';
import { t } from '../i18n';
import { Icon } from '../icons';
import { Badge } from '../notifications/Badge';
import { radius, space, usePalette } from '../theme';
import type { Tab } from './routes';

export function TabBar({
  tabs,
  active,
  unread = 0,
  onSelect,
}: {
  tabs: readonly Tab[];
  active: string;
  /** Unread notifications, which are found under More. */
  unread?: number;
  onSelect: (tab: Tab) => void;
}) {
  const c = usePalette();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        paddingHorizontal: space.xs,
        borderTopWidth: 1,
        borderTopColor: c.line,
        backgroundColor: c.background,
      }}
    >
      {tabs.map(tab => {
        const selected = tab.key === active;
        const count = tab.key === 'more' ? unread : 0;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityLabel={
              count ? `${tab.label}. ${t('Notifications, {count} unread', { count })}` : tab.label
            }
            accessibilityState={{ selected }}
            testID={`tab-${tab.key}`}
            onPress={() => onSelect(tab)}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: 64,
              alignItems: 'center',
              justifyContent: 'center',
              gap: space.xs,
              paddingVertical: c.compact ? space.xs : space.sm,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <View
              style={{
                width: 56,
                height: 32,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {/* Its own view: Android loses the rounding when only the color changes. */}
              {selected ? (
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    { borderRadius: radius.full, backgroundColor: c.tint },
                  ]}
                />
              ) : null}
              <Icon name={tab.icon} color={selected ? c.onTint : c.muted} />
              {/* Clear of the three dots of More. */}
              <Badge count={count} right={-6} />
            </View>
            <AppText
              role="caption"
              tone={selected ? 'text' : 'muted'}
              numberOfLines={1}
              // Five tabs share the width, so very large system text stops here.
              maxFontSizeMultiplier={1.3}
              style={selected ? { fontWeight: '600' } : undefined}
            >
              {tab.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
