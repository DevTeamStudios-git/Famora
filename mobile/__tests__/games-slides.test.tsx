import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AccessibilityInfo, Text, TextInput } from 'react-native';

const mockGameAction = jest.fn();
const mockMedia = jest.fn();
const mockUploadVideo = jest.fn();
const mockClient = {
  server: 'https://famora.test',
  session: { user: { id: 'u' }, permissions: ['games.host', 'games.create'], features: [] },
  gameAction: (...args: unknown[]) => mockGameAction(...args),
  games: {
    media: (id: string) => mockMedia(id),
    uploadVideo: (file: unknown) => mockUploadVideo(file),
    uploadImage: jest.fn(),
    categories: async () => ({ builtIn: [], custom: [] }),
    sharing: jest.fn(),
  },
};
jest.mock('../src/client', () => ({ ApiError: class extends Error {}, useClient: () => mockClient }));
const mockPickFile = jest.fn();
jest.mock('../src/native', () => ({ pickFile: () => mockPickFile() }));
jest.mock('react-native-webview', () => {
  const { View } = jest.requireActual('react-native');
  const R = jest.requireActual('react');
  return {
    WebView: R.forwardRef((props: object, ref: unknown) => {
      R.useImperativeHandle(ref, () => ({ injectJavaScript: jest.fn() }));
      return R.createElement(View, { ...props, testID: 'webview' });
    }),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

import {
  SLIDE_FACTS,
  SLIDE_TYPES,
  defaultContent,
  newQuestion,
  type EditorQuestion,
  type SlideContent,
  type SlideType,
} from '../src/builder';
import { QuizBuilder } from '../src/games/builder';
import { previewMedia, previewView } from '../src/games/builder-slides';
import { HostStage, PlayerStage } from '../src/games/live';
import { landing } from '../src/games/puzzle';
import type { HostView, ParticipantView } from '../src/games/types';

type View = ReactTestRenderer.ReactTestRenderer;
const mounted: View[] = [];
const mount = async (element: React.ReactElement) => {
  let view!: View;
  await ReactTestRenderer.act(async () => {
    view = ReactTestRenderer.create(element);
  });
  mounted.push(view);
  return view;
};
afterEach(async () => {
  await ReactTestRenderer.act(async () => mounted.splice(0).forEach(view => view.unmount()));
  jest.clearAllMocks();
});
const flat = (value: unknown): string =>
  Array.isArray(value) ? value.map(flat).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const words = (view: View) => view.root.findAllByType(Text).map(node => flat(node.props.children)).join('|');
const find = (view: View, match: Record<string, unknown>) =>
  view.root.findAll(node => typeof node.props.onPress === 'function' && Object.entries(match).every(([k, v]) => node.props[k] === v))[0];
const press = async (view: View, match: Record<string, unknown>) => {
  const target = find(view, match);
  if (!target) throw new Error(`No ${JSON.stringify(match)}`);
  await ReactTestRenderer.act(async () => target.props.onPress());
};
const type = async (view: View, id: string, text: string) => {
  const input = view.root.findAllByType(TextInput).find(node => node.props.testID === id);
  if (!input) throw new Error(`No input ${id}`);
  await ReactTestRenderer.act(async () => input.props.onChangeText(text));
};

const slide = (kind: SlideType, content: object = {}): EditorQuestion => {
  const base = newQuestion(kind, 'en');
  return {
    ...base,
    prompt: 'Prompt text',
    content: { ...defaultContent(kind), ...content } as SlideContent,
    options: base.options.map((o, i) => ({ ...o, text: ['Mercury', 'Venus', 'Earth', 'Mars'][i] })),
  };
};
const show = async (question: EditorQuestion, role: 'HOST' | 'PARTICIPANT', patch: object = {}, onSubmit = jest.fn(async () => true)) => {
  const started = Date.now();
  const sample = { ...previewView(question, 0, 1, 'Night', role, started), ...patch };
  const media = previewMedia(question);
  const view = await mount(
    role === 'HOST' ? (
      <HostStage view={sample as HostView} media={media} now={Date.now} />
    ) : (
      <PlayerStage view={sample as ParticipantView} media={media} now={Date.now} onSubmit={onSubmit} />
    ),
  );
  return { view, onSubmit };
};

describe('every slide on the phone', () => {
  it.each(SLIDE_TYPES)('shows %s to players and hosts', async kind => {
    for (const role of ['PARTICIPANT', 'HOST'] as const) {
      const { view } = await show(slide(kind), role);
      expect(words(view)).toContain('Prompt text');
    }
  });

  it('gives players nothing to answer on presentation slides', async () => {
    for (const kind of ['TITLE', 'IMAGE', 'LEADERBOARD'] as const) {
      const { view } = await show(slide(kind), 'PARTICIPANT');
      expect(view.root.findAll(node => typeof node.props.onPress === 'function')).toHaveLength(0);
    }
  });
});

describe('confetti on the podium', () => {
  const pieces = (view: View) => view.root.findAll(node => node.props.testID === 'confetti').length;
  const podium = async (patch: object = {}, content: object = {}) =>
    (await show(slide('LEADERBOARD', content), 'PARTICIPANT', patch)).view;
  let reduced: jest.SpyInstance;
  beforeEach(() => {
    reduced = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  });
  afterEach(() => reduced.mockRestore());

  it('falls once the winner is shown', async () => {
    expect(pieces(await podium())).toBeGreaterThan(0);
    expect(pieces(await podium({ standings: [] }))).toBe(0);
  });

  it('stays away when the slide, the game or the phone says so', async () => {
    expect(pieces(await podium({}, { confetti: false }))).toBe(0);
    expect(pieces(await podium({ settings: { nameMode: 'FAMILY', language: 'en', maxPlayers: 20, animations: false } }))).toBe(0);
    reduced.mockResolvedValue(true);
    expect(pieces(await podium())).toBe(0);
  });
});

describe('playing', () => {
  it('orders a puzzle with the arrows and sends that order', async () => {
    const question = slide('PUZZLE');
    const { view, onSubmit } = await show(question, 'PARTICIPANT');
    for (let i = 0; i < 3; i++) await press(view, { label: 'Move Mercury up' });
    await press(view, { testID: 'play-submit' });
    expect(onSubmit).toHaveBeenCalledWith(question.options.map(o => o.key));
  });

  it('drops a dragged piece where the finger lifts', () => {
    expect(landing(0, 90, 4)).toBe(1);
    expect(landing(3, -9999, 4)).toBe(0);
    expect(landing(1, 9999, 4)).toBe(3);
  });

  it('lets a vote change only when the poll allows it', async () => {
    const open = await show(slide('POLL'), 'PARTICIPANT');
    await press(open.view, { testID: 'play-answer-B' });
    await press(open.view, { testID: 'play-change-vote' });
    await press(open.view, { testID: 'play-answer-C' });
    expect(open.onSubmit).toHaveBeenCalledTimes(2);
    const fixed = await show(slide('POLL', { allowChange: false }), 'PARTICIPANT');
    await press(fixed.view, { testID: 'play-answer-B' });
    expect(find(fixed.view, { testID: 'play-change-vote' })).toBeUndefined();
  });

  it('gives the answer back when the server refuses it', async () => {
    const { view } = await show(slide('SINGLE_CHOICE'), 'PARTICIPANT', {}, jest.fn(async () => false));
    await press(view, { testID: 'play-answer-A' });
    expect(find(view, { testID: 'play-answer-A' }).props.disabled).toBe(false);
  });
});

describe('video', () => {
  it('loads only the address we build', async () => {
    const { view } = await show(slide('VIDEO', { source: { kind: 'youtube', videoId: 'dQw4w9WgXcQ' } }), 'PARTICIPANT');
    const web = view.root.findAll(node => node.props.testID === 'webview')[0];
    expect(web.props.source.html).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    const allows = web.props.onShouldStartLoadWithRequest;
    expect(allows({ url: 'https://evil.test/', isTopFrame: true })).toBe(false);
    expect(allows({ url: 'https://famora.test/', isTopFrame: true })).toBe(true);
  });

  it('explains itself instead of showing an empty player', async () => {
    const { view } = await show(slide('VIDEO'), 'PARTICIPANT');
    expect(words(view)).toContain("This video can't play here");
    expect(words(view)).not.toContain('The host starts the video.');
  });
});

describe('building slides', () => {
  const build = async (kind: SlideType) => {
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await press(view, { testID: 'builder-add' });
    await press(view, { testID: `add-${kind}` });
    return view;
  };
  const saved = async (view: View) => {
    mockGameAction.mockResolvedValue({ id: 'q', status: 'DRAFT', questionIds: [] });
    await press(view, { testID: 'question-done' });
    await press(view, { testID: 'builder-save' });
    return mockGameAction.mock.calls[0][2].questions.filter((q: { type: string }) => q.type !== 'SINGLE_CHOICE');
  };

  it('offers every type and marks the scored ones', async () => {
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await press(view, { testID: 'builder-add' });
    for (const kind of SLIDE_TYPES)
      expect(find(view, { testID: `add-${kind}` }).props.accessibilityLabel).toContain(SLIDE_FACTS[kind].label);
    expect(words(view).match(/Scored/g)).toHaveLength(5);
  });

  it('saves a title slide without answers or points', async () => {
    const view = await build('TITLE');
    await type(view, 'question-prompt', 'Space night');
    await press(view, { testID: 'slide-template-lab' });
    await type(view, 'slide-subtitle', 'Round one');
    expect(find(view, { testID: 'question-time' })).toBeUndefined();
    expect(await saved(view)).toMatchObject([
      { type: 'TITLE', prompt: 'Space night', points: 0, options: [], content: { template: 'lab', background: 'blue', subtitle: 'Round one' } },
    ]);
  });

  it('puts puzzle items in order', async () => {
    const view = await build('PUZZLE');
    for (const [i, text] of ['Venus', 'Mercury'].entries()) {
      await press(view, { testID: `puzzle-item-${i + 1}` });
      await type(view, 'answer-text', text);
      await press(view, { testID: 'sheet-done' });
    }
    await press(view, { testID: 'puzzle-item-2-up' });
    const [puzzle] = await saved(view);
    expect(puzzle.options.map((o: { text: string }) => o.text)).toEqual(['Mercury', 'Venus']);
  });

  it('takes a video link, and explains a bad one', async () => {
    const view = await build('VIDEO');
    await type(view, 'slide-video-link', 'https://example.com/v');
    await press(view, { testID: 'slide-video-use' });
    expect(words(view)).toContain("That isn't a YouTube or Vimeo video link.");
    await type(view, 'slide-video-link', 'https://youtu.be/dQw4w9WgXcQ');
    await press(view, { testID: 'slide-video-use' });
    expect((await saved(view))[0].content.source).toEqual({ kind: 'youtube', videoId: 'dQw4w9WgXcQ' });
  });

  it('uploads a video, but not one that is too big', async () => {
    const view = await build('VIDEO');
    const file = { uri: 'content://v', name: 'v.mp4', type: 'video/mp4', size: 60 * 1024 * 1024 };
    mockPickFile.mockResolvedValueOnce(file);
    await press(view, { testID: 'slide-video-upload' });
    expect(words(view)).toContain('Videos must be 50 MB or smaller.');
    expect(mockUploadVideo).not.toHaveBeenCalled();
    mockPickFile.mockResolvedValueOnce({ ...file, size: 1000 });
    mockUploadVideo.mockResolvedValue({ path: 'f/quizzes/v.mp4', url: 'https://signed' });
    await press(view, { testID: 'slide-video-upload' });
    expect((await saved(view))[0].content.source).toEqual({ kind: 'upload', path: 'f/quizzes/v.mp4' });
  });
});
