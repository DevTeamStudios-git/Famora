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
  if (!items.length) return null;
  return (
    <>
      <IconButton
        icon="more-vertical"
        label={t('More actions for {name}', { name: title })}
        testID={testID}
        onPress={() => setOpen(true)}
      />
      {open ? <MenuSheet title={title} items={items} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The actions themselves, for a button that is somewhere else. */
export function MenuSheet({
  title,
  items,
  onClose,
}: {
  title: string;
  items: readonly MenuItem[];
  onClose: () => void;
}) {
  const c = usePalette();
  return (
    <BottomSheet title={title} closeLabel={t('Close')} onClose={onClose}>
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
              onClose();
              item.onPress();
            }}
          />
        ))}
      </View>
    </BottomSheet>
  );
}
