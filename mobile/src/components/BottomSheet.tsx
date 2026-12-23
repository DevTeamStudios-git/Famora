import React from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { elevation, radius, SHEET_WIDTH, space, usePalette } from '../theme';
import { t } from '../i18n';
import { AppText } from './AppText';
import { Button } from './Button';

/** A panel that rises from the bottom, above the keyboard when it is open. */
export function BottomSheet({
  title,
  focus,
  closeLabel = t('Done'),
  actions,
  onClose,
  children,
}: {
  title: string;
  /** The field to type in as soon as the sheet opens. */
  focus?: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  closeLabel?: string;
  /** Icon buttons before the close button. */
  actions?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const c = usePalette();
  return (
    <Modal
      transparent
      animationType={c.reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      // Not autoFocus: Android only opens the keyboard once the window is up.
      onShow={() => {
        if (!focus) return;
        setTimeout(() => focus.current?.focus(), 100);
        // A slow phone may not have been ready yet: ask once more.
        setTimeout(() => {
          if (Keyboard.isVisible()) return;
          focus.current?.blur();
          focus.current?.focus();
        }, 800);
      }}
      supportedOrientations={['portrait', 'landscape']}
    >
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.scrim }}>
        <SafeAreaView
          edges={['top', 'left', 'right']}
          style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Close')}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            style={{
              width: '100%',
              maxWidth: SHEET_WIDTH,
              maxHeight: '94%',
              backgroundColor: c.surface,
              borderTopLeftRadius: radius.panel,
              borderTopRightRadius: radius.panel,
              elevation: elevation.sheet,
            }}
          >
            <SafeAreaView edges={['bottom']} style={{ flexShrink: 1 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.sm,
                  paddingLeft: space.lg,
                  paddingRight: space.xs,
                  paddingTop: space.sm,
                }}
              >
                <AppText role="heading" accessibilityRole="header" style={{ flex: 1 }}>
                  {title}
                </AppText>
                {actions}
                <Button variant="text" testID="sheet-done" onPress={onClose}>
                  {closeLabel}
                </Button>
              </View>
              <ScrollView
                style={{ flexGrow: 0, flexShrink: 1 }}
                contentContainerStyle={{
                  paddingHorizontal: space.lg,
                  paddingTop: space.xs,
                  paddingBottom: space.lg,
                  gap: space.md,
                }}
                keyboardShouldPersistTaps="handled"
              >
                {children}
              </ScrollView>
            </SafeAreaView>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
