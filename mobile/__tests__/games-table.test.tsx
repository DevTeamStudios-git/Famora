import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Alert, Text } from 'react-native';
import type { HubView, TableSeat, TableView } from '../src/table';

class MockApiError extends Error {
  constructor(message: string, readonly status: number, readonly reason?: string) {
    super(message);
  }
}
const mockApi = jest.fn();
const mockGameAction = jest.fn();
const mockEnter = jest.fn();
const mockCheck = jest.fn();
const mockUnsubscribe = jest.fn();
let mockSignal: (signal: { stateVersion: number }) => void = () => {};
const mockClient = {
  session: { user: { id: 'u' }, permissions: ['games.play', 'games.host'], features: [] },
  server: 'https://famora.example',
  api: (...args: unknown[]) => mockApi(...args),
  gameAction: (...args: unknown[]) => mockGameAction(...args),
  subscribeTable: (_id: string, onSignal: typeof mockSignal) => {
    mockSignal = onSignal;
    return mockUnsubscribe;
  },
  games: { enter: (code: string) => mockEnter(code), check: (code: string) => mockCheck(code) },
};
jest.mock('../src/client', () => ({
  get ApiError() {
    return MockApiError;
  },
  useClient: () => mockClient,
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

import { PlayroomHub } from '../src/games/hub';
import { JoinGame } from '../src/games/screens';
import { TableScreen } from '../src/games/table/TableScreen';

type View = ReactTestRenderer.ReactTestRenderer;
const texts = (view: View) => view.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const button = (view: View, id: string) =>
  view.root.findAll(node => node.props.testID === id && typeof node.props.onPress === 'function')[0];
const press = (view: View, id: string) => ReactTestRenderer.act(async () => button(view, id).props.onPress());
let mounted: View | null = null;
const mount = async (element: React.ReactElement) => {
  await ReactTestRenderer.act(async () => {
    mounted = ReactTestRenderer.create(element);
  });
  return mounted!;
};

const seat = (n: number, extra: Partial<TableSeat> = {}): TableSeat => ({
  id: `seat${n}`,
  seat: n,
  name: ['Ada', 'Ben', 'Cleo'][n],
  avatar: null,
  imageUrl: null,
  isYou: n === 0,
  isHost: n === 0,
  ready: n === 0,
  connected: true,
  left: false,
  score: 0,
  outcome: null,
  reaction: null,
  ...extra,
});
const table = (extra: Partial<TableView> = {}): TableView => ({
  tableId: 't1',
  game: 'CHESS',
  status: 'LOBBY',
  stateVersion: 3,
  serverNow: new Date().toISOString(),
  code: '7KQ9MP',
  role: 'PLAYER',
  seat: 0,
  isHost: true,
  canHost: true,
  canClose: true,
  invited: false,
  maxSeats: 2,
  allowSpectators: true,
  settings: {},
  seats: [seat(0), seat(1)],
  invitations: [],
  startBlock: 'NOT_READY',
  turnSeats: [],
  deadlineAt: null,
  board: null,
  result: null,
  rematchId: null,
  ...extra,
});
const screen = (replace = jest.fn(), back = jest.fn()) => (
  <TableScreen id="t1" replace={replace} back={back} onTitle={() => {}} />
);

beforeEach(() => {
  jest.useFakeTimers();
  [mockApi, mockGameAction, mockEnter, mockCheck, mockUnsubscribe].forEach(mock => mock.mockReset());
});
afterEach(async () => {
  await ReactTestRenderer.act(async () => mounted?.unmount());
  mounted = null;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('Playroom hub', () => {
  const hub = (extra: Partial<HubView> = {}): HubView => ({
    games: [
      { game: 'QUIZORA', playable: true },
      { game: 'CHESS', playable: true },
      { game: 'UNO', playable: false },
    ],
    canPlay: true,
    canHost: true,
    quizzes: [],
    tables: [],
    invitations: [],
    watch: [],
    ...extra,
  });

  test('offers only the games that are ready, and opens a new table', async () => {
    mockApi.mockResolvedValue(hub());
    mockGameAction.mockResolvedValue({ tableId: 'new' });
    const navigate = jest.fn();
    const view = await mount(<PlayroomHub navigate={navigate} />);
    expect(texts(view)).toContain('Coming soon');
    expect(button(view, 'new-UNO')).toBeUndefined();
    await press(view, 'new-CHESS');
    expect(mockGameAction).toHaveBeenCalledWith('game-table-create', undefined, { game: 'CHESS' });
    expect(navigate).toHaveBeenCalledWith({ name: 'game-table', id: 'new' });
    await press(view, 'game-quizora');
    expect(navigate).toHaveBeenLastCalledWith({ name: 'game-quizora' });
  });

  test('puts games waiting for you first and answers invitations', async () => {
    mockApi.mockResolvedValue(
      hub({
        tables: [
          { tableId: 'later', game: 'CHESS', status: 'ACTIVE', yourTurn: false, others: ['Ben'] },
          { tableId: 'now', game: 'CHESS', status: 'ACTIVE', yourTurn: true, others: ['Cleo'] },
        ],
        invitations: [{ tableId: 'inv', game: 'CHESS', from: 'Ben', players: 1, maxSeats: 2 }],
      }),
    );
    mockGameAction.mockResolvedValue({ tableId: 'inv' });
    const navigate = jest.fn();
    const view = await mount(<PlayroomHub navigate={navigate} />);
    const shown = texts(view);
    expect(shown.indexOf('Chess · Cleo')).toBeGreaterThan(-1);
    expect(shown.indexOf('Chess · Cleo')).toBeLessThan(shown.indexOf('Chess · Ben'));
    expect(shown).toContain('Ben invites you to play Chess');
    await press(view, 'decline-inv');
    expect(mockGameAction).toHaveBeenLastCalledWith('game-table-answer', 'inv', { accept: false });
    expect(navigate).not.toHaveBeenCalled();
    await press(view, 'accept-inv');
    expect(navigate).toHaveBeenCalledWith({ name: 'game-table', id: 'inv' });
  });
});

test('a code from the Playroom can open a table or a quiz', async () => {
  const replace = jest.fn();
  mockEnter.mockResolvedValue({ kind: 'TABLE', tableId: 't9' });
  await mount(<JoinGame initialCode="7KQ9MP" anyGame replace={replace} back={jest.fn()} />);
  expect(replace).toHaveBeenCalledWith({ name: 'game-table', id: 't9' });
  expect(mockCheck).not.toHaveBeenCalled();
  await ReactTestRenderer.act(async () => mounted?.unmount());

  mockEnter.mockResolvedValue({ kind: 'QUIZ', code: '7KQ9MP' });
  mockCheck.mockResolvedValue({ status: 'locked', game: null });
  await mount(<JoinGame initialCode="7KQ9MP" anyGame replace={replace} back={jest.fn()} />);
  expect(mockCheck).toHaveBeenCalledWith('7KQ9MP');
  expect(replace).toHaveBeenCalledTimes(1);
});

describe('Table screen', () => {
  test('the host can only start once everyone is ready', async () => {
    mockApi.mockResolvedValue(table());
    const view = await mount(screen());
    expect(button(view, 'table-start').props.disabled).toBe(true);
    mockApi.mockResolvedValue(table({ stateVersion: 4, startBlock: null }));
    await ReactTestRenderer.act(async () => {
      mockSignal({ stateVersion: 4 });
      await jest.advanceTimersByTimeAsync(200);
    });
    expect(button(view, 'table-start').props.disabled).toBe(false);
    mockGameAction.mockResolvedValue(table({ stateVersion: 5, status: 'ACTIVE', turnSeats: [0] }));
    await press(view, 'table-start');
    expect(mockGameAction).toHaveBeenCalledWith('game-table-start', 't1', {});
    expect(texts(view)).toContain('Your turn');
  });

  test('an old answer never replaces a newer one', async () => {
    mockApi.mockResolvedValue(table({ stateVersion: 9, status: 'ACTIVE', turnSeats: [0] }));
    const view = await mount(screen());
    mockApi.mockResolvedValue(table({ stateVersion: 8 }));
    await ReactTestRenderer.act(async () => {
      await jest.advanceTimersByTimeAsync(16_000);
    });
    expect(mockApi).toHaveBeenCalledTimes(2);
    expect(button(view, 'table-start')).toBeUndefined();
    expect(button(view, 'table-resign')).toBeDefined();
  });

  test('leaving the screen gives nothing up; resigning asks first', async () => {
    mockApi.mockResolvedValue(table({ status: 'ACTIVE', turnSeats: [1] }));
    const ask = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const view = await mount(screen());
    await press(view, 'table-resign');
    expect(mockGameAction).not.toHaveBeenCalled();
    const buttons = ask.mock.calls[0][2]!;
    mockGameAction.mockResolvedValue(table({ stateVersion: 6, status: 'FINISHED', result: { reason: 'RESIGN', winners: [1] } }));
    await ReactTestRenderer.act(async () => buttons.find(choice => choice.style === 'destructive')!.onPress!());
    expect(mockGameAction).toHaveBeenCalledWith('game-table-resign', 't1', {});
    expect(texts(view)).toContain('Ben won');

    mockGameAction.mockClear();
    await ReactTestRenderer.act(async () => view.unmount());
    expect(mockUnsubscribe).toHaveBeenCalled();
    expect(mockGameAction).not.toHaveBeenCalled();
  });

  test('a visitor sees no code and can take a seat', async () => {
    mockApi.mockResolvedValue(
      table({ role: 'VISITOR', seat: null, isHost: false, code: null, canClose: false, invited: true, seats: [seat(1, { isHost: true })] }),
    );
    const view = await mount(screen());
    expect(texts(view)).toContain("You're invited");
    expect(button(view, 'table-share')).toBeUndefined();
    expect(button(view, 'table-leave')).toBeUndefined();
    mockGameAction.mockResolvedValue(table({ stateVersion: 4, isHost: false }));
    await press(view, 'table-join');
    expect(mockGameAction).toHaveBeenCalledWith('game-table-join', 't1', {});
    expect(button(view, 'table-ready')).toBeDefined();
  });
});
