import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Alert, FlatList, Text } from 'react-native';
import { AgendaScreen } from '../src/agenda';
import { ChatScreen } from '../src/chat';
import { EventEditor } from '../src/EventEditor';
import { Composer } from '../src/conversation/Composer';
import { MessageList } from '../src/conversation/MessageList';
import { setLocale } from '../src/i18n';
import { startRecording, stopRecording } from '../src/native';
import { SettingsScreen } from '../src/settings';
import { Busy, Empty } from '../src/ui';

let mockStatus: ((status: string) => void) | undefined;
const mockChannel = {
  on: () => mockChannel,
  subscribe: (fn: (status: string) => void) => {
    mockStatus = fn;
    return mockChannel;
  },
  send: jest.fn(),
};
const mockSupabase = {
  channel: () => mockChannel,
  // Supabase reports CLOSED to the old callback while removing a channel.
  removeChannel: jest.fn(async () => mockStatus?.('CLOSED')),
};
const mockSession = {
  user: { id: 'user', displayName: 'Alex', email: 'alex@example.com' },
  memberId: 'me',
  family: { id: 'family', name: 'Test family' },
  role: 'MEMBER',
  permissions: ['chat.read', 'chat.send', 'chat.edit_own', 'agenda.read'],
  preferences: {},
  features: [],
  modules: {},
  preferenceSections: {
    appearance: {
      title: 'Appearance',
      fields: [
        { name: 'theme', label: 'Theme', options: ['system', 'light', 'dark'] },
        { name: 'largerText', label: 'Larger text', type: 'checkbox' },
      ],
      defaults: { theme: 'system' },
    },
  },
};
const mockClient = {
  api: jest.fn(),
  session: mockSession,
  supabase: mockSupabase,
  server: 'https://famora.example',
};
const mockRefresh = jest.fn(async () => {});
let mockEvents: unknown[] = [];
const mockChat = {
  conversationId: 'chat',
  messages: [
    {
      id: 'm1',
      body: 'Hello',
      createdAt: '2026-12-22T10:00:00Z',
      isMine: true,
      reactions: [],
      attachments: [],
    },
  ],
};
jest.mock('../src/client', () => ({
  useClient: () => mockClient,
  useAction: () => jest.fn(),
  getCached: () => undefined,
  setCached: jest.fn(),
  useResource: (path: string | null) => ({
    loading: false,
    error: '',
    refresh: mockRefresh,
    data: path?.startsWith('agenda?')
      ? mockEvents
      : path === 'chat'
      ? mockChat
      : undefined,
  }),
}));
jest.mock('../src/native', () => ({
  pickFile: jest.fn(),
  pickDateTime: jest.fn(),
  download: jest.fn(),
  startRecording: jest.fn(),
  stopRecording: jest.fn(),
}));
jest.mock('../src/updater', () => ({
  UpdateSettings: () => null,
  useUpdates: () => ({ state: { currentVersion: '1.2' } }),
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

let view: ReactTestRenderer.ReactTestRenderer;
const render = (element: React.ReactElement) =>
  act(async () => {
    view = ReactTestRenderer.create(element);
  });
const texts = () =>
  view.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat(9).join(''));
beforeEach(() => {
  mockEvents = [];
  setLocale('en');
});
afterEach(async () => {
  await act(async () => view.unmount());
  jest.useRealTimers();
});

test('default empty and loading texts follow the app language', async () => {
  setLocale('fr');
  await render(
    <>
      <Empty />
      <Busy />
    </>,
  );
  expect(texts()).toEqual([
    'Rien pour l\'instant',
    'Ajoutez un premier élément pour commencer.',
    'Chargement de votre famille…',
  ]);
});

const byId = (testID: string) =>
  view.root.findAll(node => node.props.testID === testID && node.props.onPress)[0];
const press = (node: { props: { onPress?: () => unknown } }) =>
  act(async () => {
    await node.props.onPress!();
  });

test('chat filters sit behind one button and leave a chip while active', async () => {
  setLocale('fr');
  const onActions = jest.fn();
  await render(<ChatScreen onActions={onActions} />);
  expect(texts()).not.toContain('Épinglé');
  const [action] = onActions.mock.lastCall![0];
  expect(action.label).toBe('Options de la conversation');
  await act(async () => action.onPress());
  for (const label of ['Filtrer les messages', 'Mettre la conversation en sourdine', 'Tous les messages', 'Épinglé', 'Enregistré'])
    expect(texts()).toContain(label);
  await press(byId('chat-filter-pinned'));
  expect(texts()).toContain('Aucun message épinglé');
  await press(byId('chat-filter-chip'));
  expect(texts()).toContain('Hello');
});

test('chat says so while it is not live', async () => {
  await render(<ChatScreen />);
  await act(async () => mockStatus!('SUBSCRIBED'));
  expect(texts()).not.toContain('Reconnecting…');
  await act(async () => mockStatus!('CHANNEL_ERROR'));
  expect(texts()).toContain('Reconnecting…');
});

test('deleting a message asks a translated question', async () => {
  setLocale('fr');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<ChatScreen />);
  await act(async () =>
    view.root
      .findAll(node => !!node.props.onLongPress)[0]
      .props.onLongPress(),
  );
  const button = view.root
    .findAll(node => !!node.props.onPress && node.props.danger === true)
    .at(0)!;
  await act(async () => button.props.onPress());
  expect(alert.mock.calls[0][0]).toMatch(/^Supprimer ce message\s\?$/);
  alert.mockRestore();
});

test('chat stays put while someone reads older messages', async () => {
  jest.useFakeTimers();
  await render(<ChatScreen />);
  const list = view.root.findByType(FlatList);
  const scrollToEnd = jest.fn();
  jest
    .spyOn(list.instance, 'getScrollResponder')
    .mockReturnValue({ scrollToEnd });
  const scroll = (y: number, height: number) =>
    list.props.onScroll({
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 400, height },
        layoutMeasurement: { width: 400, height: 500 },
      },
    });
  const grow = () => {
    scrollToEnd.mockClear();
    list.props.onContentSizeChange(400, 0);
    jest.advanceTimersByTime(100);
    return scrollToEnd.mock.calls.length;
  };
  expect(grow()).toBe(2); // opens on the newest: at once, and when drawn
  scroll(1500, 2000);
  scroll(1500, 2400); // new content, but the reader has not moved
  expect(grow()).toBe(2);
  scroll(1300, 2400); // the list settling after its own jump, not the reader
  expect(grow()).toBe(2);
  list.props.onScrollBeginDrag();
  scroll(900, 2400); // scrolled up
  list.props.onScrollEndDrag();
  expect(grow()).toBe(0);
  scroll(1100, 2400); // part of the way back
  expect(grow()).toBe(0);
  scroll(1860, 2400); // back near the newest
  expect(grow()).toBe(2);
  // TalkBack scrolls without a drag.
  jest.setSystemTime(Date.now() + 5000);
  scroll(900, 2400);
  expect(grow()).toBe(0);
});

test('the month grid marks every day of a long event, in the app language', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 15, 12) });
  setLocale('de');
  mockEvents = [
    {
      id: 'trip',
      title: 'Trip',
      startAt: new Date(2026, 11, 9, 18).toISOString(),
      endAt: new Date(2026, 11, 12).toISOString(),
      allDay: false,
      attendees: [],
    },
  ];
  await render(<AgendaScreen navigate={() => {}} />);
  const marked = view.root
    .findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function' &&
        /, 1 /.test(node.props.accessibilityLabel ?? ''),
    )
    .map(node => node.props.accessibilityLabel.match(/\d+/)[0]);
  // It ends at midnight, so the 12th is free.
  expect([...new Set(marked)]).toEqual(['9', '10', '11']);
  expect(texts().slice(0, 40)).toContain('Dezember 2026');
  expect(texts().filter(text => text === 'D')).toHaveLength(2); // Di, Do
});

test('the event editor shows words and keeps a custom repeat rule', async () => {
  await render(
    <EventEditor
      event={
        {
          id: 'e',
          title: 'Dinner',
          startAt: '2026-12-22T18:00:00Z',
          endAt: '2026-12-22T19:00:00Z',
          visibility: 'PRIVATE',
          recurrenceRule: 'FREQ=WEEKLY;INTERVAL=2',
          attendees: [],
          version: 1,
        } as never
      }
      onClose={() => {}}
      onSaved={() => {}}
    />,
  );
  expect(texts()).toContain('Only me');
  expect(texts()).toContain('Custom repeat');
  expect(texts().join(' ')).not.toMatch(/FREQ=|PRIVATE|FAMILY/);
});

test('settings sections show words instead of stored values', async () => {
  await render(<SettingsScreen section="appearance" navigate={() => {}} />);
  expect(texts()).toContain('Same as phone');
  expect(
    view.root.findAllByProps({ testID: 'preference-largerText' })[0].props.value,
  ).toBe(false);
  expect(texts()).not.toContain('Default');
});

const at = (minutes: number) => new Date(2026, 11, 22, 10, minutes).toISOString();
const message = (id: string, more: object = {}) => ({
  id,
  body: id,
  createdAt: at(0),
  sender: { memberId: 'mom', displayName: 'Mom' },
  isMine: false,
  isPinned: false,
  isSavedByMe: false,
  reactions: [],
  attachments: [],
  ...more,
});
const list = (messages: unknown[]) => (
  <MessageList
    messages={messages as never}
    loading={false}
    onRefresh={mockRefresh}
    emptyTitle=""
    emptyBody=""
    onOptions={() => {}}
  />
);

test('a run of messages names its sender and its time once', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 22, 12) });
  await render(
    list([
      message('old', { createdAt: new Date(2026, 11, 21, 9).toISOString() }),
      message('one'),
      message('two', { createdAt: at(4) }),
      message('late', { createdAt: at(10) }),
    ]),
  );
  const shown = texts();
  expect(shown.filter(text => text === 'Mom')).toHaveLength(3); // old, one, late
  expect(shown).toContain('Yesterday');
  expect(shown.filter(text => text === 'Today')).toHaveLength(1);
  expect(shown.filter(text => /^\d+:\d+/.test(text))).toHaveLength(3); // not under "one"
});

test('a message that arrives while reading back shows a pill, not a jump', async () => {
  jest.useFakeTimers();
  await render(list([message('one')]));
  const scroller = view.root.findByType(FlatList);
  const scrollToEnd = jest.fn();
  jest
    .spyOn(scroller.instance, 'getScrollResponder')
    .mockReturnValue({ scrollToEnd });
  const scroll = (y: number) =>
    act(async () =>
      scroller.props.onScroll({
        nativeEvent: {
          contentOffset: { x: 0, y },
          contentSize: { width: 400, height: 2000 },
          layoutMeasurement: { width: 400, height: 500 },
        },
      }),
    );
  const update = (messages: unknown[]) => act(async () => view.update(list(messages)));
  await scroll(1500);
  await update([message('one'), message('two', { createdAt: at(1) })]);
  expect(byId('new-messages')).toBeUndefined(); // it was in view

  scroller.props.onScrollBeginDrag();
  await scroll(500);
  scroller.props.onScrollEndDrag();
  await update([message('two', { createdAt: at(1) }), message('three', { createdAt: at(2) })]);
  expect(byId('new-messages')).toBeDefined();
  scrollToEnd.mockClear();
  await press(byId('new-messages'));
  expect(scrollToEnd).toHaveBeenCalled();
  expect(byId('new-messages')).toBeUndefined();

  // My own message always brings me back, whatever the phone's clock says.
  scroller.props.onScrollBeginDrag();
  await scroll(500);
  scroller.props.onScrollEndDrag();
  scrollToEnd.mockClear();
  await update([
    message('three', { createdAt: at(2) }),
    message('mine', { isMine: true, pending: true }),
  ]);
  expect(scrollToEnd).toHaveBeenCalled();
});

describe('the composer', () => {
  const clip = { uri: 'file:///voice.m4a', name: 'voice.m4a', type: 'audio/mp4', durationMs: 3000 };
  const composer = (props: object = {}) => (
    <Composer
      placeholder="Message"
      value=""
      onChangeText={() => {}}
      onSend={() => {}}
      busy={false}
      {...props}
    />
  );
  beforeEach(() => {
    jest.mocked(startRecording).mockReset().mockResolvedValue(undefined);
    jest.mocked(stopRecording).mockReset().mockResolvedValue(clip as never);
  });

  test('offers the microphone until there is something to send', async () => {
    const onVoice = jest.fn();
    await render(composer({ onVoice }));
    expect(byId('voice-start')).toBeDefined();
    expect(byId('send')).toBeUndefined();
    await act(async () => view.update(composer({ onVoice, value: 'Hi' })));
    expect(byId('voice-start')).toBeUndefined();
    expect(byId('send').props.disabled).toBe(false);
  });

  test('discards a recording, or keeps it when sending fails', async () => {
    const onVoice = jest.fn(async () => false);
    await render(composer({ onVoice }));
    await press(byId('voice-start'));
    expect(texts()).toContain('Recording…');
    await press(byId('voice-cancel'));
    expect(stopRecording).toHaveBeenCalledTimes(1);
    expect(onVoice).not.toHaveBeenCalled();

    await press(byId('voice-start'));
    await press(byId('voice-send'));
    expect(onVoice).toHaveBeenCalledWith(clip);
    expect(texts()).toContain('0:03');
    onVoice.mockResolvedValue(true);
    await press(byId('voice-send'));
    expect(onVoice).toHaveBeenCalledTimes(2);
    expect(stopRecording).toHaveBeenCalledTimes(2);
    expect(byId('voice-start')).toBeDefined();
  });

  test('stops before the phone does, and when the screen closes', async () => {
    jest.useFakeTimers();
    await render(composer({ onVoice: jest.fn() }));
    await press(byId('voice-start'));
    await act(async () => jest.advanceTimersByTime(119_000));
    expect(stopRecording).toHaveBeenCalledTimes(1);
    expect(texts()).toContain('Voice message');
    await press(byId('voice-cancel'));
    await press(byId('voice-start'));
    await act(async () => view.update(<></>));
    expect(stopRecording).toHaveBeenCalledTimes(2);
  });
});
