import React from 'react';
import { AppState, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Avatar } from '../src/components';
import { setLocale } from '../src/i18n';
import { MembersScreen } from '../src/resources';
import { MyStatusRow } from '../src/status/StatusSheet';
import { StatusProvider } from '../src/status/StatusProvider';
import type { StatusSnapshot } from '../src/status/common/status';

const mockAction = jest.fn();
const mockHandlers: Record<string, () => void> = {};
const mockChannel: { on: jest.Mock; subscribe: jest.Mock } = {
  on: jest.fn((_type: string, { event }: { event: string }, handler: () => void) => {
    mockHandlers[event] = handler;
    return mockChannel;
  }),
  subscribe: jest.fn(() => mockChannel),
};
const mockClient = {
  session: { memberId: 'me', family: { id: 'f' } } as object | null,
  supabase: { channel: jest.fn(() => mockChannel), removeChannel: jest.fn() },
};
jest.mock('../src/client', () => ({
  useClient: () => mockClient,
  useAction: () => mockAction,
  useResource: () => ({
    data: [
      { id: 'ana', displayRole: 'MEMBER', user: { displayName: 'Ana' } },
      { id: 'ben', displayRole: 'MEMBER', user: { displayName: 'Ben' } },
      { id: 'invite-1', displayRole: 'MEMBER', invited: true, user: { displayName: 'Cleo' } },
    ],
    loading: false,
    error: '',
    refresh: jest.fn(async () => {}),
  }),
}));
const mockStore = new Map<string, string>();
jest.mock('../src/native', () => ({
  secureStorage: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockStore.set(key, value),
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

const snapshot = (me = {}, members: StatusSnapshot['members'] = {}): StatusSnapshot => ({
  me: { mode: 'AUTOMATIC', emoji: null, message: null, clearsAt: null, state: 'ONLINE', shared: true, ...me },
  members,
});
const everyone = snapshot({}, { ana: { state: 'DND', emoji: '📚', message: 'Exam' } });
let view: ReactTestRenderer.ReactTestRenderer;
let changed: (state: string) => void;
const render = async (children: React.ReactNode) => {
  await act(async () => {
    view = ReactTestRenderer.create(<StatusProvider>{children}</StatusProvider>);
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
};
const byId = (testID: string) => view.root.findAll(node => node.props.testID === testID);
const press = (testID: string) =>
  act(async () => byId(testID).find(node => node.props.onPress)!.props.onPress());
const beats = () => mockAction.mock.calls.filter(([name]) => name === 'status-beat');
const appIs = (state: string) => {
  AppState.currentState = state as never;
  return act(async () => changed(state));
};

beforeEach(() => {
  jest.useFakeTimers();
  setLocale('en');
  jest.clearAllMocks();
  mockAction.mockReset().mockResolvedValue(everyone);
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, handler) => {
    changed = handler as (state: string) => void;
    return { remove: jest.fn() } as never;
  });
});
afterEach(async () => {
  await act(async () => view.unmount());
  jest.useRealTimers();
});

test('members show a status in words and as a drawing; an invitation has none', async () => {
  await render(<MembersScreen />);
  const labels = view.root
    .findAll(node => typeof node.type === 'string' && node.props.accessible)
    .map(node => node.props.accessibilityLabel);
  expect(labels).toEqual(['Ana, Do not disturb · 📚 Exam · Member', 'Ben, Offline · Member', 'Cleo, Member']);
  expect(byId('status-DND').length).toBeGreaterThan(0);
});

test('an older server leaves avatars as they were', async () => {
  mockAction.mockRejectedValue(new Error('Unknown action.'));
  await render(<Avatar name="Ana" member="ana" />);
  expect(byId('status-OFFLINE')).toHaveLength(0);
});

test('beats every minute in front, once on the way out, and after a signal', async () => {
  await render(null);
  expect(beats()).toHaveLength(1);
  expect(beats()[0][3]).toMatchObject({ foreground: true });
  expect(beats()[0][3].install).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(60_000);
  });
  expect(beats()).toHaveLength(2);
  expect(beats()[1][3].install).toBe(beats()[0][3].install);
  await act(async () => {
    mockHandlers.status();
    await jest.advanceTimersByTimeAsync(1600);
  });
  expect(beats()).toHaveLength(3);
  await appIs('background');
  expect(beats()).toHaveLength(4);
  expect(beats()[3][3]).toMatchObject({ foreground: false });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(600_000);
  });
  expect(beats()).toHaveLength(4);
  await appIs('active');
  expect(beats()).toHaveLength(5);
  expect(beats()[4][3].idle).toBeLessThan(1);
});

test('choosing a status sends it and shows the answer', async () => {
  await render(<MyStatusRow />);
  await press('settings-status');
  await press('status-mode-BUSY');
  await act(async () =>
    byId('status-message').find(node => node.props.onChangeText)!.props.onChangeText('Exam'),
  );
  await press('status-emoji-📚');
  await press('status-clear-4h');
  mockAction.mockResolvedValue(snapshot({ mode: 'BUSY', state: 'BUSY', emoji: '📚', message: 'Exam' }));
  await press('status-save');
  expect(mockAction).toHaveBeenLastCalledWith(
    'status-set',
    undefined,
    undefined,
    expect.objectContaining({ mode: 'BUSY', emoji: '📚', message: 'Exam', clear: '4h' }),
  );
  const texts = view.root.findAllByType(Text).map(node => [node.props.children].flat(9).join(''));
  expect(texts).toContain('Busy · 📚 Exam');
  expect(byId('status-save')).toHaveLength(0);
});

test('nothing is asked for before signing in', async () => {
  const { session } = mockClient;
  mockClient.session = null;
  await render(<MyStatusRow />);
  mockClient.session = session;
  expect(mockAction).not.toHaveBeenCalled();
  expect(byId('settings-status')).toHaveLength(0);
});
