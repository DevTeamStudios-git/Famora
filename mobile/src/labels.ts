// Readable names for values the server stores or sends as codes ("system",
// "FREQ=DAILY", "PRIVATE"). The stored values never change; only the text does.
// Keys are written out in full so scripts/i18n-mobile.mjs can collect them.
import type { Field } from './types';
import { getLocale, LOCALE_LABELS, t } from './i18n';
import { tKey } from './avatar';
import { dateKey } from './model';
import { PERMISSIONS } from './permissions';

const OPTIONS: Record<string, string> = {
  // Appearance
  system: tKey('Same as phone'),
  light: tKey('Light'),
  dark: tKey('Dark'),
  comfortable: tKey('Comfortable'),
  compact: tKey('Compact'),
  // Calendar views and starting pages
  day: tKey('Day'),
  week: tKey('Week'),
  month: tKey('Month'),
  year: tKey('Year'),
  agenda: tKey('Agenda'),
  home: tKey('Home'),
  chat: tKey('Chat'),
  tasks: tKey('Tasks'),
  // Sorting
  newest: tKey('Newest first'),
  updated: tKey('Recently updated'),
  name: tKey('Name'),
  title: tKey('Title'),
  // Tasks and announcements
  TODO: tKey('To do'),
  IN_PROGRESS: tKey('In progress'),
  COMPLETED: tKey('Completed'),
  LOW: tKey('Low'),
  MEDIUM: tKey('Medium'),
  HIGH: tKey('High'),
  URGENT: tKey('Urgent'),
  NORMAL: tKey('Normal'),
  IMPORTANT: tKey('Important'),
  PUBLISHED: tKey('Published'),
  DRAFT: tKey('Draft'),
  SCHEDULED: tKey('Scheduled'),
  ARCHIVED: tKey('Archived'),
  // Family administration
  ACTIVE: tKey('Active'),
  DISABLED: tKey('Disabled'),
  FAMILY_CHIEF: tKey('Family Chief'),
  CO_FAMILY_CHIEF: tKey('Co-Family Chief'),
  MEMBER: tKey('Member'),
  default: tKey('Follow the role'),
  allow: tKey('Always allow'),
  deny: tKey('Never allow'),
  // Playroom
  'Family names': tKey('Family names'),
  Randomized: tKey('Randomized'),
  "Each question's own": tKey("Each question's own"),
  '10 seconds': tKey('10 seconds'),
  '15 seconds': tKey('15 seconds'),
  '20 seconds': tKey('20 seconds'),
  '30 seconds': tKey('30 seconds'),
  '45 seconds': tKey('45 seconds'),
  '60 seconds': tKey('60 seconds'),
  Standard: tKey('Standard'),
  Classic: tKey('Classic'),
  Relaxed: tKey('Relaxed'),
  Presentation: tKey('Presentation'),
  // Date formats, shown as an example so nobody has to read a pattern
  locale: tKey('Same as app language'),
  'yyyy-MM-dd': '2026-12-31',
  'dd/MM/yyyy': '31/12/2026',
  'MM/dd/yyyy': '12/31/2026',
};

/** What a permission allows, or nothing when this version does not know it. */
export const permissionLabel = (key: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(PERMISSIONS, key) ? t(PERMISSIONS[key]) : undefined;

/** The text for one of a field's options. */
export function optionLabel(option: string): string {
  if (Object.prototype.hasOwnProperty.call(LOCALE_LABELS, option))
    return LOCALE_LABELS[option as keyof typeof LOCALE_LABELS];
  if (Object.prototype.hasOwnProperty.call(OPTIONS, option)) return t(OPTIONS[option]);
  const permission = permissionLabel(option);
  if (permission) return permission;
  return t(option.replaceAll('_', ' '));
}

/** What a setting is set to, as the settings screens show it. */
export function preferenceLabel(field: Field, value: unknown): string {
  if (field.type === 'checkbox') return value === true ? t('On') : t('Off');
  // A form shows the first option when nothing is stored; say the same here.
  const current = String(value ?? '') || field.options?.[0] || '';
  if (!current) return t('Not set');
  return (
    field.choices?.find(choice => choice.value === current)?.label ??
    (field.options ? optionLabel(current) : current)
  );
}

const REPEATS: Record<string, string> = {
  '': tKey('Does not repeat'),
  'FREQ=DAILY': tKey('Every day'),
  'FREQ=WEEKLY': tKey('Every week'),
  'FREQ=MONTHLY': tKey('Every month'),
  'FREQ=YEARLY': tKey('Every year'),
};
/** Repeat choices, keeping a series' own rule when it is not a preset. */
export function repeatChoices(current?: string) {
  const choices = Object.entries(REPEATS).map(([value, label]) => ({
    value,
    label: t(label),
  }));
  if (current && !(current in REPEATS)) choices.push({ value: current, label: t('Custom repeat') });
  return choices;
}

export const visibilityChoices = () => [
  { value: 'FAMILY', label: t('Whole family') },
  { value: 'PRIVATE', label: t('Only me') },
];

const REMINDER_LABELS: Record<number, string> = {
  5: tKey('5 minutes before'),
  10: tKey('10 minutes before'),
  15: tKey('15 minutes before'),
  30: tKey('30 minutes before'),
  60: tKey('1 hour before'),
  1440: tKey('1 day before'),
  10080: tKey('1 week before'),
};
export const REMINDERS = Object.keys(REMINDER_LABELS).map(Number);
export const reminderLabel = (minutes: number): string =>
  minutes in REMINDER_LABELS
    ? t(REMINDER_LABELS[minutes])
    : t('{count} minutes before', { count: minutes });

export function rsvpLabel(rsvp: string): string {
  if (rsvp === 'YES') return t('Going');
  if (rsvp === 'NO') return t('Not going');
  if (rsvp === 'MAYBE') return t('Maybe');
  return t('No reply');
}

/** One-letter weekday names in the app's language, in the grid's order. */
export function weekdayLetters(days: Date[]): string[] {
  return days.slice(0, 7).map(day => day.toLocaleDateString(getLocale(), { weekday: 'narrow' }));
}

export function greeting(name: string, now: Date): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return t('Good morning, {name}', { name });
  if (hour >= 12 && hour < 18) return t('Good afternoon, {name}', { name });
  return t('Good evening, {name}', { name });
}

/** "Tuesday, December 22", with the year once it is another one. */
export function longDate(date: Date, now = date): string {
  return date.toLocaleDateString(getLocale(), {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}
/** A day in a conversation: today, yesterday, or its date. */
export function dayLabel(value: string, now = new Date()): string {
  const key = dateKey(value);
  if (key === dateKey(now)) return t('Today');
  if (key === dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)))
    return t('Yesterday');
  return longDate(new Date(value), now);
}
/** A day in a row: "Today", "Tomorrow" or "Dec 28". */
export function shortDay(value: string, now = new Date()): string {
  const date = new Date(value);
  const key = dateKey(date);
  if (key === dateKey(now)) return t('Today');
  if (key === dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)))
    return t('Tomorrow');
  return date.toLocaleDateString(getLocale(), {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}
/** The same, with the hour while it is close: "Today, 5:00 PM". */
export function shortWhen(value: string, now = new Date()): string {
  const soon = [0, 1].some(
    days =>
      dateKey(value) === dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)),
  );
  return soon ? `${shortDay(value, now)}, ${timeLabel(value)}` : shortDay(value, now);
}
export const fullWhen = (value: string): string =>
  `${longDate(new Date(value), new Date())}, ${timeLabel(value)}`;
export const timeLabel = (value: string | Date): string =>
  new Date(value).toLocaleTimeString(getLocale(), { hour: 'numeric', minute: '2-digit' });

/** When an event happens on one of its days. */
export function eventTime(
  event: { startAt: string; endAt: string; allDay?: boolean },
  day: string,
): string {
  if (event.allDay) return t('All day');
  if (dateKey(event.startAt) === day) return timeLabel(event.startAt);
  const next = new Date(`${day}T00:00:00`);
  next.setDate(next.getDate() + 1);
  // It started earlier: either it ends today, or it fills the day.
  return new Date(event.endAt) < next
    ? t('Until {time}', { time: timeLabel(event.endAt) })
    : t('All day');
}
/** What a row says about an event besides its name and time. */
export function eventDetail(event: {
  startAt: string;
  endAt: string;
  location?: string;
  recurrenceRule?: string;
}): string {
  // The end is exclusive: midnight belongs to the day before.
  const last = new Date(Math.max(Date.parse(event.startAt), Date.parse(event.endAt) - 1));
  return [
    dateKey(event.startAt) !== dateKey(last) &&
      t('Until {time}', {
        time: last.toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' }),
      }),
    event.location,
    event.recurrenceRule && t('Repeating event'),
  ]
    .filter(Boolean)
    .join(' · ');
}
export function fileSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1
    ? `${mb.toLocaleString(getLocale(), { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
/** 75 seconds as "1:15". */
export const duration = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
