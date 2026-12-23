import React from 'react';
import { Image, Modal, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from '../i18n';
import { space, usePalette } from '../theme';
import { AppText } from './AppText';
import { IconButton } from './IconButton';

/** One picture on the whole screen. */
export function ImageViewer({
  uri,
  name,
  detail,
  onClose,
  onDownload,
  onError,
  children,
}: {
  uri: string;
  name: string;
  /** Shown under the picture. */
  detail?: string;
  onClose: () => void;
  onDownload?: () => void;
  onError?: () => void;
  /** Goes last in the bar, for an overflow menu. */
  children?: React.ReactNode;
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
          <AppText role="heading" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>
            {name}
          </AppText>
          {onDownload ? (
            <IconButton
              icon="download"
              label={t('Download {title}', { title: name })}
              onPress={onDownload}
            />
          ) : null}
          {children}
        </View>
        <Image
          source={{ uri }}
          onError={onError}
          accessible
          accessibilityRole="image"
          accessibilityLabel={name}
          resizeMode="contain"
          style={{ flex: 1 }}
        />
        {detail ? (
          <AppText
            role="secondary"
            tone="muted"
            style={{ padding: space.lg, textAlign: 'center' }}
          >
            {detail}
          </AppText>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}
