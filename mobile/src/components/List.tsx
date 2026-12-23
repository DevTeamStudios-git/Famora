import React from 'react';
import { Pressable, Switch, View, type StyleProp, type ViewStyle } from 'react-native';
import { radius, space, TARGET, usePalette } from '../theme';
import { Icon } from '../icons';
import { AppText } from './AppText';

/** Related rows on one surface, with inset dividers. Never put a card inside. */
export function ListGroup({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const c = usePalette();
  // toArray drops null and false, so a hidden row leaves no stray divider.
  const rows = React.Children.toArray(children);
  if (!rows.length) return null;
  return (
    <View
      style={[
        {
          backgroundColor: c.surface,
          borderRadius: radius.card,
          borderWidth: 1,
          borderColor: c.line,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {rows.map((row, index) => (
        <React.Fragment key={React.isValidElement(row) ? row.key : index}>
          {index ? (
            <View style={{ height: 1, marginLeft: space.lg, backgroundColor: c.line }} />
          ) : null}
          {row}
        </React.Fragment>
      ))}
    </View>
  );
}

/** One line of a list. TalkBack reads the title, detail and trailing text together. */
export function ListRow({
  title,
  detail,
  leading,
  start,
  detailTone = 'muted',
  done = false,
  trailing,
  action,
  onPress,
  onLongPress,
  selected,
  danger = false,
  disabled = false,
  accessibilityLabel,
  testID,
}: {
  title: string;
  /** Shown on up to two lines. */
  detail?: string;
  leading?: React.ReactNode;
  /** A control before the row, such as a checkbox. */
  start?: React.ReactNode;
  detailTone?: 'muted' | 'danger';
  /** Crossed out, for a finished item. */
  done?: boolean;
  /** Text or a drawing. A control goes in `action`, where it can be reached. */
  trailing?: React.ReactNode;
  action?: React.ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Set for rows that pick one of several choices. */
  selected?: boolean;
  danger?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const c = usePalette();
  const pressable = Boolean(onPress || onLongPress);
  const label =
    accessibilityLabel ??
    [title, detail, typeof trailing === 'string' ? trailing : null].filter(Boolean).join(', ');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {start ? <View style={{ paddingLeft: space.xs }}>{start}</View> : null}
      <Pressable
        accessible
        testID={testID}
        accessibilityRole={pressable ? (selected === undefined ? 'button' : 'radio') : undefined}
        accessibilityState={
          pressable
            ? selected === undefined
              ? { disabled }
              : { disabled, checked: selected }
            : undefined
        }
        accessibilityLabel={label}
        disabled={disabled || !pressable}
        onPress={onPress}
        onLongPress={onLongPress}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.md,
          minHeight: detail ? 64 : 56,
          ...(c.compact ? { minHeight: TARGET } : null),
          paddingVertical: c.compact ? space.xs : space.sm,
          paddingLeft: start ? space.xs : space.lg,
          paddingRight: action ? space.xs : space.lg,
          backgroundColor: pressed ? c.subtle : selected ? c.tint : 'transparent',
          opacity: disabled ? 0.45 : 1,
        })}
      >
        {leading}
        <View style={{ flex: 1 }}>
          <AppText
            // Android keeps the old line when only the decoration changes.
            key={done ? 'done' : 'open'}
            tone={danger ? 'danger' : done ? 'muted' : 'text'}
            style={done ? { textDecorationLine: 'line-through' } : undefined}
          >
            {title}
          </AppText>
          {detail ? (
            <AppText role="secondary" tone={detailTone} numberOfLines={2}>
              {detail}
            </AppText>
          ) : null}
        </View>
        {typeof trailing === 'string' ? (
          <AppText role="secondary" tone="muted" style={{ maxWidth: '45%', textAlign: 'right' }}>
            {trailing}
          </AppText>
        ) : (
          trailing
        )}
        {selected ? (
          <Icon name="check" color={c.primary} />
        ) : onPress && trailing === undefined && !action && selected === undefined && !danger ? (
          <Icon name="chevron-right" color={c.muted} size={18} />
        ) : null}
      </Pressable>
      {action ? <View style={{ paddingRight: space.xs }}>{action}</View> : null}
    </View>
  );
}

/** A setting that is on or off. The whole row switches it. */
export function SwitchRow({
  title,
  detail,
  value,
  disabled = false,
  onChange,
  testID,
}: {
  title: string;
  detail?: string;
  value: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
  testID?: string;
}) {
  const c = usePalette();
  return (
    <Pressable
      accessible
      accessibilityRole="switch"
      accessibilityLabel={[title, detail].filter(Boolean).join(', ')}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      testID={testID}
      onPress={() => onChange(!value)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: c.compact ? TARGET : 56,
        paddingVertical: c.compact ? space.xs : space.sm,
        paddingHorizontal: space.lg,
        backgroundColor: pressed ? c.subtle : 'transparent',
        opacity: disabled ? 0.45 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <AppText>{title}</AppText>
        {detail ? (
          <AppText role="secondary" tone="muted">
            {detail}
          </AppText>
        ) : null}
      </View>
      {/* The row speaks for it, and a tap on it reaches the row. */}
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
        <Switch
          value={value}
          onValueChange={onChange}
          disabled={disabled}
          trackColor={{ true: c.primary, false: c.line }}
          thumbColor={value ? c.onPrimary : c.muted}
        />
      </View>
    </Pressable>
  );
}
