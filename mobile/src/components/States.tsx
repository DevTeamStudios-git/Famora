import React from 'react';
import { View, type DimensionValue } from 'react-native';
import { radius, space, usePalette } from '../theme';
import { t } from '../i18n';
import { Icon, type IconName } from '../icons';
import { AppText } from './AppText';
import { Button } from './Button';

type Action = { label: string; onPress: () => void; testID?: string };

function Message({
  icon,
  title,
  body,
  alert = false,
  children,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  alert?: boolean;
  children?: React.ReactNode;
}) {
  const c = usePalette();
  return (
    <View
      accessibilityRole={alert ? 'alert' : undefined}
      style={{
        alignItems: 'center',
        gap: space.sm,
        paddingVertical: space.xxl,
        paddingHorizontal: space.xl,
      }}
    >
      {icon ? (
        <View
          style={{
            width: 56,
            height: 56,
            marginBottom: space.xs,
            borderRadius: radius.full,
            backgroundColor: c.tint,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} color={c.onTint} size={24} />
        </View>
      ) : null}
      <AppText role="heading" style={{ textAlign: 'center' }}>
        {title}
      </AppText>
      {body ? (
        <AppText tone="muted" style={{ textAlign: 'center' }}>
          {body}
        </AppText>
      ) : null}
      {children}
    </View>
  );
}

export function EmptyState({
  icon,
  title = t('Nothing here yet'),
  body = t('Add the first item to get started.'),
  action,
}: {
  icon?: IconName;
  title?: string;
  body?: string;
  action?: Action;
}) {
  return (
    <Message icon={icon} title={title} body={body}>
      {action ? (
        <Button
          variant="tonal"
          testID={action.testID}
          onPress={action.onPress}
          style={{ marginTop: space.sm }}
        >
          {action.label}
        </Button>
      ) : null}
    </Message>
  );
}

/** For a screen that could not load at all. */
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Message alert title={t('This page could not load')} body={message}>
      <Button variant="tonal" onPress={onRetry} style={{ marginTop: space.sm }}>
        {t('Try again')}
      </Button>
    </Message>
  );
}

function Block({ width, height }: { width: DimensionValue; height: number }) {
  const c = usePalette();
  return (
    <View style={{ width, height, borderRadius: radius.chip, backgroundColor: c.subtle }} />
  );
}

/** Stands in for cards with a 16:9 picture. Still, like Skeleton. */
export function CardSkeleton({ cards = 1 }: { cards?: number }) {
  const c = usePalette();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('Loading…')}
      style={{ gap: space.lg }}
    >
      {Array.from({ length: cards }, (_, index) => (
        <View
          key={index}
          style={{
            backgroundColor: c.surface,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: c.line,
            overflow: 'hidden',
          }}
        >
          <View style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: c.subtle }} />
          <View style={{ padding: space.lg, gap: space.md }}>
            <Block width="70%" height={14 * c.fontScale} />
            <Block width="40%" height={12 * c.fontScale} />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Stands in for a list on first load. It stays still: motion only answers
 * something the member did.
 */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  const c = usePalette();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('Loading…')}
      style={{
        backgroundColor: c.surface,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: c.line,
        padding: space.lg,
        gap: space.xl,
      }}
    >
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Block width={40} height={40} />
          <View style={{ flex: 1, gap: space.sm }}>
            <Block width={index % 2 ? '55%' : '70%'} height={14 * c.fontScale} />
            <Block width={index % 2 ? '80%' : '40%'} height={12 * c.fontScale} />
          </View>
        </View>
      ))}
    </View>
  );
}
