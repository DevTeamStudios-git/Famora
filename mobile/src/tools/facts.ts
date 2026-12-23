import { tKey } from '../avatar';
import { getLocale, t } from '../i18n';
import type { IconName } from '../icons';
import { fileSize, optionLabel, shortWhen } from '../labels';
import type { Field, Values, Workspace, WorkspaceItem } from '../types';

/*
 * What the family tools show about an item. Everything comes from its values:
 * the server's own `detail` and `body` lines are written in English codes.
 */
const text = (item: WorkspaceItem, name: string) => String(item.values[name] ?? '').trim();
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();
const join = (parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ');

export const isDone = (item: WorkspaceItem) => item.values.status === 'COMPLETED';
export const isOverdue = (item: WorkspaceItem, now: Date) =>
  !isDone(item) && !!item.values.dueAt && new Date(String(item.values.dueAt)) < now;

/**
 * Who a task is for. Members who may not assign tasks get no member list, so
 * their only source is the line "STATUS · PRIORITY · due date · name".
 */
export function assignee(item: WorkspaceItem, members: Workspace['members']): string {
  if (!item.values.assigneeId) return '';
  const known = members.find(member => member.id === item.values.assigneeId)?.name;
  if (known) return known;
  const parts = (item.detail ?? '').split(' · ');
  return parts.slice(item.values.dueAt ? 3 : 2).join(' · ');
}

/** The server says it with this sentence only; a deadline is also data. */
export const CLOSED = 'Voting closed';
export const pollClosed = (item: WorkspaceItem, now: Date) =>
  item.body === CLOSED ||
  (!!item.values.deadline && new Date(String(item.values.deadline)) <= now);

/** Type and size, which the server sends as "image/png · 90,000 bytes". */
export function fileFacts(item: WorkspaceItem): { mime: string; size: string } {
  const [mime = '', size = ''] = item.body.split(' · ');
  const bytes = Number(size.replace(/\D/g, ''));
  return { mime: mime.includes('/') ? mime : '', size: bytes ? fileSize(bytes) : '' };
}
const DOCUMENTS: [RegExp, string][] = [
  [/pdf/, 'PDF'],
  [/spreadsheet|excel/, tKey('Spreadsheet')],
  [/presentation|powerpoint/, tKey('Presentation')],
  [/^text\//, tKey('Text')],
];
export function fileType(mime: string): { label: string; icon: IconName } {
  if (mime.startsWith('image/')) return { label: t('Photo'), icon: 'memories' };
  if (mime.startsWith('video/')) return { label: t('Video'), icon: 'video' };
  if (mime.startsWith('audio/')) return { label: t('Audio'), icon: 'mic' };
  const label = DOCUMENTS.find(([pattern]) => pattern.test(mime))?.[1];
  return { label: label ? t(label) : t('Document'), icon: 'file' };
}

export function recipeFacts(item: WorkspaceItem): string {
  const minutes = Number(item.values.prepMinutes || 0) + Number(item.values.cookMinutes || 0);
  const servings = Number(item.values.servings || 0);
  return join([
    minutes > 0 && t('{count} min', { count: minutes }),
    servings > 0 &&
      (servings === 1 ? t('1 serving') : t('{count} servings', { count: servings })),
  ]);
}

/** Only what is out of the ordinary: a normal, published post says nothing. */
export function announcementFacts(item: WorkspaceItem): string {
  const { priority, status, scheduledFor, expiresAt } = item.values;
  return join([
    !!priority && priority !== 'NORMAL' && optionLabel(String(priority)),
    !!status && status !== 'PUBLISHED' && optionLabel(String(status)),
    status === 'SCHEDULED' && !!scheduledFor && shortWhen(String(scheduledFor)),
    !!expiresAt && t('Until {time}', { time: shortWhen(String(expiresAt)) }),
  ]);
}

export function pollFacts(item: WorkspaceItem, now: Date): string {
  const closed = pollClosed(item, now);
  return join([
    closed && t('Voting closed'),
    !closed &&
      !!item.values.deadline &&
      t('Until {time}', { time: shortWhen(String(item.values.deadline)) }),
    item.values.isMultipleChoice === true && t('Several answers allowed'),
    item.values.isAnonymous === true && t('Anonymous poll'),
  ]);
}

/** The second line of a row. */
export function rowDetail(kind: string, item: WorkspaceItem, now: Date): string {
  const lines = (...parts: string[]) => parts.filter(Boolean).join('\n');
  switch (kind) {
    case 'tasks': {
      const due = text(item, 'dueAt');
      return join([
        !!due &&
          (isOverdue(item, now)
            ? t('Overdue: {date}', { date: shortWhen(due, now) })
            : shortWhen(due, now)),
        item.values.status === 'IN_PROGRESS' && t('In progress'),
        !isDone(item) &&
          ['HIGH', 'URGENT'].includes(text(item, 'priority')) &&
          t('Priority: {name}', { name: optionLabel(text(item, 'priority')) }),
      ]);
    }
    case 'contacts':
      return text(item, 'category');
    case 'recipes':
      return lines(recipeFacts(item), oneLine(text(item, 'ingredients').split('\n').join(', ')));
    case 'announcements':
      return lines(announcementFacts(item), oneLine(text(item, 'body')));
    case 'files': {
      const { mime, size } = fileFacts(item);
      return join([mime && fileType(mime).label, size, text(item, 'folder')]);
    }
    default:
      return oneLine(text(item, 'body'));
  }
}

export type Filter = { value: string; label: string };
const GROUPED: Record<string, string | undefined> = {
  contacts: 'category',
  files: 'folder',
  memories: 'album',
  announcements: 'status',
};
const pollState = (item: WorkspaceItem, now: Date) => (pollClosed(item, now) ? 'CLOSED' : 'OPEN');
/** What one tool can be narrowed to; nothing when every item is alike. */
export function filtersFor(kind: string, items: WorkspaceItem[], now: Date): Filter[] {
  if (kind === 'tasks')
    return ['TODO', 'IN_PROGRESS', 'COMPLETED'].map(value => ({
      value,
      label: optionLabel(value),
    }));
  if (kind === 'polls')
    return new Set(items.map(item => pollState(item, now))).size > 1
      ? [
          { value: 'OPEN', label: t('Open polls') },
          { value: 'CLOSED', label: t('Closed polls') },
        ]
      : [];
  const name = GROUPED[kind];
  if (!name) return [];
  const values = new Set(items.map(item => text(item, name)));
  // A single group, with or without items outside it, still tells them apart.
  if (values.size < 2) return [];
  return [...values]
    .filter(Boolean)
    .map(value => ({ value, label: kind === 'announcements' ? optionLabel(value) : value }))
    .sort((a, b) => a.label.localeCompare(b.label, getLocale()));
}
const CODES = new Set([
  'status',
  'priority',
  'assigneeId',
  'dueAt',
  'scheduledFor',
  'expiresAt',
  'deadline',
  'isEmergency',
  'isMultipleChoice',
  'isAnonymous',
]);
export function matches(
  kind: string,
  item: WorkspaceItem,
  filter: string | null,
  query: string,
  now: Date,
): boolean {
  if (filter !== null) {
    const value =
      kind === 'polls' ? pollState(item, now) : text(item, GROUPED[kind] ?? 'status');
    if (value !== filter) return false;
  }
  const words = query.trim().toLowerCase();
  if (!words) return true;
  // What can be read on screen, not the codes and dates behind it.
  const written = Object.entries(item.values)
    .filter(([name]) => !CODES.has(name))
    .map(([, value]) => value);
  return [
    item.title,
    ...written,
    rowDetail(kind, item, now),
    assignee(item, []),
    ...(item.options ?? []).map(option => option.label),
  ]
    .join('\n')
    .toLowerCase()
    .includes(words);
}

export type Group = { title?: string; items: WorkspaceItem[] };
/** The server's order, split where one part should stand apart. */
export function groupsFor(kind: string, items: WorkspaceItem[]): Group[] {
  const split = (test: (item: WorkspaceItem) => boolean) => [
    items.filter(test),
    items.filter(item => !test(item)),
  ];
  if (kind === 'tasks') {
    const [done, open] = split(isDone);
    return [{ items: open }, { title: t('Completed'), items: done }];
  }
  if (kind === 'contacts') {
    const [urgent, others] = split(item => item.values.isEmergency === true);
    if (urgent.length)
      return [
        { title: t('Emergency contacts'), items: urgent },
        { title: t('Other contacts'), items: others },
      ];
  }
  return [{ items }];
}

/**
 * The form for an item. An existing file keeps its file and folder on the
 * server, and only some members may assign tasks: those fields would mislead.
 */
export function editableFields(
  kind: string,
  fields: Field[],
  { editing, canAssign }: { editing: boolean; canAssign: boolean },
): Field[] {
  return fields.filter(field => {
    if (kind === 'tasks' && field.name === 'assigneeId') return canAssign;
    if (editing && ['files', 'memories'].includes(kind))
      return !['file', 'folder', 'album'].includes(field.name);
    return true;
  });
}
/** The server refuses an assignee from a member who may not assign tasks. */
export function valuesToSend(kind: string, values: Values, canAssign: boolean): Values {
  if (kind !== 'tasks' || canAssign) return values;
  const allowed = { ...values };
  delete allowed.assigneeId;
  return allowed;
}

export type Fact = { label: string; value: string; icon: IconName; url?: string };
export function contactFacts(item: WorkspaceItem): Fact[] {
  const phone = text(item, 'phone');
  const email = text(item, 'email');
  const address = text(item, 'address');
  const website = text(item, 'website');
  const facts: (Fact | false)[] = [
    !!phone && { label: t('Phone'), value: phone, icon: 'phone', url: phoneUrl(phone) },
    !!email && {
      label: t('Email'),
      value: email,
      icon: 'mail',
      url: `mailto:${encodeURIComponent(email)}`,
    },
    !!address && {
      label: t('Address'),
      value: address,
      icon: 'place',
      url: `geo:0,0?q=${encodeURIComponent(address)}`,
    },
    !!website && {
      label: t('Website'),
      value: website,
      icon: 'link',
      url: /^https?:\/\//i.test(website) ? website : undefined,
    },
  ];
  return facts.filter(fact => fact !== false);
}
/** Keeps what a dialer understands; "ext. 12" and spaces go. */
const phoneUrl = (phone: string) => `tel:${encodeURIComponent(phone.replace(/[^\d+*#,;]/g, ''))}`;
