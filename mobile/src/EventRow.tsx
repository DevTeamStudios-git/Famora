import React from 'react';
import { Pressable, View } from 'react-native';
import { AppText } from './components';
import { radius, space, TARGET, usePalette } from './theme';
import type { AgendaEvent } from './types';

/** An event on a line: when, its category's color, what and where. */
export function EventRow({
  event,
  when,
  date,
  detail,
  over = false,
  onPress,
}: {
  event: AgendaEvent;
  /** The time column: a time, or a weekday with its date below. */
  when: string;
  date?: string;
  detail?: string;
  /** Already finished, for a list that shows the whole day. */
  over?: boolean;
  onPress: () => void;
}) {
  const c = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[when, date, event.title, detail, event.category?.name]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: c.compact ? TARGET : 56,
        paddingHorizontal: space.lg,
        paddingVertical: c.compact ? space.xs : space.sm,
        backgroundColor: pressed ? c.subtle : 'transparent',
      })}
    >
      <View style={{ width: 68 * c.fontScale }}>
        <AppText role="secondary" tone="muted">
          {when}
        </AppText>
        {date ? (
          <AppText role="secondary" tone="muted">
            {date}
          </AppText>
        ) : null}
      </View>
      <View
        style={{
          width: 4,
          alignSelf: 'stretch',
          borderRadius: radius.full,
          backgroundColor: event.category?.color || c.primary,
        }}
      />
      <View style={{ flex: 1 }}>
        <AppText tone={over ? 'muted' : 'text'}>{event.title}</AppText>
        {detail ? (
          <AppText role="secondary" tone="muted" numberOfLines={1}>
            {detail}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}
