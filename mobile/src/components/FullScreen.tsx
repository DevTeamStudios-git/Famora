import React from 'react';
import { Modal, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from '../i18n';
import { space, usePalette } from '../theme';
import { AppText } from './AppText';
import { IconButton } from './IconButton';

/** A file on the whole screen, with its name, a download and a way back. */
export function FullScreen({
  name,
  detail,
  onClose,
  onDownload,
  actions,
  children,
}: {
  name: string;
  detail?: string;
  onClose: () => void;
  onDownload?: () => void;
  /** Goes last in the bar, for an overflow menu. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const c = usePalette();
  return (
    <Modal
      animationType={c.reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.xs,
            minHeight: 56,
            paddingHorizontal: space.xs,
          }}
        >
          <IconButton icon="close" label={t('Close')} onPress={onClose} />
          <View style={{ flex: 1 }}>
            <AppText role="heading" accessibilityRole="header" numberOfLines={1}>
              {name}
            </AppText>
            {detail ? (
              <AppText role="caption" tone="muted" numberOfLines={1}>
                {detail}
              </AppText>
            ) : null}
          </View>
          {onDownload ? (
            <IconButton
              icon="download"
              label={t('Download {title}', { title: name })}
              onPress={onDownload}
            />
          ) : null}
          {actions}
        </View>
        {children}
      </SafeAreaView>
    </Modal>
  );
}
