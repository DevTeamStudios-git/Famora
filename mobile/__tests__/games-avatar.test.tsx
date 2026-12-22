import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text } from 'react-native';
import {
  DEFAULT_AVATAR,
  isValidAvatar,
  randomAvatar,
  validateAvatar,
  type AvatarConfig,
} from '../src/avatar';

class MockApiError extends Error {
  constructor(message: string, readonly status: number, readonly reason?: string) {
    super(message);
  }
}
const mockGameAction = jest.fn();
const mockCheck = jest.fn();
const mockSavedAvatar = jest.fn();
const mockSession = jest.fn();
const mockClient = {
  session: { user: { id: 'u' }, permissions: ['games.play', 'games.host'], features: [] },
  server: 'https://famora.example',
  gameAction: (...args: unknown[]) => mockGameAction(...args),
  subscribeGameSession: () => () => {},
  games: {
    check: (code: string) => mockCheck(code),
    avatar: () => mockSavedAvatar(),
    session: (id: string) => mockSession(id),
  },
};
jest.mock('../src/client', () => ({
  get ApiError() {
    return MockApiError;
  },
  useClient: () => mockClient,
}));
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

import { AvatarEditor } from '../src/games/AvatarEditor';
import { QuizAvatar } from '../src/games/QuizAvatar';
import { JoinGame } from '../src/games/screens';
import { GameScreen } from '../src/games/live';

const texts = (view: ReactTestRenderer.ReactTestRenderer) =>
  view.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const pressByLabel = async (view: ReactTestRenderer.ReactTestRenderer, label: string) => {
  // Search by props: Pressable is a wrapper, so findAllByType misses it.
  const target = view.root.findAll(
    node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function',
  )[0];
  if (!target) throw new Error(`No button labelled ${label}`);
  await ReactTestRenderer.act(async () => target.props.onPress());
};
const pressByTestId = async (view: ReactTestRenderer.ReactTestRenderer, id: string) => {
  const target = view.root.findAll(node => node.props.testID === id && typeof node.props.onPress === 'function')[0];
  if (!target) throw new Error(`No ${id}`);
  await ReactTestRenderer.act(async () => target.props.onPress());
};
const flush = () => ReactTestRenderer.act(async () => {});
const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
const mount = (element: React.ReactElement) => {
  const view = ReactTestRenderer.create(element);
  mounted.push(view);
  return view;
};
afterEach(async () => {
  // Live screens keep a heartbeat timer; unmounting stops it.
  await ReactTestRenderer.act(async () => {
    mounted.splice(0).forEach(view => view.unmount());
  });
});

beforeEach(() => {
  mockGameAction.mockReset();
  mockCheck.mockReset();
  mockSavedAvatar.mockReset().mockResolvedValue({ avatar: null });
  mockSession.mockReset();
});

describe('shared avatar rules in the app', () => {
  test('match the server: valid defaults, clashes rejected, randoms always valid', () => {
    expect(isValidAvatar(DEFAULT_AVATAR)).toBe(true);
    expect(validateAvatar({ ...DEFAULT_AVATAR, hair: 'afro', headwear: 'cap' })).not.toHaveLength(0);
    expect(isValidAvatar({ ...DEFAULT_AVATAR, url: 'https://x' })).toBe(false);
    for (let i = 0; i < 200; i++) expect(isValidAvatar(randomAvatar())).toBe(true);
  });

  test('QuizAvatar draws without crashing in both variants', async () => {
    let view!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      view = mount(
        <>
          <QuizAvatar avatar={DEFAULT_AVATAR} size={40} />
          <QuizAvatar avatar={DEFAULT_AVATAR} variant="full" size={120} label="Me" />
        </>,
      );
    });
    expect(view.toJSON()).toBeTruthy();
  });
});

describe('AvatarEditor', () => {
  test('changes a part, keeps the character valid and submits it', async () => {
    const onSubmit = jest.fn();
    let view!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      view = mount(
        <AvatarEditor initial={DEFAULT_AVATAR} allowSave submitLabel="Save & join" onSubmit={onSubmit} />,
      );
    });
    await pressByTestId(view, 'avatar-tab-extras');
    await pressByLabel(view, 'Glasses');
    await pressByTestId(view, 'avatar-submit');
    const [avatar, save] = onSubmit.mock.calls[0] as [AvatarConfig, boolean];
    expect(avatar.accessory).toBe('glasses');
    expect(isValidAvatar(avatar)).toBe(true);
    expect(save).toBe(true);
  });

  test('turns the preview to the side and back without changing the character', async () => {
    const onSubmit = jest.fn();
    let view!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      view = mount(
        <AvatarEditor initial={DEFAULT_AVATAR} allowSave submitLabel="Save & join" onSubmit={onSubmit} />,
      );
    });
    const shown = () => view.root.findAll(n => n.props.label === 'Your character' && !!n.props.view)[0].props.view;
    expect(shown()).toBe('front');
    await pressByTestId(view, 'avatar-turn');
    expect(shown()).toBe('turned');
    await pressByTestId(view, 'avatar-turn');
    expect(shown()).toBe('front');
    await pressByTestId(view, 'avatar-submit');
    expect(onSubmit.mock.calls[0][0]).toEqual(DEFAULT_AVATAR);
  });

  test('never offers saving when it is not allowed', async () => {
    let view!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      view = mount(
        <AvatarEditor initial={null} allowSave={false} submitLabel="Save & join" onSubmit={jest.fn()} />,
      );
    });
    expect(texts(view)).not.toContain('Save as my avatar for future games');
  });
});

const open = (patch: Record<string, unknown> = {}) => ({
  status: 'open',
  game: {
    sessionId: 's1',
    quizTitle: 'Space quiz',
    hostName: 'Mom',
    nameMode: 'FAMILY',
    avatarsEnabled: true,
    savedAvatarAllowed: true,
    playerCount: 2,
    maxPlayers: 8,
    ...patch,
  },
});

describe('JoinGame', () => {
  test('a valid code leads to the character step, then joins with it', async () => {
    mockCheck.mockResolvedValue(open());
    mockGameAction.mockResolvedValue({ sessionId: 's1', role: 'PARTICIPANT' });
    const replace = jest.fn();
    let view!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      view = mount(<JoinGame initialCode="7KQ9MP" replace={replace} back={jest.fn()} />);
    });
    await flush();
    expect(mockCheck).toHaveBeenCalledWith('7KQ9MP');
    expect(texts(view)).toContain('Create your character');
    await pressByTestId(view, 'avatar-submit');
    expect(mockGameAction).toHaveBeenCalledWith(
      'game-session-join',
      undefined,
      expect.objectContaining({ code: '7KQ9MP', saveAvatar: true }),
    );
    expect(isValidAvatar(mockGameAction.mock.calls[0][2].avatar)).toBe(true);
    expect(replace).toHaveBeenCalledWith({ name: 'game', id: 's1' });
  });

  test('random-name games never load the saved character', async () => {
    mockCheck.mockResolvedValue(open({ nameMode: 'RANDOM', savedAvatarAllowed: false }));
    let view!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      view = mount(<JoinGame initialCode="7KQ9MP" replace={jest.fn()} back={jest.fn()} />);
    });
    await flush();
    expect(mockSavedAvatar).not.toHaveBeenCalled();
    expect(texts(view)).not.toContain('Save as my avatar for future games');
  });

  test('a locked game shows the locked screen, also when it locks mid-way', async () => {
    mockCheck.mockResolvedValue({ status: 'locked', game: null });
    let view!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      view = mount(<JoinGame initialCode="7KQ9MP" replace={jest.fn()} back={jest.fn()} />);
    });
    await flush();
    expect(texts(view)).toContain('This lobby is locked');
    expect(mockGameAction).not.toHaveBeenCalled();

    mockCheck.mockResolvedValue(open());
    mockGameAction.mockRejectedValue(new MockApiError('Sorry', 400, 'LOCKED'));
    await ReactTestRenderer.act(async () => {
      view = mount(<JoinGame initialCode="7KQ9MP" replace={jest.fn()} back={jest.fn()} />);
    });
    await flush();
    await pressByTestId(view, 'avatar-submit');
    expect(texts(view)).toContain('This lobby is locked');
  });
});

const hostView = (locked: boolean) => ({
  role: 'HOST',
  isHost: true,
  sessionId: 's1',
  code: '7KQ9MP',
  quizTitle: 'Space quiz',
  state: 'LOBBY',
  stateVersion: 3,
  hostName: 'Mom',
  language: 'en',
  questionCount: 4,
  playerCount: 1,
  answeredCount: 0,
  players: [
    { participantId: 'p1', name: 'Maya', avatarToken: 'star-teal', avatar: DEFAULT_AVATAR, avatarPath: null, status: 'ACTIVE', isYou: false },
  ],
  timing: { serverNow: new Date().toISOString(), questionStartedAt: null, questionEndsAt: null, phaseEndsAt: null, pausedAt: null },
  question: null,
  reveal: null,
  standings: null,
  lobby: { locked, maxPlayers: 8, avatarsEnabled: true },
  settings: { nameMode: 'FAMILY', language: 'en', maxPlayers: 8, minPlayers: 1 },
  identities: [],
});

describe('host lobby', () => {
  test('the lock button locks and shows the new state', async () => {
    mockSession.mockResolvedValue(hostView(false));
    mockGameAction.mockResolvedValue(hostView(true));
    let view!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      view = mount(<GameScreen id="s1" replace={jest.fn()} setBackGuard={jest.fn()} />);
    });
    await flush();
    expect(texts(view)).toContain('Open');
    await pressByTestId(view, 'lobby-lock');
    expect(mockGameAction).toHaveBeenCalledWith('game-lobby-lock', 's1', {});
    expect(texts(view)).toContain('Locked');
  });

  test('Back asks before leaving a live game', async () => {
    mockSession.mockResolvedValue(hostView(false));
    const setBackGuard = jest.fn();
    await ReactTestRenderer.act(async () => {
      mount(<GameScreen id="s1" replace={jest.fn()} setBackGuard={setBackGuard} />);
    });
    await flush();
    const guard = setBackGuard.mock.calls.map(call => call[0]).find(Boolean);
    expect(typeof guard).toBe('function');
  });
});
