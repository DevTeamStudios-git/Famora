import React from 'react';
import { Alert, KeyboardAvoidingView, Modal, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CONTENT_WIDTH, space, usePalette } from '../theme';
import { t } from '../i18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { IconButton } from './IconButton';

/** A full-screen form: close on the left, save on the right, keyboard aware. */
export function FormFrame({
  title,
  submit = t('Save'),
  busy = false,
  disabled = false,
  changed,
  banner,
  scroll,
  onClose,
  onSave,
  children,
}: {
  title: string;
  submit?: string;
  /** While saving: nothing can be closed or sent twice. */
  busy?: boolean;
  /** Not complete enough to send yet. */
  disabled?: boolean;
  /** Something would be lost, so closing asks first. */
  changed: boolean;
  /** What went wrong with the whole form; it stays in view above the fields. */
  banner?: React.ReactNode;
  scroll?: React.Ref<React.ComponentRef<typeof ScrollView>>;
  onClose: () => void;
  onSave: () => void;
  children: React.ReactNode;
}) {
  const c = usePalette();
  const close = () => {
    if (busy) return;
    if (!changed) return onClose();
    Alert.alert(t('Discard your unsaved changes?'), undefined, [
      { text: t('Keep editing'), style: 'cancel' },
      { text: t('Discard'), style: 'destructive', onPress: onClose },
    ]);
  };
  return (
    <Modal animationType={c.reducedMotion ? 'none' : 'slide'} onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.xs,
              paddingLeft: space.xs,
              paddingRight: space.lg,
              paddingVertical: space.xs,
              borderBottomWidth: 1,
              borderBottomColor: c.line,
              backgroundColor: c.surface,
            }}
          >
            <IconButton
              icon="close"
              label={t('Close')}
              testID="form-close"
              disabled={busy}
              onPress={close}
            />
            <AppText role="heading" accessibilityRole="header" style={{ flex: 1 }}>
              {title}
            </AppText>
            <Button testID="form-save" disabled={busy || disabled} onPress={onSave} style={{ maxWidth: '50%' }}>
              {busy ? t('Saving…') : submit}
            </Button>
          </View>
          {banner ? <View style={{ padding: space.lg, paddingBottom: 0 }}>{banner}</View> : null}
          <ScrollView
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              width: '100%',
              maxWidth: CONTENT_WIDTH,
              alignSelf: 'center',
              padding: space.lg,
              paddingBottom: space.xxl,
              gap: space.xl,
            }}
          >
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
