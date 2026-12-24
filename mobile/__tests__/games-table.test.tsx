import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AccessibilityInfo, Alert, Text } from 'react-native';
import { TABLE_CUES, type HistoryView, type HubView, type TableSeat, type TableView } from '../src/table';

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

import * as native from '../src/native';
import type { ChessView } from '../src/chess';
import { dropSquare } from '../src/games/chess/ChessBoard';
import { ChessHome } from '../src/games/chess/ChessHome';
import { HistoryScreen } from '../src/games/HistoryScreen';
import { PlayroomHub } from '../src/games/hub';
import { JoinGame } from '../src/games/screens';
import { TableScreen } from '../src/games/table/TableScreen';
import { UnoHome } from '../src/games/uno/UnoHome';
import { UNO_DEFAULTS, type UnoView } from '../src/uno';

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
  randomNames: false,
  identities: null,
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
const chess = (extra: Partial<ChessView> = {}): ChessView => ({
  settings: { color: 'WHITE', time: 'NONE', takebacks: true },
  white: 0,
  black: 1,
  moves: [],
  san: [],
  legal: ['e2e3', 'e2e4', 'g1f3', 'g1h3'],
  clock: null,
  offer: null,
  can: { draw: true, takeback: false },
  startedAt: new Date().toISOString(),
  ...extra,
});
const screen = (replace = jest.fn(), back = jest.fn()) => (
  <TableScreen id="t1" replace={replace} back={back} onTitle={() => {}} />
);

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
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

  test('a host can unblock someone', async () => {
    mockApi.mockImplementation(async path => (path === 'games/blocked' ? { items: [{ memberId: 'b', name: 'Ben' }] } : hub()));
    const view = await mount(<PlayroomHub navigate={jest.fn()} />);
    await press(view, 'games-blocked');
    mockGameAction.mockResolvedValue({ items: [] });
    await press(view, 'unblock-b');
    expect(mockGameAction).toHaveBeenCalledWith('game-player-unblock', 'b');
    expect(texts(view)).toContain("You haven't blocked anyone.");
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
    mockGameAction.mockResolvedValue(table({ stateVersion: 5, board: chess(), status: 'ACTIVE', turnSeats: [0] }));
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
    expect(mockGameAction).toHaveBeenCalledWith('game-table-join', 't1', { name: '' });
    expect(button(view, 'table-ready')).toBeDefined();
  });

  const type = (view: View, id: string, value: string) =>
    ReactTestRenderer.act(async () =>
      view.root.findAll(node => node.props.testID === id && node.props.onChangeText)[0].props.onChangeText(value),
    );

  test('a player may choose a name, unless names are random', async () => {
    const visitor: Partial<TableView> = { role: 'VISITOR', seat: null, isHost: false, code: null, canClose: false, seats: [seat(1, { isHost: true })] };
    mockApi.mockResolvedValue(table({ ...visitor, randomNames: true }));
    let view = await mount(screen());
    expect(texts(view)).toContain('Everyone gets a random name at this table.');
    expect(view.root.findAll(node => node.props.testID === 'player-name')).toHaveLength(0);
    await ReactTestRenderer.act(async () => view.unmount());

    mockApi.mockResolvedValue(table(visitor));
    view = await mount(screen());
    await type(view, 'player-name', 'Captain');
    mockGameAction.mockResolvedValue(table({ stateVersion: 4, isHost: false }));
    await press(view, 'table-join');
    expect(mockGameAction).toHaveBeenLastCalledWith('game-table-join', 't1', { name: 'Captain' });

    await press(view, 'change-name');
    await type(view, 'player-name', 'Queen');
    mockGameAction.mockResolvedValue(table({ stateVersion: 5, isHost: false }));
    await press(view, 'save-name');
    expect(mockGameAction).toHaveBeenLastCalledWith('game-table-name', 't1', { name: 'Queen' });
    expect(button(view, 'save-name')).toBeUndefined();
  });

  test('the host sees who is who on request, and can block during play', async () => {
    const playing = table({
      status: 'ACTIVE',
      turnSeats: [1],
      seats: [seat(0), seat(1, { name: 'Captain' })],
      identities: [{ seatId: 'seat0', memberName: 'Ada' }, { seatId: 'seat1', memberName: 'Ben' }],
    });
    mockApi.mockImplementation(async path => (path === 'games/blocked' ? { items: [] } : playing));
    const ask = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const view = await mount(screen());
    await press(view, 'manage-players');
    expect(texts(view)).not.toContain('Ben');
    await press(view, 'show-names');
    expect(texts(view)).toContain('Ben');
    await press(view, 'block-seat1');
    expect(mockGameAction).not.toHaveBeenCalled();
    expect(ask.mock.calls[0][1]).toBe('With one player left, the game ends without a winner.');
    mockGameAction.mockResolvedValue({ ...playing, stateVersion: 4, status: 'CANCELLED', turnSeats: [] });
    await ReactTestRenderer.act(async () => ask.mock.calls[0][2]![1].onPress!());
    expect(mockGameAction).toHaveBeenCalledWith('game-table-remove', 't1', { seatId: 'seat1', block: true });
    expect(texts(view)).toContain('This table was closed');
  });

  test('someone taken off the table sees why, not the old game', async () => {
    mockApi.mockResolvedValue(table({ isHost: false }));
    const back = jest.fn();
    const view = await mount(screen(jest.fn(), back));
    mockApi.mockRejectedValue(new MockApiError('The host took you off this table.', 400, 'REMOVED'));
    await ReactTestRenderer.act(async () => {
      mockSignal({ stateVersion: 4 });
      await jest.advanceTimersByTimeAsync(200);
    });
    expect(texts(view)).toContain('The host took you off this table.');
    expect(button(view, 'table-leave')).toBeUndefined();
  });
});

describe('Chess', () => {
  const game = (board: ChessView, extra: Partial<TableView> = {}) =>
    table({ status: 'ACTIVE', startBlock: null, turnSeats: [board.moves.length % 2], board, ...extra });
  const open = async (view: TableView) => {
    mockApi.mockResolvedValue(view);
    const shown = await mount(screen());
    await ReactTestRenderer.act(async () =>
      shown.root
        .findAll(node => node.props.testID === 'chess-board' && node.props.onLayout)[0]
        .props.onLayout({ nativeEvent: { layout: { width: 328 } } }),
    );
    return shown;
  };
  const label = (view: View, square: string) => button(view, `square-${square}`).props.accessibilityLabel;

  test('a tap shows where a piece can go, and a second tap plays it', async () => {
    const view = await open(game(chess()));
    expect(label(view, 'e2')).toBe('e2, White pawn');
    await press(view, 'square-e2');
    expect(label(view, 'e4')).toBe('e4, empty, you can move here');
    expect(label(view, 'e5')).toBe('e5, empty');
    mockGameAction.mockResolvedValue(game(chess({ moves: ['e2e4'], san: ['e4'], legal: [] }), { stateVersion: 4 }));
    await press(view, 'square-e4');
    expect(mockGameAction).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockGameAction.mock.calls[0])).toContain('"move":{"type":"MOVE","uci":"e2e4"}');
    expect(label(view, 'e4')).toBe('e4, White pawn');
    expect(button(view, 'move-1').props.accessibilityLabel).toBe('White pawn, e2 to e4');
  });

  test('a promotion asks which piece first', async () => {
    const moves = 'a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6'.split(' ');
    const legal = ['q', 'r', 'b', 'n'].map(kind => `b7a8${kind}`);
    const view = await open(game(chess({ moves, san: moves, legal })));
    await press(view, 'square-b7');
    await press(view, 'square-a8');
    expect(mockGameAction).not.toHaveBeenCalled();
    mockGameAction.mockResolvedValue(game(chess({ moves, san: moves, legal }), { stateVersion: 4 }));
    await press(view, 'promote-n');
    expect(JSON.stringify(mockGameAction.mock.calls[0])).toContain('b7a8n');
  });

  test('a dragged piece lands on the nearest square, either way up', () => {
    expect(dropSquare('e2', 3, -85, 41, 'w')).toBe('e4');
    expect(dropSquare('e2', 3, 85, 41, 'b')).toBe('e4');
    expect(dropSquare('h1', 60, 0, 41, 'w')).toBeNull();
  });

  test('a finished game says why it ended and can be replayed', async () => {
    const moves = 'f2f3 e7e5 g2g4 d8h4'.split(' ');
    const view = await open(
      game(chess({ moves, san: ['f3', 'e5', 'g4', 'Qh4#'], legal: [] }), {
        status: 'FINISHED',
        turnSeats: [],
        result: { winners: [1], reason: 'CHECKMATE' },
      }),
    );
    expect(texts(view)).toContain('Checkmate');
    expect(label(view, 'e1')).toBe('e1, White king, in check');
    expect(view.root.findAll(node => node.props.testID === 'king-explodes').length).toBeGreaterThan(0);
    expect(view.root.findAll(node => node.props.testID === 'king-shard').length).toBeGreaterThanOrEqual(12);
    await press(view, 'move-1');
    expect(label(view, 'h4')).toBe('h4, empty');
    expect(label(view, 'f3')).toBe('f3, White pawn');
  });

  test('a king in check trembles, unless the phone reduces motion', async () => {
    const moves = 'e2e4 e7e5 d1h5 b8c6 h5f7'.split(' ');
    const view = await open(
      game(chess({ moves, san: ['e4', 'e5', 'Qh5', 'Nc6', 'Qxf7+'], legal: [] })),
    );
    expect(label(view, 'e8')).toBe('e8, Black king, in check');
    expect(view.root.findAll(node => node.props.testID === 'trembling-king').length).toBeGreaterThan(0);

    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockResolvedValueOnce(true);
    await ReactTestRenderer.act(async () => {
      mounted?.unmount();
    });
    const still = await open(
      game(chess({ moves, san: ['e4', 'e5', 'Qh5', 'Nc6', 'Qxf7+'], legal: [] })),
    );
    expect(still.root.findAll(node => node.props.testID === 'trembling-king')).toHaveLength(0);
  });

  test('a checkmated king stays put, without chips, when the phone reduces motion', async () => {
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockResolvedValueOnce(true);
    const moves = 'f2f3 e7e5 g2g4 d8h4'.split(' ');
    const view = await open(
      game(chess({ moves, san: ['f3', 'e5', 'g4', 'Qh4#'], legal: [] }), {
        status: 'FINISHED',
        turnSeats: [],
        result: { winners: [1], reason: 'CHECKMATE' },
      }),
    );
    expect(label(view, 'e1')).toBe('e1, White king, in check');
    expect(view.root.findAll(node => node.props.testID === 'king-shard')).toHaveLength(0);
  });

  test('taking the queen shows the capture and strikes lightning', async () => {
    const moves = 'e2e4 d7d5 e4d5 d8d5 b1c3 a7a6'.split(' ');
    const san = 'e4 d5 exd5 Qxd5 Nc3 a6'.split(' ');
    const view = await open(game(chess({ moves, san, legal: ['c3d5'] })));
    const shown = (id: string) => view.root.findAll(node => node.props.testID === id).length > 0;
    expect(shown('capture-burst') || shown('queen-strike')).toBe(false);
    mockGameAction.mockResolvedValue(
      game(chess({ moves: [...moves, 'c3d5'], san: [...san, 'Nxd5'], legal: [] }), { stateVersion: 4 }),
    );
    await press(view, 'square-c3');
    await press(view, 'square-d5');
    expect(shown('capture-burst')).toBe(true);
    expect(shown('queen-strike')).toBe(true);
    expect(label(view, 'd5')).toBe('d5, White knight');
  });

  test("the other player's draw offer can be accepted", async () => {
    const view = await open(game(chess({ offer: { kind: 'DRAW', seat: 1 } })));
    expect(texts(view)).toContain('Ben offers a draw.');
    mockGameAction.mockResolvedValue(game(chess(), { stateVersion: 4 }));
    await press(view, 'chess-accept');
    expect(JSON.stringify(mockGameAction.mock.calls[0])).toContain('"type":"ANSWER","accept":true');
  });

  test('its page creates a game with the chosen options and lists finished ones', async () => {
    const navigate = jest.fn();
    mockApi.mockResolvedValue({
      game: 'CHESS',
      canPlay: true,
      canHost: true,
      tables: [],
      invitations: [],
      watch: [],
      finished: [{ tableId: 'old', players: ['Ada', 'Ben'], winners: ['Ben'], finishedAt: new Date().toISOString() }],
    });
    mockGameAction.mockResolvedValue({ tableId: 't9' });
    const view = await mount(<ChessHome navigate={navigate} />);
    await press(view, 'chess-time');
    await press(view, 'chess-time-10+5');
    await press(view, 'chess-create');
    expect(mockGameAction).toHaveBeenCalledWith('game-table-create', undefined, {
      game: 'CHESS',
      settings: { color: 'RANDOM', time: '10+5', takebacks: true },
    });
    expect(navigate).toHaveBeenCalledWith({ name: 'game-table', id: 't9' });
    await press(view, 'finished-old');
    expect(navigate).toHaveBeenLastCalledWith({ name: 'game-table', id: 'old' });
  });
});

describe('UNO', () => {
  const uno = (extra: Partial<UnoView> = {}): UnoView => ({
    settings: UNO_DEFAULTS,
    phase: 'PLAY',
    round: 1,
    order: [0, 1, 2],
    direction: 1,
    turn: 0,
    top: 'R5',
    color: 'R',
    pending: 0,
    drawPile: 80,
    counts: { 0: 3, 1: 7, 2: 1 },
    hand: ['R1', 'B2', 'W'],
    playable: ['R1', 'W'],
    drawn: null,
    uno: null,
    fourBy: null,
    reveal: null,
    lastRound: null,
    removable: [],
    events: [{ n: 1, seat: null, type: 'ROUND', round: 1 }],
    ...extra,
  });
  const open = async (board: UnoView, extra: Partial<TableView> = {}) => {
    mockGameAction.mockReset();
    const view = table({
      game: 'UNO',
      status: 'ACTIVE',
      seats: [seat(0), seat(1), seat(2)],
      turnSeats: [board.turn],
      board,
      ...extra,
    });
    mockApi.mockResolvedValue(view);
    mockGameAction.mockResolvedValue(view);
    return mount(<TableScreen id="t1" replace={jest.fn()} back={jest.fn()} onTitle={jest.fn()} />);
  };
  const sent = () => mockGameAction.mock.calls.map(call => call[2].move);

  it('plays a card that fits; the others cannot be pressed', async () => {
    const view = await open(uno());
    expect(button(view, 'uno-card-1').props.disabled).toBe(true);
    await press(view, 'uno-card-0');
    expect(sent()).toEqual([{ type: 'PLAY', card: 'R1', uno: false }]);
  });

  it('asks for a color before playing a Wild', async () => {
    const view = await open(uno());
    await press(view, 'uno-card-2');
    expect(sent()).toEqual([]);
    await press(view, 'uno-color-G');
    expect(sent()).toEqual([{ type: 'PLAY', card: 'W', color: 'G', uno: false }]);
  });

  it('calls UNO together with the second-to-last card', async () => {
    const view = await open(uno({ hand: ['R1', 'B2'], playable: ['R1'] }));
    await press(view, 'uno-call');
    await press(view, 'uno-card-0');
    expect(sent()).toEqual([{ type: 'PLAY', card: 'R1', uno: true }]);
  });

  it('answers a Wild Draw Four, and catches a forgotten call', async () => {
    let view = await open(uno({ phase: 'DRAW_FOUR', fourBy: 2, playable: [] }));
    await press(view, 'uno-challenge');
    expect(sent()).toEqual([{ type: 'CHALLENGE' }]);
    await ReactTestRenderer.act(async () => view.unmount());
    view = await open(uno({ turn: 1, playable: [], uno: { seat: 2, called: false } }));
    await press(view, 'uno-catch');
    expect(sent()).toEqual([{ type: 'CATCH' }]);
  });

  it('lets the host skip a player who is away', async () => {
    const view = await open(uno({ turn: 1, playable: [] }), { seats: [seat(0), seat(1, { connected: false }), seat(2)] });
    await press(view, 'uno-skip');
    expect(mockGameAction).toHaveBeenCalledWith('game-table-skip', 't1', {});
  });

  it('lets another player skip a host who is away', async () => {
    const seats = [seat(0, { isHost: false }), seat(1, { isHost: true, connected: false }), seat(2)];
    const view = await open(uno({ turn: 1, playable: [] }), { isHost: false, seats });
    await press(view, 'uno-skip');
    expect(mockGameAction).toHaveBeenCalledWith('game-table-skip', 't1', {});
  });

  it('plays a sound when something happens, unless muted', async () => {
    const play = jest.spyOn(native, 'playTones').mockImplementation(() => undefined);
    const save = jest.spyOn(native.secureStorage, 'setItem').mockResolvedValue();
    const board = uno();
    const view = await open(board);
    expect(play).not.toHaveBeenCalled(); // Nothing new on opening the table.
    const next = async (stateVersion: number) => {
      const events = [...board.events, { n: stateVersion, seat: 1, type: 'PLAY' as const, card: 'R2' as const }];
      mockApi.mockResolvedValue(
        table({ game: 'UNO', status: 'ACTIVE', stateVersion, seats: [seat(0), seat(1), seat(2)], turnSeats: [0], board: { ...board, events } }),
      );
      await ReactTestRenderer.act(async () => {
        mockSignal({ stateVersion });
        await jest.advanceTimersByTimeAsync(1000);
      });
    };
    await next(4);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith(TABLE_CUES.capture);
    await press(view, 'table-sound');
    expect(save).toHaveBeenCalledWith('famora.tableSound', 'off');
    await next(5);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('shows a spectator no cards', async () => {
    const view = await open(uno({ hand: null, playable: [] }), { role: 'SPECTATOR', seat: null });
    for (const id of ['uno-card-0', 'uno-call', 'uno-draw']) expect(button(view, id)).toBeUndefined();
  });

  it('opens a table with the chosen house rules', async () => {
    mockApi.mockResolvedValue({ game: 'UNO', canPlay: true, canHost: true, tables: [], invitations: [], watch: [], finished: [] });
    mockGameAction.mockReset();
    mockGameAction.mockResolvedValue({ tableId: 'new' });
    const navigate = jest.fn();
    const view = await mount(<UnoHome navigate={navigate} />);
    await press(view, 'uno-create');
    expect(mockGameAction).toHaveBeenCalledWith('game-table-create', undefined, { game: 'UNO', settings: UNO_DEFAULTS });
    expect(navigate).toHaveBeenCalledWith({ name: 'game-table', id: 'new' });
  });
});

describe('history and leaderboard', () => {
  const past = (id: string, extra = {}) => ({
    id,
    game: 'UNO' as const,
    title: null,
    players: ['Ada', 'Ben'],
    playerCount: 2,
    winners: ['Ben'],
    finishedAt: '2026-12-20T12:00:00.000Z',
    ...extra,
  });
  const history = (extra: Partial<HistoryView> = {}): HistoryView => ({
    games: ['QUIZORA', 'CHESS', 'UNO'],
    game: null,
    items: [past('u1'), past('q1', { game: 'QUIZORA', title: 'Capitals' })],
    nextBefore: 123,
    leaderboard: [
      { memberId: 'b', name: 'Ben', avatar: null, imageUrl: null, isYou: false, rank: 1, played: 3, wins: 2, draws: 0 },
      { memberId: 'a', name: 'Ada', avatar: null, imageUrl: null, isYou: true, rank: 2, played: 3, wins: 1, draws: 0 },
    ],
    ...extra,
  });

  it('shows the standings, opens a game, and loads older ones', async () => {
    mockApi.mockResolvedValue(history());
    const navigate = jest.fn();
    const view = await mount(<HistoryScreen initial={null} navigate={navigate} />);
    expect(mockApi).toHaveBeenCalledWith('games/history/ALL');
    expect(texts(view)).toEqual(expect.arrayContaining(['2 wins', '1 win', '3 games', 'Ada (you)']));
    await press(view, 'past-u1');
    expect(navigate).toHaveBeenLastCalledWith({ name: 'game-table', id: 'u1' });
    await press(view, 'past-q1');
    expect(navigate).toHaveBeenLastCalledWith({ name: 'game-results', id: 'q1' });

    mockApi.mockResolvedValue(history({ items: [past('u0')], nextBefore: null, leaderboard: null }));
    await press(view, 'history-older');
    expect(mockApi).toHaveBeenLastCalledWith('games/history/ALL/123');
    expect(button(view, 'past-u0')).toBeDefined();
    expect(button(view, 'past-u1')).toBeDefined();
    expect(button(view, 'history-older')).toBeUndefined();
    expect(texts(view)).toContain('2 wins');
  });

  it('filters by game', async () => {
    mockApi.mockResolvedValue(history());
    const view = await mount(<HistoryScreen initial={null} navigate={jest.fn()} />);
    mockApi.mockResolvedValue(history({ game: 'CHESS', items: [], nextBefore: null, leaderboard: [] }));
    await press(view, 'history-CHESS');
    expect(mockApi).toHaveBeenLastCalledWith('games/history/CHESS');
    expect(texts(view)).toContain('Finish a game to appear on the leaderboard.');
  });
});
