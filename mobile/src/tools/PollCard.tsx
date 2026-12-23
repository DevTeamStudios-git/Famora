import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, OverflowMenu, type MenuItem } from '../components';
import { t } from '../i18n';
import { Icon } from '../icons';
import { radius, space, TARGET, usePalette } from '../theme';
import type { WorkspaceItem } from '../types';
import { pollClosed, pollFacts } from './facts';

const votes = (count: number) => (count === 1 ? t('1 vote') : t('{count} votes', { count }));

export function PollCard({
  item,
  menu,
  canVote,
  busy,
  onVote,
}: {
  item: WorkspaceItem;
  menu: MenuItem[];
  canVote: boolean;
  busy: boolean;
  onVote: (optionId: string) => void;
}) {
  const c = usePalette();
  const now = new Date();
  const several = item.values.isMultipleChoice === true;
  const options = item.options ?? [];
  const total = options.reduce((sum, option) => sum + option.votes, 0);
  const locked = !canVote || busy || !!item.pending || pollClosed(item, now);
  const facts = pollFacts(item, now);
  return (
    <View
      style={{
        backgroundColor: c.surface,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: c.line,
        paddingBottom: space.lg,
        opacity: item.pending ? 0.6 : 1,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          minHeight: TARGET,
          paddingLeft: space.lg,
          paddingRight: menu.length ? space.xs : space.lg,
        }}
      >
        <View style={{ flex: 1, paddingVertical: space.md }}>
          <AppText role="heading" accessibilityRole="header">
            {item.title}
          </AppText>
          {facts ? (
            <AppText role="secondary" tone="muted">
              {facts}
            </AppText>
          ) : null}
        </View>
        <OverflowMenu title={item.title} items={menu} />
      </View>
      <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
        {options.map(option => {
          const share = total ? Math.round((option.votes / total) * 100) : 0;
          return (
            <Pressable
              key={option.id}
              testID={`poll-option-${option.id}`}
              accessibilityRole={several ? 'checkbox' : 'radio'}
              accessibilityState={{ checked: option.mine, disabled: locked }}
              accessibilityLabel={`${option.label}, ${votes(option.votes)}, ${share}%`}
              disabled={locked}
              // Tapping your only answer again would change nothing.
              onPress={() => {
                if (several || !option.mine) onVote(option.id);
              }}
              style={({ pressed }) => ({
                minHeight: TARGET,
                borderRadius: radius.control,
                borderWidth: option.mine ? 2 : 1,
                borderColor: option.mine ? c.primary : c.inputLine,
                overflow: 'hidden',
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <View style={StyleSheet.absoluteFill}>
                <View style={{ height: '100%', width: `${share}%`, backgroundColor: c.tint }} />
              </View>
              <View
                style={{
                  flexGrow: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.sm,
                  paddingHorizontal: space.md - (option.mine ? 1 : 0),
                  paddingVertical: space.sm,
                }}
              >
                {option.mine ? <Icon name="check" color={c.primary} /> : null}
                <View style={{ flex: 1 }}>
                  <AppText style={{ fontWeight: option.mine ? '600' : '400' }}>
                    {option.label}
                  </AppText>
                  {option.mine ? (
                    <AppText role="caption" tone="primary">
                      {t('Your vote')}
                    </AppText>
                  ) : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <AppText role="secondary" style={{ fontWeight: '600' }}>{`${share}%`}</AppText>
                  <AppText role="caption" tone="muted">
                    {votes(option.votes)}
                  </AppText>
                </View>
              </View>
            </Pressable>
          );
        })}
        {item.pending ? (
          <AppText role="secondary" tone="muted">
            {t('Saving…')}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}
