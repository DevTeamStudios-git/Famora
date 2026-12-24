import React from 'react';
import { View } from 'react-native';
import { space, usePalette } from '../theme';
import { t } from '../i18n';
import type { IconName } from '../icons';
import { AppText } from './AppText';
import { SearchField } from './Fields';
import { IconButton } from './IconButton';

export type BarSearch = {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onClose: () => void;
};
export type BarAction = {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  badge?: number;
  testID?: string;
};

/**
 * The one bar of a screen. With `onBack` it is a child screen: back arrow and
 * a compact title. Without, it is a root tab: large title.
 */
export function AppBar({
  title,
  subtitle,
  onBack,
  actions = [],
  search,
  children,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  /** At most two; anything else belongs in an overflow menu. */
  actions?: readonly BarAction[];
  /** While set, a search field takes the place of the title and actions. */
  search?: BarSearch;
  /** Goes last, for an avatar or an overflow menu. */
  children?: React.ReactNode;
}) {
  const c = usePalette();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs,
        minHeight: 56,
        paddingVertical: space.xs,
        paddingLeft: onBack || search ? space.xs : space.lg,
        paddingRight: space.sm,
        backgroundColor: c.background,
      }}
    >
      {search ? (
        <>
          <IconButton
            icon="back"
            label={t('Close search')}
            testID="app-bar-search-close"
            onPress={search.onClose}
          />
          <View style={{ flex: 1 }}>
            <SearchField
              // Coming back to results should not cover them with the keyboard.
              autoFocus={!search.value}
              testID="app-bar-search"
              value={search.value}
              placeholder={search.placeholder}
              onChangeText={search.onChange}
            />
          </View>
        </>
      ) : (
        <>
          {onBack ? (
            <IconButton icon="back" label={t('Back')} testID="app-bar-back" onPress={onBack} />
          ) : null}
          <View style={{ flex: 1 }}>
            <AppText
              role={onBack ? 'heading' : 'title'}
              accessibilityRole="header"
              numberOfLines={2}
            >
              {title}
            </AppText>
            {subtitle ? (
              <AppText role="secondary" tone="muted">
                {subtitle}
              </AppText>
            ) : null}
          </View>
          {actions.map(action => (
            <IconButton key={action.label} {...action} />
          ))}
          {children}
        </>
      )}
    </View>
  );
}
