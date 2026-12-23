import React from 'react';
import { KeyboardAvoidingView, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { usePalette } from '../theme';
import { Page } from './Page';
import { useKeyboardOpen } from './useKeyboardOpen';

/**
 * A screen under its app bar: safe area, gutter, and pull to refresh. Direct
 * children are sections. It also makes room for the keyboard: Android draws the
 * app edge to edge, so `adjustResize` alone no longer shrinks the window.
 * Pass `scroll={false}` when the content is its own list.
 */
export function Screen({
  bar,
  fab,
  children,
  scroll = true,
  onRefresh,
  edges = ['top', 'left', 'right', 'bottom'],
}: {
  bar?: React.ReactNode;
  fab?: React.ReactNode;
  children: React.ReactNode;
  scroll?: boolean;
  onRefresh?: () => Promise<unknown>;
  /** Leave out the sides a parent or a tab bar already keeps clear. */
  edges?: readonly Edge[];
}) {
  const c = usePalette();
  const typing = useKeyboardOpen();
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.background }}>
      <SafeAreaView
        // The keyboard already covers the system bar at the bottom.
        edges={typing ? edges.filter(edge => edge !== 'bottom') : edges}
        style={{ flex: 1 }}>
        {bar}
        {scroll ? (
          <Page fab={fab} onRefresh={onRefresh}>
            {children}
          </Page>
        ) : (
          <View style={{ flex: 1 }}>
            {children}
            {typing ? null : fab}
          </View>
        )}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
