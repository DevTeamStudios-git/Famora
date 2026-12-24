import React, { useMemo, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useAction, useClient, useResource } from './client';
import {
  AppText,
  Avatar,
  Button,
  EmptyState,
  ErrorState,
  FAB,
  IconButton,
  ListGroup,
  ListRow,
  Page,
  SectionHeader,
  SegmentedControl,
  Skeleton,
  TextField,
  useSnackbar,
} from './components';
import { EventEditor } from './EventEditor';
import { EventRow } from './EventRow';
import { getLocale, t } from './i18n';
import { Icon, type IconName } from './icons';
import {
  dayLabel,
  eventDetail,
  eventTime,
  longDate,
  repeatChoices,
  rsvpLabel,
  timeLabel,
  weekdayLetters,
} from './labels';
import { byTime, dateKey, eventOnDay, monthDays, upcomingByDay } from './model';
import { radius, space, TARGET, usePalette } from './theme';
import type { AgendaEvent, Route } from './types';
import { Choice, confirmDelete, ErrorBanner, notifyError, Toggle } from './ui';

type Mode = 'month' | 'list';
const noon = (key: string) => new Date(`${key}T12:00:00`);
const firstOfMonth = (date: Date, offset = 0) =>
  new Date(date.getFullYear(), date.getMonth() + offset, 1);

export function AgendaScreen({
  route,
  navigate,
  replace,
}: {
  /** Its id is the day to show, and its section the view. */
  route?: Route;
  navigate: (route: Route) => void;
  replace?: (route: Route) => void;
}) {
  const now = new Date();
  const today = dateKey(now);
  const [selected, setSelected] = useState(route?.id || today);
  const [mode, setMode] = useState<Mode>(route?.section === 'list' ? 'list' : 'month');
  const [week, setWeek] = useState(false);
  const [creating, setCreating] = useState(false);
  const { session } = useClient();
  // The month on screen is always the one of the selected day.
  const month = firstOfMonth(noon(selected));
  const days = monthDays(month.getFullYear(), month.getMonth());
  const last = days[days.length - 1];
  const start = days[0].toISOString();
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).toISOString();
  const { data, loading, error, refresh } = useResource<AgendaEvent[]>(
    `agenda?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
  );
  const events = useMemo(() => [...(data || [])].sort(byTime), [data]);

  const move = (by: 1 | -1) => {
    if (week && mode === 'month') {
      const day = noon(selected);
      day.setDate(day.getDate() + 7 * by);
      return setSelected(dateKey(day));
    }
    const next = firstOfMonth(month, by);
    // Its first day, or today in the current month.
    setSelected(dateKey(firstOfMonth(now)) === dateKey(next) ? today : dateKey(next));
  };
  const open = (event: AgendaEvent) => {
    // Back returns to the same day and view.
    replace?.({ name: 'agenda', id: selected, section: mode });
    navigate({ name: 'event', id: event.id, item: event });
  };
  const row = (event: AgendaEvent, day: string) => (
    <EventRow
      key={`${event.id}-${event.startAt}`}
      event={event}
      when={eventTime(event, day)}
      detail={eventDetail(event) || undefined}
      over={!event.allDay && new Date(event.endAt) <= now}
      onPress={() => open(event)}
    />
  );
  const weekly = week && mode === 'month';
  const canCreate = Boolean(session?.permissions.includes('agenda.event.create'));
  const onDay = events.filter(event => eventOnDay(event, selected));
  const coming = mode === 'list' ? upcomingByDay(events, month, now) : [];
  return (
    <>
      <Page
        onRefresh={refresh}
        fab={
          canCreate ? (
            <FAB label={t('New event')} testID="new-event" onPress={() => setCreating(true)} />
          ) : undefined
        }
      >
        <View style={{ gap: space.sm }}>
          <SegmentedControl
            label={t('Calendar view')}
            testID="agenda-view"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'month', label: t('Month') },
              { value: 'list', label: t('List') },
            ]}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <AppText
              role="heading"
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              style={{ flex: 1 }}
            >
              {month.toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' })}
            </AppText>
            <Button
              variant="text"
              testID="agenda-today"
              onPress={() => setSelected(today)}
              style={{ paddingHorizontal: space.sm }}
            >
              {t('Today')}
            </Button>
            <IconButton
              icon="chevron-left"
              label={weekly ? t('Previous week') : t('Previous month')}
              onPress={() => move(-1)}
            />
            <IconButton
              icon="chevron-right"
              label={weekly ? t('Next week') : t('Next month')}
              onPress={() => move(1)}
            />
          </View>
          {mode === 'month' ? (
            <MonthGrid
              days={days}
              month={month}
              events={events}
              selected={selected}
              week={week}
              onSelect={setSelected}
              onWeek={setWeek}
            />
          ) : null}
        </View>
        {error && data ? (
          <ErrorBanner
            message={error}
            retry={() => {
              void refresh();
            }}
          />
        ) : null}
        {!data && error ? (
          <ErrorState
            message={error}
            onRetry={() => {
              void refresh();
            }}
          />
        ) : !data && loading ? (
          <Skeleton rows={3} />
        ) : mode === 'month' ? (
          <View style={{ gap: space.sm }}>
            <SectionHeader title={longDate(noon(selected), now)} />
            {onDay.length ? (
              <ListGroup>{onDay.map(event => row(event, selected))}</ListGroup>
            ) : (
              <EmptyState
                icon="calendar"
                title={t('Room for something good')}
                body={t('No events on this day.')}
              />
            )}
          </View>
        ) : coming.length ? (
          coming.map(([day, list]) => (
            <View key={day} style={{ gap: space.sm }}>
              <SectionHeader
                title={day === today ? dayLabel(noon(day).toISOString(), now) : longDate(noon(day), now)}
              />
              <ListGroup>{list.map(event => row(event, day))}</ListGroup>
            </View>
          ))
        ) : (
          <EmptyState
            icon="calendar"
            title={t('Room for something good')}
            body={t('No upcoming events.')}
          />
        )}
      </Page>
      {creating ? (
        <EventEditor
          event={null}
          date={mode === 'list' && selected < today ? today : selected}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}

/** Six weeks with up to three dots a day, or only the selected day's week. */
function MonthGrid({
  days,
  month,
  events,
  selected,
  week,
  onSelect,
  onWeek,
}: {
  days: Date[];
  month: Date;
  events: AgendaEvent[];
  selected: string;
  week: boolean;
  onSelect: (day: string) => void;
  onWeek: (week: boolean) => void;
}) {
  const c = usePalette();
  const today = dateKey(new Date());
  const at = days.findIndex(day => dateKey(day) === selected);
  const first = at - (at % 7);
  const shown = week ? days.slice(first, first + 7) : days;
  const circle = 32 * c.fontScale;
  return (
    <View
      style={{
        backgroundColor: c.surface,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: c.line,
        paddingHorizontal: space.xs,
        paddingTop: space.sm,
      }}
    >
      <View
        style={{ flexDirection: 'row' }}
        importantForAccessibility="no-hide-descendants"
      >
        {weekdayLetters(days).map((day, index) => (
          <AppText
            key={index}
            role="caption"
            tone="muted"
            style={{ flex: 1, textAlign: 'center' }}
          >
            {day}
          </AppText>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {shown.map(day => {
          const key = dateKey(day);
          const on = events.filter(event => eventOnDay(event, key));
          const colors = [
            ...new Set(on.map(event => event.category?.color || c.primary)),
          ].slice(0, 3);
          const active = key === selected;
          const label = t(on.length === 1 ? '{date}, 1 event' : '{date}, {count} events', {
            date: day.toLocaleDateString(getLocale(), {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            }),
            count: on.length,
          });
          return (
            <Pressable
              key={key}
              testID={`day-${key}`}
              accessibilityRole="button"
              accessibilityLabel={key === today ? `${t('Today')}, ${label}` : label}
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(key)}
              style={({ pressed }) => ({
                width: `${100 / 7}%`,
                minHeight: c.compact ? 44 : TARGET,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <View
                style={{
                  minWidth: circle,
                  height: circle,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: radius.full,
                  // Today keeps its ring while another day is open.
                  borderWidth: key === today ? 2 : 0,
                  borderColor: c.primary,
                  backgroundColor: active ? c.primary : 'transparent',
                }}
              >
                <AppText
                  maxFontSizeMultiplier={1.3}
                  style={{
                    color: active
                      ? c.onPrimary
                      : day.getMonth() === month.getMonth()
                      ? c.text
                      : c.muted,
                    fontWeight: key === today || active ? '600' : '400',
                  }}
                >
                  {day.getDate()}
                </AppText>
              </View>
              <View style={{ flexDirection: 'row', gap: 3, height: 5 }}>
                {colors.map(color => (
                  <View
                    key={color}
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: radius.full,
                      backgroundColor: color,
                    }}
                  />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        testID="agenda-collapse"
        accessibilityRole="button"
        accessibilityLabel={week ? t('Show the whole month') : t('Show only one week')}
        onPress={() => onWeek(!week)}
        style={({ pressed }) => ({
          minHeight: TARGET,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Icon name={week ? 'chevron-down' : 'chevron-up'} color={c.muted} />
      </Pressable>
    </View>
  );
}

type Details = {
  comments: { id: string; body: string; author: string; date: string }[];
  checklist: { id: string; label: string; isDone: boolean }[];
  attachments: { id: string; name: string }[];
  files: { id: string; name: string }[];
};
const ANSWERS = ['YES', 'MAYBE', 'NO'] as const;

/** An event known only by its id, as in a notification. */
export function LinkedEvent({
  id,
  ...rest
}: {
  id: string;
  navigate: (route: Route) => void;
  back: () => void;
}) {
  const { data, error, refresh } = useResource<AgendaEvent>(`event/${id}/summary`);
  if (data) return <EventScreen event={data} {...rest} />;
  return (
    <Page>
      {error ? <ErrorState message={error} onRetry={() => void refresh()} /> : <Skeleton rows={4} />}
    </Page>
  );
}

export function EventScreen({
  event,
  navigate,
  back,
}: {
  event: AgendaEvent;
  navigate: (route: Route) => void;
  back: () => void;
}) {
  const c = usePalette();
  const { data, loading, error, refresh } = useResource<Details>(`event/${event.id}`);
  const { session } = useClient();
  const action = useAction();
  const notify = useSnackbar();
  const [editing, setEditing] = useState(false);
  const [comment, setComment] = useState('');
  const [checklist, setChecklist] = useState('');
  const [file, setFile] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(
    event.attendees.find(attendee => attendee.memberId === session?.memberId)?.rsvp || 'NONE',
  );
  const own = event.createdByMemberId === session?.memberId;
  const may = (permission: string) => Boolean(session?.permissions.includes(permission));
  const reachable = own || event.visibility !== 'PRIVATE';
  const canEdit =
    reachable && (may('agenda.event.update.any') || (own && may('agenda.event.update.own')));
  const canDelete =
    reachable && (may('agenda.event.delete.any') || (own && may('agenda.event.delete.own')));
  const change = async (operation: string, values: Record<string, unknown>) => {
    setBusy(true);
    try {
      await action('event-detail', event.id, operation, values);
      if (operation === 'comment') setComment('');
      if (operation === 'checklist') setChecklist('');
      if (operation === 'attach') setFile('');
      await refresh();
    } catch (problem) {
      notifyError(problem);
    } finally {
      setBusy(false);
    }
  };
  const respond = async (next: string) => {
    const before = answer;
    setAnswer(next);
    try {
      await action('rsvp', event.id, next);
      notify({ message: t('Response saved') });
    } catch (problem) {
      setAnswer(before);
      notifyError(problem);
    }
  };
  const visit = (url: string) => {
    void Linking.openURL(url).catch(notifyError);
  };
  const icon = (name: IconName) => <Icon name={name} color={c.muted} />;

  const now = new Date();
  const first = new Date(event.startAt);
  // The end is exclusive: midnight belongs to the day before.
  const last = new Date(Math.max(first.getTime(), Date.parse(event.endAt) - 1));
  const oneDay = dateKey(first) === dateKey(last);
  const times = event.allDay
    ? t('All day')
    : oneDay
    ? `${timeLabel(event.startAt)} – ${timeLabel(event.endAt)}`
    : `${longDate(first, now)}, ${timeLabel(event.startAt)} – ${longDate(last, now)}, ${timeLabel(
        event.endAt,
      )}`;
  const others = event.attendees.filter(attendee => attendee.memberId !== session?.memberId);
  const inset = { padding: space.lg, gap: space.md };
  return (
    <>
      <Page onRefresh={refresh}>
        <View style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <View
              style={{
                width: 4,
                borderRadius: radius.full,
                backgroundColor: event.category?.color || c.primary,
              }}
            />
            <View style={{ flex: 1 }}>
              <AppText role="title" accessibilityRole="header">
                {event.title}
              </AppText>
              {event.category ? (
                <AppText role="secondary" tone="muted">
                  {event.category.name}
                </AppText>
              ) : null}
            </View>
          </View>
          {event.description ? <AppText selectable>{event.description}</AppText> : null}
        </View>
        <ListGroup>
          <ListRow
            leading={icon('clock')}
            title={
              oneDay
                ? longDate(first, now)
                : `${longDate(first, now)} – ${longDate(last, now)}`
            }
            detail={times}
          />
          {event.recurrenceRule ? (
            <ListRow
              leading={icon('repeat')}
              title={
                repeatChoices(event.recurrenceRule).find(
                  choice => choice.value === event.recurrenceRule,
                )!.label
              }
            />
          ) : null}
          {event.location ? (
            <ListRow
              leading={icon('place')}
              title={event.location}
              detail={t('Open map')}
              onPress={() => visit(`geo:0,0?q=${encodeURIComponent(event.location!)}`)}
            />
          ) : null}
          {event.videoCallLink ? (
            <ListRow
              leading={icon('video')}
              title={t('Join video call')}
              onPress={() => visit(event.videoCallLink!)}
            />
          ) : null}
          {event.visibility === 'PRIVATE' ? (
            <ListRow leading={icon('lock')} title={t('Only me')} />
          ) : null}
        </ListGroup>
        <View style={{ gap: space.sm }}>
          <SectionHeader
            title={t('Your response')}
            action={
              answer === 'NONE'
                ? undefined
                : { label: t('Clear'), onPress: () => void respond('NONE') }
            }
          />
          <SegmentedControl
            label={t('Your response')}
            testID="rsvp"
            value={answer}
            onChange={next => void respond(next)}
            options={ANSWERS.map(value => ({ value: value as string, label: rsvpLabel(value) }))}
          />
          <ListGroup>
            {others.map(attendee => (
              <ListRow
                key={attendee.memberId}
                leading={<Avatar name={attendee.member.displayName} size={36} />}
                title={attendee.member.displayName}
                trailing={rsvpLabel(attendee.rsvp)}
              />
            ))}
          </ListGroup>
        </View>
        {error ? (
          <ErrorBanner
            message={error}
            retry={() => {
              void refresh();
            }}
          />
        ) : null}
        {loading && !data ? <Skeleton rows={2} /> : null}
        {data && (canEdit || data.checklist.length) ? (
          <View style={{ gap: space.sm }}>
            <SectionHeader title={t('Checklist')} />
            <ListGroup>
              {data.checklist.map(item => (
                <View
                  key={item.id}
                  style={{ paddingHorizontal: space.lg, paddingVertical: space.xs }}
                >
                  <Toggle
                    label={item.label}
                    value={item.isDone}
                    onChange={checked => {
                      if (canEdit)
                        void change('toggle', { itemId: item.id, isDone: String(checked) });
                    }}
                  />
                </View>
              ))}
              {canEdit ? (
                <View style={inset}>
                  <TextField
                    label={t('New checklist item')}
                    value={checklist}
                    onChangeText={setChecklist}
                  />
                  <Button
                    variant="tonal"
                    disabled={busy || !checklist.trim()}
                    onPress={() => void change('checklist', { label: checklist })}
                  >
                    {t('Add checklist item')}
                  </Button>
                </View>
              ) : null}
            </ListGroup>
          </View>
        ) : null}
        {data && (data.attachments.length || (canEdit && data.files.length)) ? (
          <View style={{ gap: space.sm }}>
            <SectionHeader
              title={t('Files')}
              action={
                data.attachments.length
                  ? {
                      label: t('Open family files'),
                      onPress: () => navigate({ name: 'workspace', kind: 'files' }),
                    }
                  : undefined
              }
            />
            <ListGroup>
              {data.attachments.map(attachment => (
                <ListRow
                  key={attachment.id}
                  leading={icon('file')}
                  title={attachment.name}
                  action={
                    canEdit ? (
                      <IconButton
                        icon="close"
                        label={t('Remove {name}', { name: attachment.name })}
                        disabled={busy}
                        onPress={() => void change('detach', { attachmentId: attachment.id })}
                      />
                    ) : undefined
                  }
                />
              ))}
              {canEdit && data.files.length ? (
                <View style={inset}>
                  <Choice
                    label={t('Attach a family file')}
                    value={file}
                    options={[
                      { value: '', label: t('Choose file') },
                      ...data.files.map(item => ({ value: item.id, label: item.name })),
                    ]}
                    onChange={setFile}
                  />
                  {file ? (
                    <Button
                      variant="tonal"
                      disabled={busy}
                      onPress={() => void change('attach', { fileId: file })}
                    >
                      {t('Attach file')}
                    </Button>
                  ) : null}
                </View>
              ) : null}
            </ListGroup>
          </View>
        ) : null}
        {data && (data.comments.length || may('agenda.event.comment')) ? (
          <View style={{ gap: space.sm }}>
            <SectionHeader title={t('Comments')} />
            <ListGroup>
              {data.comments.map(item => (
                <View key={item.id} accessible style={{ padding: space.lg, gap: space.xs }}>
                  <AppText role="secondary" tone="muted">
                    {item.author} · {dayLabel(item.date, now)}
                  </AppText>
                  <AppText>{item.body}</AppText>
                </View>
              ))}
              {may('agenda.event.comment') ? (
                <View style={inset}>
                  <TextField
                    label={t('Your comment')}
                    value={comment}
                    onChangeText={setComment}
                    growTo={5}
                  />
                  <Button
                    variant="tonal"
                    disabled={busy || !comment.trim()}
                    onPress={() => void change('comment', { body: comment })}
                  >
                    {t('Post comment')}
                  </Button>
                </View>
              ) : null}
            </ListGroup>
          </View>
        ) : null}
        {canEdit || canDelete ? (
          <View style={{ gap: space.sm }}>
            {canEdit ? (
              <Button icon="pencil" onPress={() => setEditing(true)}>
                {t('Edit event')}
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                variant="destructiveText"
                icon="trash"
                onPress={() =>
                  confirmDelete(
                    event.title,
                    async () => {
                      await action('event-delete', event.id);
                      back();
                    },
                    event.recurrenceRule
                      ? t('Delete every repeat of {title}?', { title: event.title })
                      : undefined,
                  )
                }
              >
                {event.recurrenceRule ? t('Delete entire series') : t('Delete event')}
              </Button>
            ) : null}
          </View>
        ) : null}
      </Page>
      {editing ? (
        <EventEditor
          event={event}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            back();
          }}
        />
      ) : null}
    </>
  );
}
