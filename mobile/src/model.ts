import type { ChatMessage, Field, Values, WorkspaceItem, PickedFile } from './types';

import { t } from './i18n';
export function serverAddress(value: string) {
  const url = new URL(value.trim());
  if (url.username || url.password || url.search || url.hash)
    throw new Error(
      t('Enter a server address without credentials, query parameters or fragments.'),
    );
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname))
  )
    throw new Error(t('Use an HTTPS Famora server.'));
  return url.origin;
}
export function initialValues(fields: Field[], existing: Values = {}) {
  return Object.fromEntries(
    fields.map(field => [
      field.name,
      existing[field.name] ?? (field.type === 'checkbox' ? false : field.options?.[0] ?? ''),
    ]),
  ) as Values;
}
/** What the server takes from the app in one request. */
export const MAX_UPLOAD = 4 * 1024 * 1024;
/** What is wrong with a form, by field; empty when it can be sent. */
export function fieldErrors(
  fields: Field[],
  values: Values,
  files: Record<string, PickedFile>,
  editing = false,
): Record<string, string> {
  const problem = (field: Field) => {
    const value = String(values[field.name] ?? '').trim();
    if (field.type === 'file') {
      const file = files[field.name];
      if (field.required && !editing && !file) return t('Choose a file.');
      if (Number(file?.size) > MAX_UPLOAD) return t('Choose a file smaller than 4 MB.');
      return '';
    }
    if (field.required && !value) return t('This field is required.');
    if (field.options && !field.options.includes(value)) return t('Choose one of the options.');
    if (field.type === 'number' && value && !Number.isFinite(Number(value)))
      return t('Enter a number.');
    return '';
  };
  return Object.fromEntries(
    fields.map(field => [field.name, problem(field)]).filter(([, message]) => message),
  );
}
export function toMultipart(values: Values, files: Record<string, PickedFile> = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values))
    if (value != null)
      form.append(key, value === true ? 'on' : value === false ? '' : String(value));
  for (const [key, file] of Object.entries(files))
    form.append(key, {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as unknown as Blob);
  return form;
}
export function optimisticItem(
  values: Values,
  id: string,
  previous?: WorkspaceItem,
): WorkspaceItem {
  return {
    ...previous,
    id,
    title: String(values.title || values.name || values.caption || values.question || 'Untitled'),
    body: String(values.description || values.body || values.notes || ''),
    detail: [values.status, values.priority].filter(Boolean).join(' · '),
    values,
    pending: true,
  };
}
/** Six weeks around a month, from a Monday as on the web. */
export function monthDays(year: number, month: number) {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(year, month, i - offset + 1));
}
export function dateKey(value: Date | string) {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}
type Span = { startAt: string; endAt: string; allDay?: boolean };
/** Whether an event touches a day. Its end is exclusive, as on the web. */
export function eventOnDay(event: Span, key: string) {
  const day = new Date(`${key}T00:00:00`);
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return new Date(event.startAt) < next && new Date(event.endAt) > day;
}
/** Whether an event is in the given month and is not over yet. */
export function eventUpcomingInMonth(event: Span, month: Date, now: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const after = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const end = new Date(event.endAt);
  // An all-day event lasts until its last day is over, whatever its hours.
  const over = end <= now && !(event.allDay && eventOnDay(event, dateKey(now)));
  return !over && new Date(event.startAt) < after && end > first;
}
/** What is still to come in a month, by day. A long event is listed once. */
export function upcomingByDay<T extends Span>(events: T[], month: Date, now: Date) {
  const days = new Map<string, T[]>();
  const first = dateKey(new Date(month.getFullYear(), month.getMonth(), 1));
  const from = [first, dateKey(now)].sort()[1];
  for (const event of [...events].sort(byTime)) {
    if (!eventUpcomingInMonth(event, month, now)) continue;
    // One that already started is listed on the first day shown.
    const day = [dateKey(event.startAt), from].sort()[1];
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b));
}
/** All-day events first, then by starting time. */
export const byTime = (a: Span, b: Span) =>
  Number(b.allDay ?? false) - Number(a.allDay ?? false) ||
  Date.parse(a.startAt) - Date.parse(b.startAt);
export type ThreadRow = {
  message: ChatMessage;
  /** Set when this message opens a new day. */
  opensDay: boolean;
  /** First and last of a run by one sender, each within 5 minutes of the last. */
  first: boolean;
  last: boolean;
};
const RUN_GAP = 5 * 60 * 1000;
/** Groups messages the way a conversation is read. */
export function threadRows(messages: ChatMessage[]): ThreadRow[] {
  const opensDay = (at: number) =>
    !at || dateKey(messages[at].createdAt) !== dateKey(messages[at - 1].createdAt);
  const opensRun = (at: number) => {
    if (opensDay(at)) return true;
    const message = messages[at];
    const previous = messages[at - 1];
    return (
      message.isMine !== previous.isMine ||
      message.sender?.memberId !== previous.sender?.memberId ||
      // Saved and pinned lists run backwards in time.
      Math.abs(Date.parse(message.createdAt) - Date.parse(previous.createdAt)) > RUN_GAP
    );
  };
  return messages.map((message, at) => ({
    message,
    opensDay: opensDay(at),
    first: opensRun(at),
    last: at === messages.length - 1 || opensRun(at + 1),
  }));
}
export function routeForPath(
  path: string,
): { name: string; kind?: string; id?: string; message?: string } | null {
  const url = new URL(path, 'https://famora.invalid');
  const kinds: Record<string, string> = {
    '/tasks': 'tasks',
    '/notebook': 'notebook',
    '/notebook/personal': 'personal',
    '/contacts': 'contacts',
    '/tools/recipes': 'recipes',
    '/announcements': 'announcements',
    '/files': 'files',
    '/memories': 'memories',
    '/tools/polls': 'polls',
  };
  const wanted = (key: string) => {
    const value = url.searchParams.get(key);
    return value ? { [key === 'message' ? 'message' : 'id']: value } : {};
  };
  if (kinds[url.pathname])
    return { name: 'workspace', kind: kinds[url.pathname], ...wanted('item') };
  if (url.pathname === '/agenda' && url.searchParams.get('event'))
    return { name: 'event', ...wanted('event') };
  if (url.pathname === '/chat') return { name: 'chat', ...wanted('message') };
  const shared = /^\/shared(?:\/([\w-]+))?$/.exec(url.pathname);
  if (shared)
    return !shared[1]
      ? { name: 'shared' }
      : shared[1] === 'deleted'
      ? { name: 'shared-deleted' }
      : { name: 'shared-post', id: shared[1] };
  if (url.pathname === '/tools/clock') return { name: 'clock' };
  if (url.pathname === '/games') return { name: 'games' };
  if (url.pathname === '/games/chess') return { name: 'game-chess' };
  if (url.pathname === '/games/uno') return { name: 'game-uno' };
  if (url.pathname === '/games/history')
    return { name: 'game-history', kind: url.searchParams.get('game') ?? undefined };
  const table = /^\/games\/table\/([0-9a-f-]{36})$/i.exec(url.pathname);
  if (table) return { name: 'game-table', id: table[1] };
  if (url.pathname === '/dms')
    return {
      name: 'dms',
      id: url.searchParams.get('conversation') ?? undefined,
      ...wanted('message'),
    };
  if (
    ['/agenda', '/notifications', '/members', '/search', '/settings'].includes(
      url.pathname,
    )
  )
    return { name: url.pathname.slice(1) };
  return null;
}

// Join codes, as the server makes them (src/lib/games/codes.ts): six
// characters without the look-alikes 0, 1, O, I and L.
const JOIN_CODE_PATTERN = /^[2-9A-HJKMNP-Z]{6}$/;
/** Uppercases and removes spaces and dashes; it does not guess look-alikes. */
export function normalizeGameCode(value: string): string {
  return value.toUpperCase().replace(/[\s-]/g, '');
}
export function isValidGameCode(value: string): boolean {
  return JOIN_CODE_PATTERN.test(normalizeGameCode(value));
}
/** Difference between server and device clocks, in milliseconds. */
export function gameClockOffset(serverNow: string, deviceNow = Date.now()): number {
  const server = Date.parse(serverNow);
  return Number.isFinite(server) ? server - deviceNow : 0;
}
export function gameSecondsRemaining(
  deadline: string | null | undefined,
  offsetMs = 0,
  deviceNow = Date.now(),
): number | null {
  if (!deadline) return null;
  const target = Date.parse(deadline);
  if (!Number.isFinite(target)) return null;
  return Math.max(0, Math.ceil((target - (deviceNow + offsetMs)) / 1000));
}
