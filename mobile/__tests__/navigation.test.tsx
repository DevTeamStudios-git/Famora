/**
 * @format
 */
import React from 'react';
import { BackHandler, Keyboard, Text } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import App from '../App';
import { hidesTabs } from '../src/navigation/routes';

const mockResources: Record<string, unknown> = {};
const mockSession = {
  user: { id: 'user', displayName: 'Alex Example', email: 'test@example.com' },
  memberId: 'me',
  role: 'MEMBER',
  family: { id: 'family', name: 'Test family' },
  permissions: [] as string[],
  preferences: {},
  features: [] as { key: string; enabled: boolean }[],
  preferenceSections: { appearance: { title: 'Appearance', fields: [], defaults: {} } },
  modules: {} as Record<string, unknown>,
};
const mockClient = {
  session: mockSession,
  error: '',
  loading: false,
  server: 'https://famora.example',
  supabase: null,
  api: async () => ({ items: [], page: 1, hasMore: false }),
};
const mockRefresh = jest.fn(async () => {});
jest.mock('../src/client', () => ({
  ClientProvider: ({ children }: { children: React.ReactNode }) => children,
  useClient: () => mockClient,
  useAction: () => jest.fn(),
  getCached: () => undefined,
  setCached: jest.fn(),
  useResource: (path: string | null) => ({
    loading: false,
    error: '',
    refresh: mockRefresh,
    data: path ? mockResources[path] : undefined,
  }),
}));
jest.mock('../src/native', () => ({ pickFile: jest.fn(), pickDateTime: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

let app: ReactTestRenderer;
const open = () =>
  act(async () => {
    app = TestRenderer.create(<App />);
  });
const byId = (testID: string) =>
  app.root.findAll(node => node.props.testID === testID && node.props.onPress)[0];
const byLabel = (label: string) =>
  app.root.findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0];
const press = (node: { props: { onPress?: () => void } }) =>
  act(async () => node.props.onPress!());
const tabs = () =>
  app.root
    .findAll(
      node => typeof node.type === 'string' && String(node.props.testID).startsWith('tab-'),
    )
    .map(node => node.props.testID.slice(4));
const selected = () =>
  app.root.findAll(
    node =>
      typeof node.type === 'string' &&
      node.props.accessibilityRole === 'tab' &&
      node.props.accessibilityState?.selected,
  )[0]?.props.testID;
/** Every heading on screen; the app bar comes first. */
const headings = () =>
  app.root
    .findAll(node => node.type === Text && node.props.accessibilityRole === 'header')
    .map(node => node.props.children);
const tool = (title: string) => ({ title, path: '/', fields: [] });
const workspace = { items: [], members: [], canCreate: false, config: tool('Tasks') };

beforeEach(() => {
  mockSession.permissions = [
    'agenda.read',
    'chat.read',
    'dms.read',
    'members.read',
    'notifications.read',
    'games.play',
    'admin_panel.access',
  ];
  mockSession.features = [];
  mockSession.modules = { tasks: tool('Tasks'), personal: tool('Personal notes') };
  for (const key of Object.keys(mockResources)) delete mockResources[key];
  mockResources['workspace/tasks'] = workspace;
});
afterEach(() => act(async () => app.unmount()));

test('tabs follow the web order and hide what the member cannot use', async () => {
  await open();
  expect(tabs()).toEqual(['home', 'agenda', 'chat', 'tasks', 'more']);
  await act(async () => app.unmount());

  mockSession.permissions = ['agenda.read'];
  mockSession.features = [{ key: 'agenda', enabled: false }];
  mockSession.modules = {};
  await open();
  expect(tabs()).toEqual(['home', 'more']);
  // More leaves out the group that has nothing left in it.
  await press(byId('tab-more'));
  expect(headings()).toEqual(['More', 'Account and admin']);
  expect(byLabel('Settings')).toBeDefined();
  expect(byLabel('Family administration')).toBeUndefined();
});

test('a root tab has search and the avatar, a child screen has a back arrow', async () => {
  await open();
  await press(byId('tab-tasks'));
  expect(selected()).toBe('tab-tasks');
  expect(headings()).toEqual(['Tasks']);
  expect(byLabel('Back')).toBeUndefined();
  // A list searches itself; the other tabs open the family search.
  expect(byLabel('Search Tasks')).toBeDefined();
  await press(byLabel('Your profile and settings'));
  expect(headings()[0]).toBe('Settings');
  expect(byLabel('Search')).toBeUndefined();
  // Still in Tasks, where Back returns to.
  expect(selected()).toBe('tab-tasks');
  await press(byLabel('Back'));
  expect(headings()).toEqual(['Tasks']);
});

test('the search of a list takes the place of its title until it is closed', async () => {
  await open();
  await press(byId('tab-tasks'));
  await press(byLabel('Search Tasks'));
  expect(headings()).toEqual([]);
  expect(app.root.findAllByProps({ testID: 'app-bar-search' }).length).toBeGreaterThan(0);
  await press(byLabel('Close search'));
  expect(headings()).toEqual(['Tasks']);
  await press(byLabel('Search Tasks'));
  await press(byId('tab-home'));
  expect(byLabel('Close search')).toBeUndefined();
  expect(byLabel('Search')).toBeDefined();
});

test('More groups its rows, and a tool opened from it stays under More', async () => {
  await open();
  await press(byId('tab-more'));
  expect(headings()).toEqual(['More', 'Family tools', 'Together', 'Account and admin']);
  expect(byId('tool-games')).toBeDefined();
  expect(byLabel('Personal notes, Only you can read these notes')).toBeDefined();
  await press(byId('tool-tasks'));
  expect(headings()).toEqual(['Tasks']);
  expect(selected()).toBe('tab-more');
  expect(byLabel('Back')).toBeDefined();
});

test('Shared is a tool under More for those who can see it, never a tab', async () => {
  await open();
  await press(byId('tab-more'));
  expect(byId('tool-shared')).toBeUndefined();
  await act(async () => app.unmount());

  mockSession.permissions.push('shared.read');
  await open();
  expect(tabs()).toEqual(['home', 'agenda', 'chat', 'tasks', 'more']);
  await press(byId('tab-more'));
  await press(byId('tool-shared'));
  expect(headings()[0]).toBe('Shared');
  expect(byLabel('Search titles, descriptions and tags')).toBeDefined();
  await press(byLabel('Recently deleted'));
  expect(headings()[0]).toBe('Recently deleted');
  await act(async () => app.unmount());

  mockSession.features = [{ key: 'shared', enabled: false }];
  await open();
  await press(byId('tab-more'));
  expect(byId('tool-shared')).toBeUndefined();
});

test('a conversation is named after the other person and hides the tabs', async () => {
  const conversation = {
    id: 'c1',
    members: [
      { memberId: 'me', member: { user: { displayName: 'Alex Example' } } },
      { memberId: 'm2', member: { user: { displayName: 'Mom' } } },
    ],
  };
  mockResources.dms = { conversations: [conversation], members: [], messages: [] };
  mockResources['dms/c1'] = mockResources.dms;
  await open();
  await press(byId('tab-more'));
  await press(byLabel('Direct messages, Private conversations with your family'));
  expect(tabs()).toHaveLength(5);
  const row = app.root.findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      node.props.onPress &&
      node.findAll(child => child.type === Text && child.props.children === 'Mom').length > 0,
  );
  await press(row[row.length - 1]);
  expect(headings()).toEqual(['Mom']);
  expect(tabs()).toEqual([]);
  await press(byLabel('Back'));
  expect(headings()[0]).toBe('Direct messages');
  expect(hidesTabs({ name: 'game', id: 'g' })).toBe(true);
});

test('the tabs make room for the keyboard', async () => {
  const listeners: Record<string, (() => void)[]> = {};
  const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((
    event: string,
    run: () => void,
  ) => {
    (listeners[event] ??= []).push(run);
    return { remove: () => {} };
  }) as never);
  await open();
  await act(async () => listeners.keyboardDidShow.forEach(run => run()));
  expect(tabs()).toEqual([]);
  await act(async () => listeners.keyboardDidHide.forEach(run => run()));
  expect(tabs()).toHaveLength(5);
  spy.mockRestore();
});

test('the system back button leaves a child screen, then the tab, then the app', async () => {
  let back: () => unknown = () => null;
  const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, run) => {
    back = run as () => unknown;
    return { remove: () => {} };
  });
  await open();
  await press(byId('tab-more'));
  await press(byId('tool-tasks'));
  let handled: unknown;
  const goBack = () =>
    act(async () => {
      handled = back();
    });
  // An open search closes first.
  await press(byLabel('Search Tasks'));
  await goBack();
  expect(headings()[0]).toBe('Tasks');
  await goBack();
  expect(headings()[0]).toBe('More');
  await goBack();
  expect([handled, selected()]).toEqual([true, 'tab-home']);
  await goBack();
  expect(handled).toBe(false);
  spy.mockRestore();
});
