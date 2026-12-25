import React from 'react';
import { Alert, AppState, FlatList, PermissionsAndroid, Platform, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Composer } from '../src/conversation/Composer';
import { MessageList } from '../src/conversation/MessageList';
import { setLocale } from '../src/i18n';
import { DEFAULT_QUIET, type NotificationItem } from '../src/notifications/common/settings';
import { useNotifications } from '../src/notifications/context';
import { MuteSheet } from '../src/notifications/MuteSheet';
import { NotificationBanner } from '../src/notifications/NotificationBanner';
import { NotificationProvider } from '../src/notifications/NotificationProvider';
import { NotificationSettingsScreen } from '../src/notifications/NotificationSettings';
import { NotificationsScreen } from '../src/notifications/NotificationsScreen';
import { checkIn, choosePhone, leavePhone, openedNotification } from '../src/notifications/phone';
import { getToken } from '@react-native-firebase/messaging';

const mockAction = jest.fn();
const mockApi = jest.fn();
let mockSignal: () => void = () => {};
const mockChannel: { on: jest.Mock; subscribe: jest.Mock } = {
  on: jest.fn((_type: string, _filter: object, handler: () => void) => {
    mockSignal = handler;
    return mockChannel;
  }),
  subscribe: jest.fn(() => mockChannel),
};
const mockClient = {
  api: mockApi,
  session: { user: { id: 'u1' }, permissions: ['notifications.read'] },
  supabase: { channel: jest.fn(() => mockChannel), removeChannel: jest.fn() },
};
const mockData: Record<string, unknown> = {};
const mockRefresh = jest.fn(async () => {});
jest.mock('../src/client', () => ({
  useClient: () => mockClient,
  useAction: () => mockAction,
  useResource: (path: string) => ({ data: mockData[path], error: '', loading: false, refresh: mockRefresh }),
}));
const mockStored: Record<string, string> = { 'famora.install': 'install-1' };
const mockPhone = {
  current: { supported: false, allowed: true, sound: true, vibrate: true, user: null as string | null },
};
const mockSettings = jest.fn(async () => {});
jest.mock('../src/native', () => ({
  startRecording: jest.fn(),
  stopRecording: jest.fn(),
  secureStorage: {
    getItem: async (key: string) => mockStored[key] ?? null,
    setItem: async (key: string, value: string) => void (mockStored[key] = value),
    removeItem: async (key: string) => void delete mockStored[key],
  },
  pushNative: {
    state: async () => mockPhone.current,
    save: async (user: string | null, sound: boolean, vibrate: boolean) =>
      void (mockPhone.current = { ...mockPhone.current, user, sound, vibrate }),
    openSettings: () => mockSettings(),
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

const item = (id: string, patch: Partial<NotificationItem> = {}): NotificationItem => ({
  id,
  type: 'NEW_DM',
  title: `From ${id}`,
  body: 'Hello',
  link: `/dms?conversation=c-${id}&message=m1`,
  createdAt: '2026-12-24T12:00:00Z',
  readAt: null,
  count: 1,
  conversationId: `c-${id}`,
  ...patch,
});
const live = (...latest: (NotificationItem & { banner: boolean })[]) =>
  mockApi.mockResolvedValue({ unread: latest.length, latest });

let view: ReactTestRenderer.ReactTestRenderer;
const settle = (ms = 0) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const render = async (element: React.ReactElement) => {
  await act(async () => {
    view = ReactTestRenderer.create(element);
  });
  await settle(300);
};
const byId = (testID: string) => view.root.findAll(node => node.props.testID === testID && node.props.onPress)[0];
const press = (testID: string) => act(async () => byId(testID).props.onPress());
const signal = async () => {
  await act(async () => mockSignal());
  await settle(300);
};
let open: ReturnType<typeof useNotifications>;
const Probe = () => {
  open = useNotifications();
  return <Text testID="unread">{open.unread}</Text>;
};
const unread = () => view.root.findAllByProps({ testID: 'unread' })[0].props.children;
const onOpen = jest.fn();
const app = (
  <NotificationProvider>
    <Probe />
    <NotificationBanner onOpen={onOpen} />
  </NotificationProvider>
);

beforeEach(() => {
  jest.useFakeTimers();
  setLocale('en');
  jest.clearAllMocks();
  mockAction.mockReset().mockResolvedValue({});
  AppState.currentState = 'active';
  for (const key of Object.keys(mockData)) delete mockData[key];
});
afterEach(async () => {
  await act(async () => view.unmount());
  jest.useRealTimers();
});

test('only news from now on shows a banner, which opens the exact message', async () => {
  live({ ...item('old'), banner: true });
  await render(app);
  expect(mockClient.supabase.channel).toHaveBeenCalledWith('user:u1:notifications', { config: { private: true } });
  expect(unread()).toBe(1);
  expect(byId('notification-banner')).toBeUndefined();

  live({ ...item('new'), banner: true }, { ...item('old'), banner: true });
  await signal();
  expect(unread()).toBe(2);
  expect(byId('notification-banner').props.accessibilityLabel).toBe('From new, Hello');
  await press('notification-banner');
  expect(onOpen).toHaveBeenCalledWith('/dms?conversation=c-new&message=m1');
  expect(mockAction).toHaveBeenCalledWith('notifications-read', 'new', undefined, undefined);
  expect(byId('notification-banner')).toBeUndefined();
});

test('a banner leaves by itself, and quiet news never makes one', async () => {
  live();
  await render(app);
  live({ ...item('quiet'), banner: false });
  await signal();
  expect(unread()).toBe(1);
  expect(byId('notification-banner')).toBeUndefined();
  live({ ...item('loud'), banner: true });
  await signal();
  expect(byId('notification-banner')).toBeDefined();
  await settle(7000);
  expect(byId('notification-banner')).toBeUndefined();
});

test('the open conversation is read at once, without a banner', async () => {
  live();
  await render(app);
  await act(async () => void open.view('c-a'));
  await settle(300);
  mockAction.mockClear();
  live({ ...item('a'), banner: true });
  await signal();
  expect(byId('notification-banner')).toBeUndefined();
  expect(mockAction).toHaveBeenCalledWith('notifications-read', undefined, undefined, { conversationId: 'c-a' });
});

test('an older server leaves everything as it was', async () => {
  mockApi.mockRejectedValue(new Error('Not found'));
  await render(app);
  expect(unread()).toBe(0);
});

test('the list says what is unread, and opens what it is about', async () => {
  mockData.notifications = [
    item('a', { count: 3 }),
    item('b', { type: 'TASK_ASSIGNED', title: 'Dishes', body: null, link: '/tasks?item=t1', readAt: '2026-12-24T12:00:00Z' }),
  ];
  const navigate = jest.fn();
  await render(<NotificationsScreen navigate={navigate} />);
  expect(byId('notification-a').props.accessibilityLabel).toMatch(/^Unread, From a, 3 messages · Hello/);
  expect(byId('notification-b').props.accessibilityLabel).toMatch(/^Dishes/);
  await press('notification-b');
  expect(navigate).toHaveBeenCalledWith({ name: 'workspace', kind: 'tasks', id: 't1' });
  await press('notification-a');
  expect(navigate).toHaveBeenCalledWith({ name: 'dms', id: 'c-a', message: 'm1' });
});

test('settings send one change at a time', async () => {
  const on = { dms: true, reactions: true, events: true, tasks: true, announcements: true, polls: true, shared: true, files: true, games: true };
  mockData['notification-settings'] = {
    chat: 'mentions',
    categories: on,
    quiet: { ...DEFAULT_QUIET, enabled: true },
    muted: [{ id: 'c1', name: 'Ana', until: null }],
  };
  await render(<NotificationSettingsScreen />);
  const sent = (at = -1) => mockAction.mock.calls.at(at);
  await press('notify-tasks');
  expect(sent()).toEqual(['notification-settings', undefined, undefined, { category: 'tasks', enabled: false }]);
  await press('quiet-day-0');
  expect(sent()![3].quiet).toMatchObject({ enabled: true, days: [1, 2, 3, 4, 5, 6], timeZone: expect.any(String) });
  await press('unmute-c1');
  expect(sent()).toEqual(['notification-mute', 'c1']);
});

describe('this phone', () => {
  const all = { dms: true, reactions: false, events: true, tasks: true, announcements: true, polls: true, shared: true, files: false, games: true };
  const actions = () => mockAction.mock.calls.map(([name, , value, data]) => [name, value ?? data?.renew]);
  const version = Object.getOwnPropertyDescriptor(Platform, 'Version');
  const os = Platform.OS;
  beforeEach(() => {
    Platform.OS = 'android';
    Object.defineProperty(Platform, 'Version', { configurable: true, get: () => 34 });
    mockPhone.current = { supported: true, allowed: false, sound: true, vibrate: true, user: null };
    delete mockStored['famora.push.again'];
    mockAction.mockReset().mockResolvedValue({ on: true });
    mockData['notification-settings'] = {
      chat: 'mentions',
      categories: all,
      push: { available: true, enabled: true, chat: 'mentions', categories: all, lockScreen: 'sender' },
      devices: [{ id: 'd1', installId: 'other', name: 'Google Pixel 7', lastSeen: null, push: true }],
      quiet: DEFAULT_QUIET,
      muted: [],
    };
  });
  afterEach(async () => {
    await act(async () => view.unmount());
    Platform.OS = os;
    Object.defineProperty(Platform, 'Version', version!);
    jest.restoreAllMocks();
  });
  const answer = (button: number) =>
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _text, buttons) => buttons![button].onPress!());

  test('explains before Android asks, and only once turned on', async () => {
    const ask = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('granted');
    const alert = answer(0);
    await render(<NotificationSettingsScreen />);
    expect(ask).not.toHaveBeenCalled();
    await press('phone-push');
    expect(alert).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
    expect(mockAction).not.toHaveBeenCalled();
    answer(1);
    await press('phone-push');
    await settle(10);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(actions()).toEqual([['notification-phone-on', false]]);
    expect(mockPhone.current.user).toBe('u1');
  });
  test('a refusal leads to the settings of the phone', async () => {
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('never_ask_again');
    answer(1);
    await render(<NotificationSettingsScreen />);
    expect(byId('phone-allow')).toBeUndefined();
    await press('phone-push');
    await settle(10);
    await press('phone-allow');
    expect(mockSettings).toHaveBeenCalled();
    expect(byId('phone-test')).toBeUndefined();
  });
  test('has a test, its own choices, and goes dark before the server hears of it', async () => {
    mockPhone.current = { ...mockPhone.current, allowed: true, user: 'u1' };
    await render(<NotificationSettingsScreen />);
    await press('phone-test');
    expect(actions()).toEqual([['notification-test', 'install-1']]);
    await press('phone-sound');
    expect(mockPhone.current).toMatchObject({ sound: false, vibrate: true, user: 'u1' });
    await press('push-polls');
    expect(mockAction).toHaveBeenLastCalledWith('notification-settings', undefined, undefined, { category: 'polls', enabled: false, channel: 'PUSH' });
    await press('device-remove-d1');
    expect(mockAction).toHaveBeenLastCalledWith('notification-device-remove', 'd1');
    mockAction.mockRejectedValue(new Error('offline'));
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await press('phone-push');
    expect(mockPhone.current.user).toBeNull();
  });
  test('the switch answers at once, also after leaving the settings', async () => {
    mockPhone.current.allowed = true;
    let arrive = (_token: string) => {};
    jest.mocked(getToken).mockImplementationOnce(() => new Promise(done => (arrive = done)));
    const row = () => byId('phone-push').props;
    await render(<NotificationSettingsScreen />);
    expect(row().accessibilityState).toEqual({ checked: false, disabled: false });
    await press('phone-push');
    expect(row().accessibilityState).toEqual({ checked: true, disabled: false });
    expect(row().accessibilityLabel).toContain('Turning on…');
    expect(byId('phone-test')).toBeUndefined();
    await act(async () => view.unmount());
    await render(<NotificationSettingsScreen />);
    expect(row().accessibilityState.checked).toBe(true);
    await act(async () => arrive('phone-address-0123456789'));
    await settle(10);
    expect(mockPhone.current.user).toBe('u1');
    expect(row().accessibilityLabel).not.toContain('Turning on…');
    expect(byId('phone-test')).toBeDefined();
  });
  test('tries again when Google has no answer, and says so when nothing helps', async () => {
    mockPhone.current.allowed = true;
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.mocked(getToken).mockRejectedValueOnce(new Error('SERVICE_NOT_AVAILABLE')).mockImplementationOnce(() => new Promise(() => {}));
    await render(<NotificationSettingsScreen />);
    await press('phone-push');
    await settle(20000);
    expect(mockPhone.current.user).toBe('u1');
    expect(alert).not.toHaveBeenCalled();
    await press('phone-push');
    await settle(10);
    expect(mockPhone.current.user).toBeNull();
    mockAction.mockRejectedValue(new Error('offline'));
    await press('phone-push');
    await settle(5000);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(byId('phone-push').props.accessibilityState.checked).toBe(false);
  });
  test('the last of several taps counts, whatever else is going on', async () => {
    mockPhone.current = { ...mockPhone.current, allowed: true, user: 'u1' };
    let answered = () => {};
    mockAction.mockImplementationOnce(() => new Promise(done => (answered = () => done({ on: true }))));
    const start = checkIn('u1', mockAction);
    const off = choosePhone('u1', false, mockAction);
    const on = choosePhone('u1', true, mockAction);
    const last = choosePhone('u1', false, mockAction);
    await settle(10);
    answered();
    await Promise.all([start, off, on, last]);
    expect(actions().map(([name]) => name)).toEqual(['notification-phone-on', 'notification-phone-off']);
    expect(mockPhone.current.user).toBeNull();
  });
  test('signing out stops what was still being turned on', async () => {
    let answered = () => {};
    mockAction.mockImplementationOnce(() => new Promise(done => (answered = () => done({ on: true }))));
    const on = choosePhone('u1', true, mockAction);
    await settle(10);
    await leavePhone();
    answered();
    await on;
    expect(mockPhone.current.user).toBeNull();
  });
  test('says nothing of phones without Firebase or with an older server', async () => {
    mockPhone.current.supported = false;
    await render(<NotificationSettingsScreen />);
    expect(byId('phone-push')).toBeUndefined();
    expect(byId('push-enabled')).toBeDefined();
    delete (mockData['notification-settings'] as Record<string, unknown>).push;
    await render(<NotificationSettingsScreen />);
    expect(byId('push-enabled')).toBeUndefined();
  });
  test('signing out silences it, and only the same member gets it back', async () => {
    mockPhone.current = { ...mockPhone.current, allowed: true, user: 'u1' };
    await leavePhone();
    expect(mockPhone.current.user).toBeNull();
    await checkIn('u2', mockAction);
    expect(mockAction).not.toHaveBeenCalled();
    await checkIn('u1', mockAction);
    expect(actions()).toEqual([['notification-phone-on', false]]);
    expect(mockPhone.current.user).toBe('u1');
    // Removed on another device: the next check-in turns it off here too.
    mockAction.mockResolvedValue({ on: false });
    await checkIn('u1', mockAction);
    expect(actions()[1]).toEqual(['notification-phone-on', true]);
    expect(mockPhone.current.user).toBeNull();
  });
  test('a tap only opens screens of the app', () => {
    const open_ = (link: string) => openedNotification(`famora://open?link=${encodeURIComponent(link)}&id=n1&at=1`);
    expect(open_('/dms?conversation=c1&message=m1')).toEqual({ link: '/dms?conversation=c1&message=m1', id: 'n1' });
    expect(open_('https://example.test')).toBeNull();
    expect(openedNotification('famora://auth/callback?code=1')).toBeNull();
    expect(openedNotification(null)).toBeNull();
  });
});

test('a conversation can be muted for a while', async () => {
  const onChanged = jest.fn();
  await render(<MuteSheet conversationId="c1" mute={null} onClose={jest.fn()} onChanged={onChanged} />);
  await press('mute-8h');
  expect(mockAction).toHaveBeenCalledWith('notification-mute', 'c1', '8h');
  expect(onChanged).toHaveBeenCalled();
});

test('typing @ offers names and puts the chosen one in', async () => {
  const change = jest.fn();
  await render(
    <Composer
      placeholder="Message"
      value="Hi @an"
      onChangeText={change}
      onSend={jest.fn()}
      busy={false}
      people={[{ memberId: 'ana', name: 'Ana Lopez' }, { memberId: 'ben', name: 'Ben' }]}
    />,
  );
  expect(byId('mention-ana')).toBeUndefined();
  const field = view.root.findAll(node => node.props.onSelectionChange)[0];
  await act(async () => field.props.onSelectionChange({ nativeEvent: { selection: { start: 6, end: 6 } } }));
  expect(byId('mention-ben')).toBeUndefined();
  await press('mention-ana');
  expect(change).toHaveBeenCalledWith('Hi @Ana Lopez ');
});

test('a linked message far down stays in view while the list is still drawing', async () => {
  const messages = Array.from({ length: 60 }, (_, i) => ({
    id: `m${i}`,
    body: `Message ${i}`,
    createdAt: new Date(Date.parse('2026-12-24T12:00:00Z') + i * 1000).toISOString(),
    sender: { memberId: 'ben', displayName: 'Ben' },
    isMine: false,
    reactions: [],
    mentions: [],
    attachments: [],
  }));
  await act(async () => {
    view = ReactTestRenderer.create(
      <MessageList messages={messages as never} focus="m50" loading={false} onRefresh={jest.fn()} emptyTitle="" emptyBody="" />,
    );
  });
  const list = view.root.findByType(FlatList);
  const scrollToEnd = jest.fn();
  jest.spyOn(list.instance, 'getScrollResponder').mockReturnValue({ scrollToEnd } as never);
  jest.spyOn(list.instance, 'scrollToOffset').mockImplementation(() => {});
  let drawn = 40;
  const jump = jest.spyOn(list.instance, 'scrollToIndex').mockImplementation((params: unknown) => {
    const { index } = params as { index: number };
    if (index >= drawn) list.props.onScrollToIndexFailed({ index, averageItemLength: 50, highestMeasuredFrameIndex: drawn });
  });
  const atEnd = (height: number) => {
    list.props.onScroll({
      nativeEvent: {
        contentOffset: { x: 0, y: height - 500 },
        contentSize: { width: 400, height },
        layoutMeasurement: { width: 400, height: 500 },
      },
    });
    list.props.onContentSizeChange(400, height);
  };
  await settle(100);
  atEnd(2000); // as far as it is drawn, which is not the end
  await settle(100);
  drawn = 60;
  atEnd(2500);
  await settle(1000);
  expect(jump.mock.lastCall![0]).toMatchObject({ index: 50 });
  expect(scrollToEnd).not.toHaveBeenCalled();
  // Found: reading on to the real end follows new messages again.
  atEnd(3000);
  expect(scrollToEnd).toHaveBeenCalled();
});
