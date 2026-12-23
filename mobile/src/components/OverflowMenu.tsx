import React, { useState } from 'react';
import { View } from 'react-native';
import { space, usePalette } from '../theme';
import { t } from '../i18n';
import { Icon, type IconName } from '../icons';
import { BottomSheet } from './BottomSheet';
import { IconButton } from './IconButton';
import { ListRow } from './List';

export type MenuItem = {
  label: string;
  icon?: IconName;
  onPress: () => void;
  /** The action still has to ask first, for example with `confirmDelete`. */
  danger?: boolean;
  disabled?: boolean;
  testID?: string;
};

/** The "⋮" of an item or a screen. Hidden when the member has no action left. */
export function OverflowMenu({
  title,
  items,
  testID,
}: {
  /** What the actions apply to: the item's name. */
  title: string;
  items: readonly MenuItem[];
  testID?: string;
}) {
  const [open, setOpen] = useState(false);
  const c = usePalette();
  if (!items.length) return null;
  return (
    <>
      <IconButton
        icon="more-vertical"
        label={t('More actions for {name}', { name: title })}
        testID={testID}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <BottomSheet title={title} closeLabel={t('Close')} onClose={() => setOpen(false)}>
          <View style={{ marginHorizontal: -space.lg }}>
            {items.map(item => (
              <ListRow
                key={item.label}
                title={item.label}
                // An empty node, so an action does not look like a link to a page.
                trailing={null}
                leading={
                  item.icon ? (
                    <Icon name={item.icon} color={item.danger ? c.danger : c.muted} />
                  ) : undefined
                }
                danger={item.danger}
                disabled={item.disabled}
                testID={item.testID}
                onPress={() => {
                  setOpen(false);
                  item.onPress();
                }}
              />
            ))}
          </View>
        </BottomSheet>
      ) : null}
    </>
  );
}
