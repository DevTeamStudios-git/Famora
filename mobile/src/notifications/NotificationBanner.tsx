import React from 'react';
import { Pressable, View } from 'react-native';
import { AppText, IconButton } from '../components';
import { t } from '../i18n';
import { elevation, radius, SHEET_WIDTH, space, TARGET, usePalette } from '../theme';
import { useNotifications } from './context';

/** What just happened, at the top of the screen for a few seconds. */
export function NotificationBanner({ onOpen }: { onOpen: (link: string) => void }) {
  const c = usePalette();
  const { banner, dismiss, read } = useNotifications();
  if (!banner) return null;
  const { id, title, body, link } = banner;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: space.sm, alignItems: 'center' }}
    >
      <View
        accessibilityLiveRegion="polite"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          width: '100%',
          maxWidth: SHEET_WIDTH,
          borderRadius: radius.card,
          borderWidth: 1,
          borderColor: c.line,
          backgroundColor: c.surface,
          elevation: elevation.fab,
        }}
      >
        <Pressable
          testID="notification-banner"
          accessibilityRole="button"
          accessibilityLabel={[title, body].filter(Boolean).join(', ')}
          onPress={() => {
            dismiss();
            void read({ id }).catch(() => {});
            if (link) onOpen(link);
          }}
          style={{ flex: 1, minHeight: TARGET, justifyContent: 'center', padding: space.md }}
        >
          <AppText numberOfLines={1} style={{ fontWeight: '600' }}>
            {title}
          </AppText>
          {body ? (
            <AppText role="secondary" tone="muted" numberOfLines={2}>
              {body}
            </AppText>
          ) : null}
        </Pressable>
        <IconButton icon="close" label={t('Close')} onPress={dismiss} />
      </View>
    </View>
  );
}
