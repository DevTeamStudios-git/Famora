import React, { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAction, useResource } from './client';
import { AppText, Button, Chip, IconButton, ListGroup, ListRow, TextField } from './components';
import { getLocale, t } from './i18n';
import { reminderLabel, REMINDERS, repeatChoices, timeLabel, visibilityChoices } from './labels';
import { dateKey } from './model';
import { pickDateTime } from './native';
import { CONTENT_WIDTH, space, usePalette } from './theme';
import type { AgendaEvent } from './types';
import { Choice, ErrorBanner, Toggle } from './ui';

type AgendaMeta = {
  categories: { id: string; name: string; color: string }[];
  members: { id: string; displayName: string }[];
};
const midnight = (date: Date, days = 0) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** A new event starts at 10, or at the next full hour once that is past. */
function firstStart(day: string): Date {
  const now = new Date();
  const start = new Date(`${day}T10:00:00`);
  if (day === dateKey(now) && start < now) start.setHours(now.getHours() + 1);
  return start;
}

export function EventEditor({
  event,
  date,
  onClose,
  onSaved,
}: {
  event: AgendaEvent | null;
  date?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const c = usePalette();
  const { data: meta } = useResource<AgendaMeta>('agenda-meta');
  const action = useAction();
  const [initial] = useState(() => {
    // A repeating event is edited as a whole, from its first day.
    const start = event
      ? new Date(event.seriesStartAt || event.startAt)
      : firstStart(date || dateKey(new Date()));
    const end = event
      ? new Date(event.seriesEndAt || event.endAt)
      : new Date(start.getTime() + 3600000);
    return {
      title: event?.title || '',
      start,
      // The end is exclusive: an all-day event is shown with its last day.
      end: event?.allDay ? new Date(Math.max(start.getTime(), end.getTime() - 1)) : end,
      allDay: event?.allDay || false,
      repeat: event?.recurrenceRule || '',
      people: event?.attendees.map(member => member.memberId) || [],
      category: event?.categoryId || '',
      location: event?.location || '',
      description: event?.description || '',
      link: event?.videoCallLink || '',
      visibility: event?.visibility || 'FAMILY',
      reminders: event?.reminders?.map(reminder => reminder.minutesBefore) || [],
      timeZone:
        event?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    };
  });
  const [draft, setDraft] = useState(initial);
  // Open from the start when an event already uses one of these.
  const [more, setMore] = useState(
    Boolean(initial.link || initial.reminders.length || initial.visibility !== 'FAMILY'),
  );
  const [errors, setErrors] = useState<{ title?: string; end?: string; zone?: string }>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const set = (patch: Partial<typeof draft>) =>
    setDraft(current => ({ ...current, ...patch }));
  const toggle = <T,>(list: T[], item: T) =>
    list.includes(item) ? list.filter(other => other !== item) : [...list, item];

  const close = () => {
    if (busy) return;
    if (JSON.stringify(draft) === JSON.stringify(initial)) return onClose();
    Alert.alert(t('Discard your unsaved changes?'), undefined, [
      { text: t('Keep editing'), style: 'cancel' },
      { text: t('Discard'), style: 'destructive', onPress: onClose },
    ]);
  };
  const pick = (which: 'start' | 'end') => {
    void pickDateTime(draft[which].toISOString(), draft.allDay)
      .then(iso => {
        if (!iso) return;
        const picked = new Date(iso);
        setErrors(current => ({ ...current, end: undefined }));
        setDraft(current => {
          if (which === 'end') return { ...current, end: picked };
          // The end follows, so the event lasts as long as before.
          const by = current.allDay
            ? midnight(picked).getTime() - midnight(current.start).getTime()
            : picked.getTime() - current.start.getTime();
          return { ...current, start: picked, end: new Date(current.end.getTime() + by) };
        });
      })
      .catch(problem => setError(problem.message));
  };
  const save = async () => {
    const start = draft.allDay ? midnight(draft.start) : draft.start;
    const end = draft.allDay ? midnight(draft.end, 1) : draft.end;
    const found = {
      title: draft.title.trim() ? undefined : t('{label} is required.', { label: t('Title') }),
      end: start < end ? undefined : t('Choose an end time after the start time.'),
      zone: draft.timeZone.trim()
        ? undefined
        : t('{label} is required.', { label: t('Time zone') }),
    };
    setErrors(found);
    setError('');
    if (found.zone) setMore(true);
    if (found.title || found.end) scroll.current?.scrollTo({ y: 0, animated: !c.reducedMotion });
    if (found.title || found.end || found.zone) return;
    setBusy(true);
    try {
      await action(event ? 'event-update' : 'event-create', event?.id, undefined, {
        title: draft.title,
        description: draft.description || null,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        allDay: draft.allDay,
        location: draft.location || null,
        videoCallLink: draft.link || null,
        visibility: draft.visibility,
        categoryId: draft.category || null,
        attendeeIds: draft.people,
        recurrenceRule: draft.repeat || null,
        timeZone: draft.timeZone.trim(),
        reminders: draft.reminders.map(minutesBefore => ({ minutesBefore })),
        ...(event ? { version: event.version } : {}),
      });
      onSaved();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t('Could not save.'));
      setBusy(false);
    }
  };

  const when = (moment: Date) =>
    [
      moment.toLocaleDateString(getLocale(), {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: moment.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
      }),
      draft.allDay ? '' : timeLabel(moment),
    ]
      .filter(Boolean)
      .join(', ');
  const section = (title: string, children: React.ReactNode) => (
    <View style={{ gap: space.md }}>
      <AppText role="heading" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
  const reminders = [...new Set([...REMINDERS, ...draft.reminders])].sort((a, b) => a - b);

  return (
    <Modal animationType={c.reducedMotion ? 'none' : 'slide'} onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.xs,
              paddingLeft: space.xs,
              paddingRight: space.lg,
              paddingVertical: space.xs,
              borderBottomWidth: 1,
              borderBottomColor: c.line,
              backgroundColor: c.surface,
            }}
          >
            <IconButton icon="close" label={t('Close')} disabled={busy} onPress={close} />
            <AppText role="heading" accessibilityRole="header" style={{ flex: 1 }}>
              {event ? t('Edit event') : t('New event')}
            </AppText>
            <Button testID="form-save" disabled={busy} onPress={() => void save()}>
              {busy ? t('Saving…') : t('Save')}
            </Button>
          </View>
          {error ? (
            <View style={{ padding: space.lg, paddingBottom: 0 }}>
              <ErrorBanner message={error} />
            </View>
          ) : null}
          <ScrollView
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              width: '100%',
              maxWidth: CONTENT_WIDTH,
              alignSelf: 'center',
              padding: space.lg,
              paddingBottom: space.xxl,
              gap: space.xl,
            }}
          >
            <TextField
              testID="field-title"
              label={t('Title')}
              value={draft.title}
              maxLength={200}
              error={errors.title}
              onChangeText={title => {
                set({ title });
                if (errors.title) setErrors({ ...errors, title: undefined });
              }}
            />
            {section(
              t('When'),
              <>
                {event?.recurrenceRule ? (
                  <AppText role="secondary" tone="muted">
                    {t('Changes apply to the entire series.')}
                  </AppText>
                ) : null}
                <ListGroup>
                  <View style={{ paddingHorizontal: space.lg, paddingVertical: space.xs }}>
                    <Toggle
                      label={t('All-day event')}
                      value={draft.allDay}
                      onChange={allDay => set({ allDay })}
                    />
                  </View>
                  <ListRow
                    testID="event-start"
                    title={t('Starts')}
                    trailing={when(draft.start)}
                    onPress={() => pick('start')}
                  />
                  <ListRow
                    testID="event-end"
                    title={t('Ends')}
                    trailing={when(draft.end)}
                    onPress={() => pick('end')}
                  />
                </ListGroup>
                {errors.end ? (
                  <AppText role="secondary" tone="danger" accessibilityLiveRegion="polite">
                    {errors.end}
                  </AppText>
                ) : null}
                <Choice
                  label={t('Repeat')}
                  value={draft.repeat}
                  // A series with a custom rule keeps it as an extra choice.
                  options={repeatChoices(event?.recurrenceRule)}
                  onChange={repeat => set({ repeat })}
                />
              </>,
            )}
            {meta?.members.length
              ? section(
                  t('People'),
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
                    {meta.members.map(member => (
                      <Chip
                        key={member.id}
                        label={member.displayName}
                        selected={draft.people.includes(member.id)}
                        onPress={() => set({ people: toggle(draft.people, member.id) })}
                      />
                    ))}
                  </View>,
                )
              : null}
            {section(
              t('Details'),
              <>
                <TextField
                  testID="field-location"
                  label={t('Location')}
                  value={draft.location}
                  maxLength={500}
                  onChangeText={location => set({ location })}
                />
                <TextField
                  testID="field-description"
                  label={t('Description')}
                  value={draft.description}
                  maxLength={5000}
                  multiline
                  onChangeText={description => set({ description })}
                />
                <Choice
                  label={t('Category')}
                  value={draft.category}
                  options={[
                    { value: '', label: t('No category') },
                    ...(meta?.categories || []).map(category => ({
                      value: category.id,
                      label: category.name,
                    })),
                  ]}
                  onChange={category => set({ category })}
                />
              </>,
            )}
            {more ? (
              section(
                t('More options'),
                <>
                  <Choice
                    label={t('Visibility')}
                    value={draft.visibility}
                    options={visibilityChoices()}
                    onChange={visibility => set({ visibility })}
                  />
                  <View style={{ gap: space.xs }}>
                    <AppText role="secondary">{t('Reminders')}</AppText>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
                      {reminders.map(minutes => (
                        <Chip
                          key={minutes}
                          label={reminderLabel(minutes)}
                          selected={draft.reminders.includes(minutes)}
                          onPress={() => set({ reminders: toggle(draft.reminders, minutes) })}
                        />
                      ))}
                    </View>
                  </View>
                  <TextField
                    testID="field-videoCallLink"
                    label={t('Video call link')}
                    value={draft.link}
                    placeholder="https://"
                    keyboardType="url"
                    onChangeText={link => set({ link })}
                  />
                  <TextField
                    testID="field-timeZone"
                    label={t('Time zone')}
                    value={draft.timeZone}
                    autoCapitalize="none"
                    error={errors.zone}
                    onChangeText={timeZone => set({ timeZone })}
                  />
                </>,
              )
            ) : (
              <Button
                variant="tonal"
                testID="more-options"
                icon="chevron-down"
                onPress={() => setMore(true)}
              >
                {t('More options')}
              </Button>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
