import React from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { CONTENT_WIDTH, space, usePalette } from '../theme';
import { useKeyboardOpen } from './useKeyboardOpen';
import { usePull } from './usePull';

/**
 * The scrolling content under the shell's app bar: gutter, reading width, pull
 * to refresh and room for a FAB. Direct children are sections.
 */
export function Page({
  fab,
  onRefresh,
  children,
}: {
  fab?: React.ReactNode;
  onRefresh?: () => Promise<unknown>;
  children: React.ReactNode;
}) {
  const c = usePalette();
  const typing = useKeyboardOpen();
  const pull = usePull(onRefresh);
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              {...pull}
              colors={[c.primary]}
              progressBackgroundColor={c.surface}
            />
          ) : undefined
        }
        contentContainerStyle={{
          width: '100%',
          maxWidth: CONTENT_WIDTH,
          alignSelf: 'center',
          paddingHorizontal: space.lg,
          paddingTop: space.sm,
          // Leaves the last row clear of the FAB.
          paddingBottom: fab ? 96 : space.xxl,
          gap: space.xl,
        }}
      >
        {children}
      </ScrollView>
      {/* Out of the way while typing, so it never covers a field. */}
      {typing ? null : fab}
    </View>
  );
}
