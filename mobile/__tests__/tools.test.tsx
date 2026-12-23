import React from 'react';
import { Alert, Linking, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { ImageViewer } from '../src/components';
import { setLocale } from '../src/i18n';
import { download } from '../src/native';
import {
  assignee,
  editableFields,
  fileFacts,
  filtersFor,
  matches,
  pollClosed,
  rowDetail,
} from '../src/tools/facts';
import type { Workspace, WorkspaceItem } from '../src/types';
import { FormModal } from '../src/ui';
import { WorkspaceScreen } from '../src/workspace';

const mockCache: Record<string, unknown> = {};
let mockRender: (() => void) | undefined;
const mockApi = jest.fn();
const mockAction = jest.fn();
const mockRefresh = jest.fn(async () => {});
const mockSession = { permissions: [] as string[], modules: {} };
jest.mock('../src/client', () => ({
  useClient: () => ({ api: mockApi, session: mockSession }),
  useAction: () => mockAction,
  getCached: (path: string) => mockCache[path],
  setCached: (path: string, value: unknown) => {
    mockCache[path] = value;
    mockRender?.();
  },
  useResource: (path: string) => {
    const [, set] = jest.requireActual('react').useState(0);
    mockRender = () => set((n: number) => n + 1);
    return { data: mockCache[path], loading: false, error: '', refresh: mockRefresh };
  },
}));
jest.mock('../src/native', () => ({
  pickFile: jest.fn(),
  pickDateTime: jest.fn(),
  download: jest.fn(async () => 1),
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

const task: WorkspaceItem = {
  id: 't1',
  title: 'Buy bread',
  body: 'Two loaves',
  detail: 'TODO · HIGH · 1/2/2030 · Mom',
  values: {
    title: 'Buy bread',
    description: 'Two loaves',
    status: 'TODO',
    priority: 'HIGH',
    dueAt: '2030-01-02T12:00:00.000Z',
    assigneeId: 'm2',
  },
};
const poll: WorkspaceItem = {
  id: 'p1',
  title: 'Pizza?',
  body: 'Choose an option to vote',
  canEdit: false,
  canDelete: true,
  values: { question: 'Pizza?', isMultipleChoice: false },
  options: [
    { id: 'yes', label: 'Yes', votes: 3, mine: true },
    { id: 'no', label: 'No', votes: 1, mine: false },
  ],
};
const workspace = (items: WorkspaceItem[], more: Partial<Workspace> = {}): Workspace => ({
  config: {
    title: 'Tool',
    path: '/',
    read: '',
    create: '',
    update: '',
    delete: '',
    fields: [
      { name: 'title', label: 'Title', required: true },
      { name: 'assigneeId', label: 'Assign to' },
    ],
  },
  items,
  members: [{ id: 'm2', name: 'Mom' }],
  canCreate: true,
  canEdit: true,
  canDelete: true,
  ...more,
});

let view: ReactTestRenderer.ReactTestRenderer;
const open = async (kind: string, data: Workspace, query = '') => {
  mockCache[`workspace/${kind}`] = data;
  await act(async () => {
    view = ReactTestRenderer.create(<WorkspaceScreen kind={kind} query={query} />);
  });
};
const press = (testID: string) =>
  act(async () => {
    view.root
      .findAllByProps({ testID })
      .find(node => node.props.onPress)!
      .props.onPress();
  });
const texts = () =>
  view.root.findAllByType(Text).map(node => [node.props.children].flat(9).join(''));
/** What a request sends, by field. */
const sent = (call: unknown[]) =>
  Object.fromEntries((call[1] as { body: { entries(): Iterable<[string, unknown]> } }).body.entries());

beforeEach(() => {
  setLocale('en');
  jest.clearAllMocks();
  mockApi.mockReset();
  mockAction.mockReset().mockResolvedValue({});
  mockSession.permissions = ['tasks.assign', 'polls.vote'];
});
afterEach(async () => {
  await act(async () => view?.unmount());
});

test('ticking a task sends every field back from the latest copy', async () => {
  const newer = { ...task, values: { ...task.values, description: 'Three loaves' } };
  mockApi.mockResolvedValueOnce(workspace([newer])).mockResolvedValueOnce({ success: 'Saved.' });
  await open('tasks', workspace([task]));
  await press('task-done-t1');
  expect(mockApi.mock.calls[1][0]).toBe('workspace/tasks/t1');
  expect(sent(mockApi.mock.calls[1])).toEqual({
    ...task.values,
    description: 'Three loaves',
    status: 'COMPLETED',
  });
  expect(mockRefresh).toHaveBeenCalled();
});

test('a member who may not assign tasks can still tick an assigned one', async () => {
  mockSession.permissions = [];
  mockApi.mockResolvedValueOnce(workspace([task])).mockResolvedValueOnce({ success: 'Saved.' });
  await open('tasks', workspace([task], { members: [] }));
  await press('task-done-t1');
  expect(sent(mockApi.mock.calls[1])).not.toHaveProperty('assigneeId');
});

test('a failed tick goes back and says so', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockApi.mockRejectedValue(new Error('offline'));
  await open('tasks', workspace([task]));
  await press('task-done-t1');
  expect((mockCache['workspace/tasks'] as Workspace).items[0].values.status).toBe('TODO');
  expect(alert).toHaveBeenCalledWith('Could not complete action', 'offline');
});

test('tasks cannot be ticked without the right to change them', async () => {
  await open('tasks', workspace([task], { canEdit: false }));
  const box = view.root
    .findAllByProps({ testID: 'task-done-t1' })
    .find(node => node.props.accessibilityRole === 'checkbox')!;
  expect(box.props.accessibilityState).toEqual({ checked: false, disabled: true });
});

test('filters and search narrow the list', async () => {
  const done = { ...task, id: 't2', title: 'Water plants', body: '', values: { status: 'COMPLETED' } };
  await open('tasks', workspace([task, done]));
  await press('filter-COMPLETED');
  expect(texts()).toContain('Water plants');
  expect(texts()).not.toContain('Buy bread');
  await press('filter-all');
  await act(async () => view.update(<WorkspaceScreen kind="tasks" query="loaves" />));
  expect(texts()).toContain('Buy bread');
  expect(texts()).not.toContain('Water plants');
});

test('a poll shows shares and your vote, and ignores a repeated answer', async () => {
  await open('polls', workspace([poll]));
  expect(texts()).toEqual(expect.arrayContaining(['75%', '3 votes', '25%', '1 vote', 'Your vote']));
  await press('poll-option-yes');
  expect(mockAction).not.toHaveBeenCalled();
  await press('poll-option-no');
  expect(mockAction).toHaveBeenCalledWith('vote', 'p1', 'no');
  expect(
    (mockCache['workspace/polls'] as Workspace).items[0].options!.map(option => option.votes),
  ).toEqual([2, 2]);
});

test('voting is locked in a closed poll and without the permission', async () => {
  const locked = () =>
    view.root
      .findAllByProps({ testID: 'poll-option-no' })
      .find(node => node.props.accessibilityState)!.props.accessibilityState.disabled;
  await open('polls', workspace([{ ...poll, body: 'Voting closed' }]));
  expect(locked()).toBe(true);
  await act(async () => view.unmount());
  mockSession.permissions = [];
  await open('polls', workspace([poll]));
  expect(locked()).toBe(true);
});

test('a deadline in the past closes a poll before the server says so', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const until = (deadline: string) => ({ ...poll, values: { ...poll.values, deadline } });
  expect(pollClosed(poll, now)).toBe(false);
  expect(pollClosed(until('2026-12-23T11:59:00Z'), now)).toBe(true);
  expect(pollClosed(until('2026-12-23T12:01:00Z'), now)).toBe(false);
});

test('a contact can be called from its row', async () => {
  const visit = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  await open('contacts', workspace([
    { id: 'c1', title: 'Dr. Lane', body: '', values: { name: 'Dr. Lane', phone: '+1 (555) 010-2030' } },
  ]));
  await act(async () =>
    view.root
      .findAllByProps({ accessibilityLabel: 'Call Dr. Lane' })
      .find(node => node.props.onPress)!
      .props.onPress(),
  );
  expect(visit).toHaveBeenCalledWith('tel:%2B15550102030');
});

test('a photo opens on the whole screen and downloads with a new link', async () => {
  const photo = {
    id: 'g1',
    title: 'Beach',
    body: '',
    url: 'https://files.example/old',
    mediaType: 'image/png',
    values: { caption: 'Beach' },
  };
  mockApi.mockResolvedValue(workspace([{ ...photo, url: 'https://files.example/new' }]));
  await open('memories', workspace([photo]));
  await press('item-g1');
  await act(async () => view.root.findByType(ImageViewer).props.onDownload());
  expect(download).toHaveBeenCalledWith('https://files.example/new', 'Beach');
});

test('an item opens to read, and is edited from there', async () => {
  const note = { id: 'n1', title: 'Wifi', body: 'Ask Mom', values: { title: 'Wifi', body: 'Ask Mom' } };
  await open('personal', workspace([note]));
  expect(texts()).toContain('Only you can see these notes.');
  await press('item-n1');
  await press('item-edit');
  expect(view.root.findByType(FormModal).props.values).toBe(note.values);
});

test('forms leave out what the server would ignore or refuse', () => {
  const names = (kind: string, list: string[], editing: boolean, canAssign: boolean) =>
    editableFields(kind, list.map(name => ({ name, label: name })), { editing, canAssign }).map(
      field => field.name,
    );
  expect(names('tasks', ['title', 'assigneeId'], true, false)).toEqual(['title']);
  expect(names('tasks', ['title', 'assigneeId'], false, true)).toEqual(['title', 'assigneeId']);
  expect(names('files', ['name', 'folder', 'file'], true, true)).toEqual(['name']);
  expect(names('files', ['name', 'folder', 'file'], false, true)).toEqual(['name', 'folder', 'file']);
});

test('rows are written in the app language, not in server codes', () => {
  const now = new Date('2026-12-23T12:00:00');
  setLocale('de');
  const late = { ...task, values: { ...task.values, dueAt: '2026-12-20T12:00:00' } };
  expect(rowDetail('tasks', late, now)).toBe('Überfällig: 20. Dez. · Priorität: Hoch');
  const file = {
    id: 'f',
    title: 'Budget',
    body: 'application/pdf · 1,572,864 bytes',
    detail: 'All files',
    values: { name: 'Budget', folder: '' },
  };
  expect(rowDetail('files', file, now)).toBe('PDF · 1,5 MB');
  expect(fileFacts({ ...file, body: 'text/plain · 512 bytes' }).size).toBe('1 KB');
});

test('the assignee is known with and without the member list', () => {
  expect(assignee(task, [{ id: 'm2', name: 'Mom' }])).toBe('Mom');
  expect(assignee(task, [])).toBe('Mom');
  expect(assignee({ ...task, values: { ...task.values, assigneeId: '' } }, [])).toBe('');
});

test('a search reads what is on screen, not the codes behind it', () => {
  const finds = (query: string) => matches('tasks', task, null, query, new Date());
  expect(['loaves', 'mom', 'priority: high'].map(finds)).toEqual([true, true, true]);
  expect(['TODO', '12:00:00', 'm2'].map(finds)).toEqual([false, false, false]);
  expect(matches('polls', poll, null, 'yes', new Date())).toBe(true);
});

test('a tool offers filters only when its items differ', () => {
  const now = new Date();
  const contact = (id: string, category: string) => ({ id, title: id, body: '', values: { category } });
  expect(filtersFor('contacts', [contact('a', 'Health')], now)).toEqual([]);
  expect(
    filtersFor('contacts', [contact('a', 'School'), contact('b', 'Health')], now).map(f => f.value),
  ).toEqual(['Health', 'School']);
  expect(filtersFor('notebook', [contact('a', 'x')], now)).toEqual([]);
});
