import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Alert, Text, TextInput } from 'react-native';

class MockApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
    readonly issues?: unknown[],
  ) {
    super(message);
  }
}
const mockGameAction = jest.fn();
const mockLibrary = jest.fn();
const mockQuiz = jest.fn();
const mockEdit = jest.fn();
const mockCategories = jest.fn();
const mockClient = {
  session: {
    user: { id: 'u' },
    permissions: ['games.play', 'games.host', 'games.read', 'games.create'],
    features: [],
  },
  gameAction: (...args: unknown[]) => mockGameAction(...args),
  games: {
    library: (filter?: unknown) => mockLibrary(filter),
    quiz: (id: string) => mockQuiz(id),
    edit: (id: string) => mockEdit(id),
    categories: () => mockCategories(),
    sharing: jest.fn(),
    uploadImage: jest.fn(),
  },
};
jest.mock('../src/client', () => ({
  get ApiError() {
    return MockApiError;
  },
  useClient: () => mockClient,
}));
jest.mock('../src/native', () => ({ pickFile: jest.fn() }));
jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

import { QuizBuilder } from '../src/games/builder';
import { dropIndex } from '../src/games/builder-sheets';
import { QuizLibrary, QuizPage } from '../src/games/library';

type View = ReactTestRenderer.ReactTestRenderer;
const texts = (view: View) =>
  view.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const byTestId = (view: View, id: string) =>
  view.root.findAll(node => node.props.testID === id && typeof node.props.onPress === 'function')[0];
const press = async (view: View, id: string) => {
  const target = byTestId(view, id);
  if (!target) throw new Error(`No ${id}`);
  await ReactTestRenderer.act(async () => target.props.onPress());
};
const type = async (view: View, id: string, text: string) => {
  const input = view.root.findAllByType(TextInput).find(node => node.props.testID === id);
  if (!input) throw new Error(`No input ${id}`);
  await ReactTestRenderer.act(async () => input.props.onChangeText(text));
};
/** Writes an answer through its tile's sheet. */
const answer = async (view: View, letter: string, text: string) => {
  await press(view, `answer-${letter}`);
  await type(view, 'answer-text', text);
  await press(view, 'sheet-done');
};
// Long enough for the library's zero-delay load timer.
const flush = () =>
  ReactTestRenderer.act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 20));
  });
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
  await ReactTestRenderer.act(async () => {
    mounted.splice(0).forEach(view => view.unmount());
  });
});

const CATEGORIES = {
  builtIn: [{ key: 'FAMILY_KNOWLEDGE', label: 'Family Knowledge' }],
  custom: [{ id: 'c1', name: 'Cousins', canDelete: true }],
};
beforeEach(() => {
  mockGameAction.mockReset();
  mockLibrary.mockReset();
  mockQuiz.mockReset();
  mockEdit.mockReset();
  mockCategories.mockReset().mockResolvedValue(CATEGORIES);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

const quizCard = (over: Record<string, unknown> = {}) => ({
  id: 'q1',
  title: 'Space night',
  description: 'Planets and stars',
  category: 'SCIENCE',
  categoryLabel: 'Science',
  language: 'en',
  status: 'PUBLISHED',
  creatorName: 'Ana',
  isMine: false,
  questionCount: 3,
  estimatedSeconds: 90,
  completedSessions: 2,
  lastPlayedAt: null,
  updatedAt: '2026-12-01T00:00:00Z',
  canEdit: false,
  canDelete: false,
  canHost: true,
  canPreview: true,
  canDuplicate: true,
  canManage: false,
  ...over,
});

describe('quiz library', () => {
  it('lists quizzes with their details and filters my drafts', async () => {
    mockLibrary.mockResolvedValue({
      items: [
        quizCard(),
        quizCard({ id: 'q2', title: 'Cousins quiz', status: 'DRAFT', isMine: true }),
      ],
    });
    const navigate = jest.fn();
    const view = await mount(<QuizLibrary navigate={navigate} />);
    await flush();
    const shown = texts(view);
    expect(shown).toContain('Space night');
    expect(shown).toContain('Cousins quiz');
    expect(shown.some(text => text.includes('3 questions') && text.includes('~2 min'))).toBe(true);
    expect(shown.some(text => text.includes('Ana') && text.includes('2 games'))).toBe(true);

    const drafts = view.root.findAll(
      node => node.props.accessibilityLabel === 'Drafts' && typeof node.props.onPress === 'function',
    )[0];
    await ReactTestRenderer.act(async () => drafts.props.onPress());
    expect(texts(view)).not.toContain('Space night');

    await press(view, 'quiz-q2');
    expect(navigate).toHaveBeenCalledWith({ name: 'game-quiz', id: 'q2' });
    await press(view, 'library-create');
    expect(navigate).toHaveBeenCalledWith({ name: 'game-quiz-edit' });
  });
});

describe('custom categories', () => {
  it('removes one I may delete, after asking', async () => {
    mockLibrary.mockResolvedValue({ items: [quizCard()] });
    mockGameAction.mockResolvedValue({ id: 'c1' });
    const view = await mount(<QuizLibrary navigate={jest.fn()} />);
    await flush();
    expect(byTestId(view, 'library-remove-category')).toBeUndefined();
    const chip = view.root.findAll(
      node => node.props.accessibilityLabel === 'Cousins' && typeof node.props.onPress === 'function',
    )[0];
    await ReactTestRenderer.act(async () => chip.props.onPress());
    await press(view, 'library-remove-category');
    expect(mockGameAction).not.toHaveBeenCalled();
    mockCategories.mockResolvedValue({ ...CATEGORIES, custom: [] });
    const buttons = (Alert.alert as jest.Mock).mock.calls.at(-1)[2];
    await ReactTestRenderer.act(async () => buttons[1].onPress());
    expect(mockGameAction).toHaveBeenCalledWith('game-category-delete', 'c1');
    expect(texts(view)).not.toContain('Cousins');
  });
});

describe('quiz page', () => {
  it('hosts and copies a quiz shared with me, without showing answers', async () => {
    mockQuiz.mockResolvedValue({
      ...quizCard(),
      includesAnswers: false,
      images: {},
      questions: [
        {
          id: 'x1',
          type: 'SINGLE_CHOICE',
          prompt: 'Closest planet?',
          explanation: null,
          imagePath: null,
          timeLimitSeconds: 20,
          points: 1000,
          position: 0,
          options: [
            { id: 'o1', text: 'Mercury', position: 0 },
            { id: 'o2', text: 'Venus', position: 1 },
          ],
        },
      ],
    });
    mockGameAction.mockImplementation(async (action: string) =>
      action === 'game-session-create' ? { sessionId: 's1' } : { id: 'copy' },
    );
    const navigate = jest.fn();
    const replace = jest.fn();
    const view = await mount(
      <QuizPage id="q1" navigate={navigate} replace={replace} back={jest.fn()} />,
    );
    await flush();
    expect(texts(view)).toContain('Closest planet?');
    expect(view.root.findAll(node => node.props.accessibilityLabel === 'Correct answer')).toHaveLength(0);
    expect(byTestId(view, 'quiz-edit')).toBeUndefined();

    await press(view, 'quiz-host');
    expect(mockGameAction).toHaveBeenCalledWith('game-session-create', undefined, { quizId: 'q1' });
    expect(navigate).toHaveBeenCalledWith({ name: 'game', id: 's1' });

    await press(view, 'quiz-duplicate');
    expect(mockGameAction).toHaveBeenCalledWith('game-quiz-duplicate', 'q1');
    expect(replace).toHaveBeenCalledWith({ name: 'game-quiz', id: 'copy' });
  });
});

/** Title, question text and an empty answer (the optional ones don't count). */
const ISSUES_OF_A_BLANK_QUIZ = 3;

describe('quiz builder', () => {
  it('refuses to publish an incomplete quiz and lists what to fix', async () => {
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await flush();
    await press(view, 'builder-publish');
    expect(mockGameAction).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Not ready to publish', expect.stringContaining('left'));
    expect(texts(view)).toContain(`${ISSUES_OF_A_BLANK_QUIZ} things to fix before publishing`);
    await press(view, 'builder-issues');
    expect(texts(view)).toContain('• Give the quiz a title.');
  });

  it('jumps to the first problem with Fix', async () => {
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await flush();
    await type(view, 'builder-title', 'Space night');
    await press(view, 'builder-fix');
    expect(texts(view)).toContain('Slide 1 needs question text.');
    await press(view, 'question-done');
    expect(byTestId(view, 'builder-fix')).toBeDefined();
  });

  it('publishes two answers without the optional ones left blank', async () => {
    mockGameAction.mockResolvedValue({ id: 'n1', status: 'PUBLISHED', questionIds: ['a'] });
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await flush();
    await type(view, 'builder-title', 'Short');
    await press(view, 'overview-question-1');
    await type(view, 'question-prompt', 'Yes or no?');
    await answer(view, 'A', 'Yes');
    await answer(view, 'B', 'No');
    // Up to six answers.
    await press(view, 'question-add-answer');
    await press(view, 'question-add-answer');
    expect(byTestId(view, 'answer-F')).toBeDefined();
    expect(byTestId(view, 'question-add-answer')).toBeUndefined();
    await press(view, 'question-done');
    expect(byTestId(view, 'builder-fix')).toBeUndefined();
    await press(view, 'builder-publish');
    expect(mockGameAction.mock.calls[0][2].questions[0].options).toMatchObject([
      { text: 'Yes', isCorrect: true },
      { text: 'No', isCorrect: false },
    ]);
  });

  it('sets a custom time, points and explanation from their sheets', async () => {
    mockGameAction.mockResolvedValue({ id: 'n1', status: 'DRAFT', questionIds: ['a'] });
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await flush();
    await press(view, 'overview-question-1');
    await press(view, 'question-time');
    await press(view, 'question-time-custom');
    await type(view, 'question-time-input', '500');
    // Closed without leaving the field: the number still counts, within limits.
    await press(view, 'sheet-done');
    await press(view, 'question-menu');
    await press(view, 'menu-points');
    await press(view, 'question-points-2000');
    await press(view, 'sheet-done');
    await press(view, 'question-menu');
    await press(view, 'menu-explanation');
    await type(view, 'question-explanation', 'Because.');
    await press(view, 'sheet-done');
    await press(view, 'question-done');
    await press(view, 'builder-save');
    expect(mockGameAction.mock.calls[0][2].questions[0]).toMatchObject({
      timeLimitSeconds: 120,
      points: 2000,
      explanation: 'Because.',
    });
  });

  it('marks several answers correct for multiple select, from the sheet too', async () => {
    mockGameAction.mockResolvedValue({ id: 'n1', status: 'DRAFT', questionIds: ['a', 'b'] });
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await flush();
    await press(view, 'builder-add');
    await press(view, 'add-MULTIPLE_SELECT');
    await answer(view, 'A', 'Mars');
    await press(view, 'answer-A-correct');
    await press(view, 'answer-B');
    await type(view, 'answer-text', 'Venus');
    const toggle = view.root.findAll(
      node => node.props.testID === 'answer-correct' && typeof node.props.onValueChange === 'function',
    )[0];
    await ReactTestRenderer.act(async () => toggle.props.onValueChange(true));
    await press(view, 'answer-next');
    await press(view, 'answer-remove');
    await press(view, 'question-done');
    await press(view, 'builder-save');
    expect(mockGameAction.mock.calls[0][2].questions[1].options).toMatchObject([
      { text: 'Mars', isCorrect: true },
      { text: 'Venus', isCorrect: true },
    ]);
  });

  it('goes Back from a question to the overview', async () => {
    const setBackGuard = jest.fn();
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={setBackGuard} />);
    await flush();
    await press(view, 'overview-question-1');
    const proceed = jest.fn();
    await ReactTestRenderer.act(async () => {
      expect(setBackGuard.mock.calls.at(-1)[0](proceed)).toBe(true);
    });
    expect(proceed).not.toHaveBeenCalled();
    expect(byTestId(view, 'builder-save')).toBeDefined();
  });

  it('builds and publishes a new quiz', async () => {
    mockGameAction.mockResolvedValue({ id: 'new1', status: 'PUBLISHED', questionIds: ['qa', 'qb'] });
    const setBackGuard = jest.fn();
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={setBackGuard} />);
    await flush();
    await type(view, 'builder-title', 'Space night');
    // Unsaved changes arm the Back guard.
    expect(setBackGuard).toHaveBeenLastCalledWith(expect.any(Function));

    await press(view, 'overview-question-1');
    await type(view, 'question-prompt', 'Closest planet?');
    for (const [letter, text] of [['A', 'Mercury'], ['B', 'Venus'], ['C', 'Mars'], ['D', 'Earth']])
      await answer(view, letter, text);
    await press(view, 'answer-B-correct');
    await press(view, 'question-time');
    await press(view, 'question-time-30');
    await press(view, 'sheet-done');

    // A second, true-or-false question, then move it to the top.
    await press(view, 'builder-add');
    await press(view, 'add-SINGLE_CHOICE');
    await type(view, 'question-prompt', 'The Sun is a star.');
    await press(view, 'question-type');
    await press(view, 'question-type-TRUE_FALSE');
    await press(view, 'question-menu');
    await press(view, 'builder-reorder');
    const moveUp = view.root.findAll(
      node => node.props.accessibilityLabel === 'Move up' && !node.props.disabled && typeof node.props.onPress === 'function',
    )[0];
    await ReactTestRenderer.act(async () => moveUp.props.onPress());
    await press(view, 'reorder-done');
    await press(view, 'question-done');

    await press(view, 'builder-publish');
    expect(mockGameAction).toHaveBeenCalledTimes(1);
    const [action, id, draft, intent] = mockGameAction.mock.calls[0];
    expect([action, id, intent]).toEqual(['game-quiz-create', undefined, 'publish']);
    expect(draft).toMatchObject({
      title: 'Space night',
      category: 'FAMILY_KNOWLEDGE',
      questions: [
        {
          type: 'TRUE_FALSE',
          prompt: 'The Sun is a star.',
          options: [
            { text: 'True', isCorrect: true },
            { text: 'False', isCorrect: false },
          ],
        },
        {
          type: 'SINGLE_CHOICE',
          prompt: 'Closest planet?',
          timeLimitSeconds: 30,
          options: [
            { text: 'Mercury', isCorrect: false },
            { text: 'Venus', isCorrect: true },
            { text: 'Mars', isCorrect: false },
            { text: 'Earth', isCorrect: false },
          ],
        },
      ],
    });
    await flush();
    expect(texts(view)).toContain('Published');
    expect(setBackGuard).toHaveBeenLastCalledWith(null);
  });

  it('opens an existing quiz with its answers and saves it', async () => {
    mockEdit.mockResolvedValue({
      ...quizCard({ canEdit: true, status: 'DRAFT', category: 'Cousins', accentColor: 'teal' }),
      includesAnswers: true,
      images: {},
      questions: [
        {
          id: 'x1',
          type: 'MULTIPLE_SELECT',
          prompt: 'Which are planets?',
          explanation: 'Pluto was reclassified.',
          imagePath: null,
          timeLimitSeconds: 45,
          points: 500,
          position: 0,
          options: [
            { id: 'o1', text: 'Mars', position: 0, isCorrect: true },
            { id: 'o2', text: 'Pluto', position: 1, isCorrect: false },
            { id: 'o3', text: 'Venus', position: 2, isCorrect: true },
          ],
        },
      ],
    });
    mockGameAction.mockResolvedValue({ id: 'q1', status: 'DRAFT', questionIds: ['x1'] });
    const view = await mount(<QuizBuilder id="q1" onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await flush();
    expect(mockEdit).toHaveBeenCalledWith('q1');
    await press(view, 'overview-question-1');
    const correct = view.root.findAll(
      node =>
        node.props.accessibilityRole === 'checkbox' &&
        node.props.accessibilityState?.checked &&
        typeof node.props.onPress === 'function',
    );
    expect(correct).toHaveLength(2);
    await type(view, 'question-prompt', 'Which are planets today?');
    await press(view, 'question-done');
    await press(view, 'builder-save');
    const [action, id, draft, intent] = mockGameAction.mock.calls[0];
    expect([action, id, intent]).toEqual(['game-quiz-update', 'q1', 'draft']);
    expect(draft).toMatchObject({
      category: 'Cousins',
      accentColor: 'teal',
      questions: [{ id: 'x1', prompt: 'Which are planets today?', points: 500, explanation: 'Pluto was reclassified.' }],
    });
  });

  it('reorders questions in the reorder sheet', async () => {
    mockGameAction.mockResolvedValue({ id: 'n1', status: 'DRAFT', questionIds: ['a', 'b'] });
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await flush();
    await press(view, 'overview-question-1');
    await type(view, 'question-prompt', 'First');
    await press(view, 'builder-add');
    await press(view, 'add-SINGLE_CHOICE');
    await type(view, 'question-prompt', 'Second');
    await press(view, 'question-done');
    await press(view, 'builder-reorder');
    const row = view.root.findAll(node => node.props.testID === 'reorder-row-2')[0];
    const up = row.findAll(
      node => node.props.accessibilityLabel === 'Move up' && typeof node.props.onPress === 'function',
    )[0];
    await ReactTestRenderer.act(async () => up.props.onPress());
    // Screen readers get the same moves as actions on each row.
    const first = view.root.findAll(node => node.props.testID === 'reorder-row-1')[0];
    expect(first.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['moveUp', 'moveDown']);
    await press(view, 'reorder-done');
    await press(view, 'builder-save');
    const [, , draft, intent] = mockGameAction.mock.calls[0];
    expect(intent).toBe('draft');
    expect(draft.questions.map((q: { prompt: string }) => q.prompt)).toEqual(['Second', 'First']);
  });

  it('drops a dragged row where the finger lifts, inside the list', () => {
    expect(dropIndex(0, 20, 3)).toBe(0);
    expect(dropIndex(0, 130, 3)).toBe(2);
    expect(dropIndex(2, -70, 3)).toBe(1);
    expect(dropIndex(1, 900, 3)).toBe(2);
    expect(dropIndex(1, -900, 3)).toBe(0);
  });

  it('moves a published quiz to drafts, and never offers to save it while broken', async () => {
    mockEdit.mockResolvedValue({
      ...quizCard({ canEdit: true, canManage: true }),
      includesAnswers: true,
      images: {},
      questions: [
        {
          id: 'x1',
          type: 'TRUE_FALSE',
          prompt: 'The Sun is a star.',
          explanation: null,
          imagePath: null,
          timeLimitSeconds: 20,
          points: 1000,
          position: 0,
          options: [
            { id: 'o1', text: 'True', position: 0, isCorrect: true },
            { id: 'o2', text: 'False', position: 1, isCorrect: false },
          ],
        },
      ],
    });
    mockGameAction.mockResolvedValue({ id: 'q1', status: 'DRAFT', questionIds: ['x1'] });
    const setBackGuard = jest.fn();
    const view = await mount(<QuizBuilder id="q1" onClose={jest.fn()} setBackGuard={setBackGuard} />);
    await flush();
    await press(view, 'builder-settings');
    expect(byTestId(view, 'builder-sharing')).toBeDefined();
    await press(view, 'overview-question-1');
    const choices = () => {
      setBackGuard.mock.calls.at(-1)[0](jest.fn());
      return (Alert.alert as jest.Mock).mock.calls.at(-1)[2].map((b: { text: string }) => b.text);
    };
    await type(view, 'question-prompt', 'The Sun is a star!');
    await press(view, 'question-done');
    expect(choices()).toEqual(['Keep editing', 'Discard changes', 'Save and leave']);
    await press(view, 'overview-question-1');
    await type(view, 'question-prompt', '');
    await press(view, 'question-done');
    expect(choices()).toEqual(['Keep editing', 'Discard changes']);
    expect(texts(view)).toContain('Unsaved — fix issues to keep it published');

    await press(view, 'builder-unpublish');
    expect(mockGameAction.mock.calls[0][0]).toBe('game-quiz-update');
    expect(mockGameAction.mock.calls[0][3]).toBe('draft');
    await flush();
    expect(byTestId(view, 'builder-unpublish')).toBeUndefined();
  });

  it('marks the right answer in the preview', async () => {
    const view = await mount(<QuizBuilder onClose={jest.fn()} setBackGuard={jest.fn()} />);
    await flush();
    await press(view, 'overview-question-1');
    await press(view, 'question-menu');
    await press(view, 'builder-preview');
    expect(
      view.root.findAllByType(Text).filter(node => node.props.accessibilityLabel === 'Correct answer'),
    ).toHaveLength(1);
  });
});
