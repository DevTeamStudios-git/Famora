import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useAction, useResource } from '../client';
import {
  AppText,
  Button,
  Chip,
  ErrorState,
  ListGroup,
  ListRow,
  Page,
  SectionHeader,
  Skeleton,
  SwitchRow,
} from '../components';
import { getLocale, t } from '../i18n';
import { space } from '../theme';
import { ChoiceSheet, notifyError } from '../ui';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CHAT_LEVEL_LABELS,
  CHAT_LEVELS,
  type ChatLevel,
  type NotificationSettings as Settings,
  type QuietHours,
} from './common/settings';
import { muteText } from './MuteSheet';

const HALF_HOURS = Array.from(
  { length: 48 },
  (_, at) => `${String(Math.floor(at / 2)).padStart(2, '0')}:${at % 2 ? '30' : '00'}`,
);
const clock = (time: string) =>
  new Date(`2023-01-01T${time}:00`).toLocaleTimeString(getLocale(), { hour: 'numeric', minute: '2-digit' });
/** 1 January 2023 was a Sunday. */
const day = (index: number) =>
  new Date(2023, 0, 1 + index).toLocaleDateString(getLocale(), { weekday: 'short' });

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader title={title} />
      {note ? (
        <AppText role="secondary" tone="muted">
          {note}
        </AppText>
      ) : null}
      {children}
    </View>
  );
}

export function NotificationSettingsScreen() {
  const { data, error, refresh } = useResource<Settings>('notification-settings');
  const action = useAction();
  /** What was just chosen, until the server has it. */
  const [chosen, setChosen] = useState<Settings | null>(null);
  const [choosing, setChoosing] = useState<'chat' | 'start' | 'end' | null>(null);
  const queue = useRef(Promise.resolve());
  const waiting = useRef(0);
  const settings = chosen ?? data;
  if (!settings)
    return (
      <Page>
        {error ? <ErrorState message={error} onRetry={() => void refresh()} /> : <Skeleton rows={6} />}
      </Page>
    );

  const run = (next: Settings, send: () => Promise<unknown>) => {
    setChosen(next);
    waiting.current++;
    // One after the other, so the last choice is the one that stays.
    queue.current = queue.current.then(async () => {
      try {
        await send();
      } catch (problem) {
        notifyError(problem);
      }
      if (--waiting.current) return;
      await refresh();
      if (!waiting.current) setChosen(null);
    });
  };
  const change = (part: Partial<Settings>, sent: Record<string, unknown>) =>
    run({ ...settings, ...part }, () => action('notification-settings', undefined, undefined, sent));
  const changeQuiet = (part: Partial<QuietHours>) => {
    // The clock that counts is the one of the member, so take it from here.
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    const quiet = { ...settings.quiet, ...part, timeZone };
    change({ quiet }, { quiet });
  };
  const { quiet } = settings;
  const times = (edge: 'start' | 'end') => [...new Set([...HALF_HOURS, quiet[edge]])].sort();

  return (
    <>
      <Page onRefresh={refresh}>
        <Section
          title={t('What to notify me about')}
          note={t('Choose what reaches you in Famora, on the web and in the Android app.')}
        >
          <ListGroup>
            <ListRow
              title={t('Family chat')}
              detail={t(CHAT_LEVEL_LABELS[settings.chat])}
              testID="notify-chat"
              onPress={() => setChoosing('chat')}
            />
            {CATEGORIES.map(category => (
              <SwitchRow
                key={category}
                testID={`notify-${category}`}
                title={t(CATEGORY_LABELS[category])}
                value={settings.categories[category]}
                onChange={enabled =>
                  change(
                    { categories: { ...settings.categories, [category]: enabled } },
                    { category, enabled },
                  )
                }
              />
            ))}
            <SwitchRow
              title={t('Security alerts')}
              detail={t('Always on, to keep your account safe.')}
              value
              disabled
              onChange={() => {}}
            />
          </ListGroup>
        </Section>
        <Section
          title={t('Quiet hours')}
          note={t(
            'Famora stays silent. What you miss waits in your notifications. Security alerts still come through.',
          )}
        >
          <ListGroup>
            <SwitchRow
              testID="quiet-enabled"
              title={t('Use quiet hours')}
              value={quiet.enabled}
              onChange={enabled => changeQuiet({ enabled })}
            />
            {quiet.enabled ? (
              <ListRow
                title={t('From')}
                trailing={clock(quiet.start)}
                testID="quiet-start"
                onPress={() => setChoosing('start')}
              />
            ) : null}
            {quiet.enabled ? (
              <ListRow
                title={t('To')}
                trailing={clock(quiet.end)}
                testID="quiet-end"
                onPress={() => setChoosing('end')}
              />
            ) : null}
            {quiet.enabled ? (
              <View style={{ padding: space.lg, gap: space.sm }}>
                <AppText>{t('On these days')}</AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {[1, 2, 3, 4, 5, 6, 0].map(index => {
                    const on = quiet.days.includes(index);
                    return (
                      <Chip
                        key={index}
                        label={day(index)}
                        selected={on}
                        testID={`quiet-day-${index}`}
                        onPress={() => {
                          // One day has to stay; the switch above turns it all off.
                          if (on && quiet.days.length === 1) return;
                          changeQuiet({
                            days: on
                              ? quiet.days.filter(entry => entry !== index)
                              : [...quiet.days, index].sort(),
                          });
                        }}
                      />
                    );
                  })}
                </View>
                <AppText role="secondary" tone="muted">
                  {t('A night belongs to the day it starts on.')}
                </AppText>
              </View>
            ) : null}
            {quiet.enabled ? (
              <SwitchRow
                testID="quiet-direct"
                title={t('Allow direct messages anyway')}
                value={quiet.allowDirect}
                onChange={allowDirect => changeQuiet({ allowDirect })}
              />
            ) : null}
          </ListGroup>
        </Section>
        <Section
          title={t('Muted conversations')}
          note={settings.muted.length ? undefined : t('No conversation is muted.')}
        >
          <ListGroup>
            {settings.muted.map(conversation => (
              <ListRow
                key={conversation.id}
                title={conversation.name}
                detail={muteText(conversation)}
                action={
                  <Button
                    variant="text"
                    testID={`unmute-${conversation.id}`}
                    accessibilityLabel={t('Unmute {name}', { name: conversation.name })}
                    onPress={() =>
                      run(
                        {
                          ...settings,
                          muted: settings.muted.filter(entry => entry.id !== conversation.id),
                        },
                        () => action('notification-mute', conversation.id),
                      )
                    }
                  >
                    {t('Unmute')}
                  </Button>
                }
              />
            ))}
          </ListGroup>
        </Section>
      </Page>
      {choosing === 'chat' ? (
        <ChoiceSheet
          title={t('Family chat')}
          value={settings.chat}
          options={CHAT_LEVELS.map(level => ({ value: level, label: t(CHAT_LEVEL_LABELS[level]) }))}
          onClose={() => setChoosing(null)}
          onChange={value => change({ chat: value as ChatLevel }, { chat: value })}
        />
      ) : choosing ? (
        <ChoiceSheet
          title={choosing === 'start' ? t('From') : t('To')}
          value={quiet[choosing]}
          options={times(choosing).map(time => ({ value: time, label: clock(time) }))}
          onClose={() => setChoosing(null)}
          onChange={value => changeQuiet({ [choosing]: value })}
        />
      ) : null}
    </>
  );
}
