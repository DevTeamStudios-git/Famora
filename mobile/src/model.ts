import type { Field, Values, WorkspaceItem, PickedFile } from './types';

import { t } from './i18n';
export function serverAddress(value: string) {
  const url = new URL(value.trim());
  if (url.username || url.password || url.search || url.hash)
    throw new Error(
      t(
        'Enter a server address without credentials, query parameters or fragments.',
      ),
    );
  if (
    url.protocol !== 'https:' &&
    !(
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)
    )
  )
    throw new Error(t('Use an HTTPS Famora server.'));
  return url.origin;
}
export function initialValues(fields: Field[], existing: Values = {}) {
  return Object.fromEntries(
    fields.map(field => [
      field.name,
      existing[field.name] ??
        (field.type === 'checkbox' ? false : field.options?.[0] ?? ''),
    ]),
  ) as Values;
}
export function validateFields(
  fields: Field[],
  values: Values,
  files: Record<string, PickedFile>,
  editing = false,
) {
  for (const field of fields) {
    if (
      field.required &&
      field.type === 'file' &&
      !editing &&
      !files[field.name]
    )
      return `Choose ${field.label.toLowerCase()}.`;
    if (
      field.required &&
      field.type !== 'file' &&
      !String(values[field.name] ?? '').trim()
    )
      return `${field.label} is required.`;
    if (
      field.options &&
      !field.options.includes(String(values[field.name] ?? ''))
    )
      return `Choose a valid ${field.label.toLowerCase()}.`;
    if (
      field.type === 'number' &&
      values[field.name] !== '' &&
      !Number.isFinite(Number(values[field.name]))
    )
      return `${field.label} must be a number.`;
    if (
      files[field.name]?.size &&
      Number(files[field.name].size) > 4 * 1024 * 1024
    )
      return 'Choose a file smaller than 4 MB.';
  }
  return null;
}
export function toMultipart(
  values: Values,
  files: Record<string, PickedFile> = {},
) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values))
    if (value != null)
      form.append(
        key,
        value === true ? 'on' : value === false ? '' : String(value),
      );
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
    title: String(
      values.title ||
        values.name ||
        values.caption ||
        values.question ||
        'Untitled',
    ),
    body: String(values.description || values.body || values.notes || ''),
    detail: [values.status, values.priority].filter(Boolean).join(' · '),
    values,
    pending: true,
  };
}
export function monthDays(year: number, month: number) {
  const offset = new Date(year, month, 1).getDay();
  return Array.from(
    { length: 42 },
    (_, i) => new Date(year, month, i - offset + 1),
  );
}
export function dateKey(value: Date | string) {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0',
  )}-${String(date.getDate()).padStart(2, '0')}`;
}
export function routeForPath(
  path: string,
): { name: string; kind?: string; id?: string } | null {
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
  if (kinds[url.pathname])
    return { name: 'workspace', kind: kinds[url.pathname] };
  if (url.pathname === '/dms')
    return {
      name: 'dms',
      id: url.searchParams.get('conversation') ?? undefined,
    };
  if (
    [
      '/agenda',
      '/chat',
      '/notifications',
      '/members',
      '/search',
      '/settings',
    ].includes(url.pathname)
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
export function gameClockOffset(
  serverNow: string,
  deviceNow = Date.now(),
): number {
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
export type MobileQuestionDraft = {
  type: 'SINGLE_CHOICE' | 'TRUE_FALSE' | 'MULTIPLE_SELECT';
  prompt: string;
  options: { text: string; isCorrect: boolean }[];
};
/**
 * First problem that would stop this question from being published, worded
 * as the server words it (questionIssues in src/lib/validation/games.ts).
 * For the editor's feedback only: the server checks again when saving.
 */
export function validateGameQuestion(
  question: MobileQuestionDraft,
  number = 1,
): string | null {
  const label = t('Question {number}', { number });
  if (!question.prompt.trim())
    return t('{label} needs question text.', { label });
  const count = question.options.length;
  const min = 2;
  const max = question.type === 'TRUE_FALSE' ? 2 : 6;
  if (question.type === 'TRUE_FALSE' && count !== 2)
    return t('{label} must have exactly two answers.', { label });
  if (count < min)
    return t('{label} needs at least {min} answers.', { label, min });
  if (count > max)
    return t('{label} can have at most {max} answers.', { label, max });
  if (question.options.some(option => !option.text.trim()))
    return t('{label} has an empty answer.', { label });
  const texts = question.options.map(option =>
    option.text.trim().toLowerCase(),
  );
  if (new Set(texts).size !== texts.length)
    return t('{label} has two identical answers.', { label });
  const correct = question.options.filter(option => option.isCorrect).length;
  if (question.type === 'MULTIPLE_SELECT') {
    if (correct < 1)
      return t('{label} needs at least one correct answer.', { label });
  } else if (correct !== 1)
    return t('{label} needs exactly one correct answer.', { label });
  return null;
}
