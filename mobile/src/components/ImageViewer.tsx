import React from 'react';
import { Image, View } from 'react-native';
import { t } from '../i18n';
import { space } from '../theme';
import { AppText } from './AppText';
import { FullScreen } from './FullScreen';
import { useZoom } from './useZoom';

/** One picture on the whole screen, to zoom into. */
export function ImageViewer({
  uri,
  name,
  position,
  detail,
  onClose,
  onDownload,
  onError,
  onSwipe,
  children,
}: {
  uri: string;
  name: string;
  /** Such as "2 of 5", under the name. */
  position?: string;
  /** Shown under the picture. */
  detail?: string;
  onClose: () => void;
  onDownload?: () => void;
  onError?: () => void;
  onSwipe?: (step: 1 | -1) => void;
  /** Goes last in the bar, for an overflow menu. */
  children?: React.ReactNode;
}) {
  const { handlers, onLayout, transform } = useZoom(onSwipe);
  return (
    <FullScreen name={name} detail={position} onClose={onClose} onDownload={onDownload} actions={children}>
      <View
        style={{ flex: 1, overflow: 'hidden' }}
        onLayout={onLayout}
        {...handlers}
      >
        <Image
          source={{ uri }}
          onError={onError}
          accessible
          accessibilityRole="image"
          accessibilityLabel={name}
          accessibilityActions={
            onSwipe && [
              { name: 'next', label: t('Next picture') },
              { name: 'previous', label: t('Previous picture') },
            ]
          }
          onAccessibilityAction={event => onSwipe?.(event.nativeEvent.actionName === 'next' ? 1 : -1)}
          resizeMode="contain"
          style={{ flex: 1, transform }}
        />
      </View>
      {detail ? (
        <AppText role="secondary" tone="muted" style={{ padding: space.lg, textAlign: 'center' }}>
          {detail}
        </AppText>
      ) : null}
    </FullScreen>
  );
}
