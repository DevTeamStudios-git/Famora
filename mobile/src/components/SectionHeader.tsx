import React from 'react';
import { View } from 'react-native';
import { space, TARGET } from '../theme';
import { AppText } from './AppText';
import { Button } from './Button';

/** The heading of a section, with an optional "See all" style action. */
export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: { label: string; onPress: () => void; testID?: string };
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        minHeight: action ? TARGET : undefined,
      }}
    >
      <AppText role="heading" accessibilityRole="header" style={{ flex: 1 }}>
        {title}
      </AppText>
      {action ? (
        <Button
          variant="text"
          accessibilityLabel={`${action.label}, ${title}`}
          testID={action.testID}
          onPress={action.onPress}
          style={{ paddingHorizontal: space.sm, maxWidth: '50%' }}
        >
          {action.label}
        </Button>
      ) : null}
    </View>
  );
}
