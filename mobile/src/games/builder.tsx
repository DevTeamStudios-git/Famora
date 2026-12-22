import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError, useClient } from '../client';
import {
  ACCENT_COLORS,
  MAX_POINTS,
  MAX_QUESTIONS,
  MAX_TIME_LIMIT_SECONDS,
  MIN_POINTS,
  MIN_TIME_LIMIT_SECONDS,
  OPTION_LABELS,
  POINT_PRESETS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  QUIZ_LANGUAGES,
  QUIZ_LANGUAGE_CODES,
  TEXT_LIMITS,
  TIMER_PRESETS,
  addOption,
  blankQuiz,
  changeType,
  duplicateQuestion,
  markCorrect,
  moveItem,
  newKey,
  newQuestion,
  optionCountRange,
  publishIssues,
  quizAccent,
  removeOption,
  toDraft,
  translateIssue,
  type AccentColor,
  type EditorQuestion,
  type EditorQuiz,
  type PublishIssue,
  type QuizLanguage,
} from '../builder';
import { t } from '../i18n';
import { pickFile } from '../native';
import type { GameCategories, GameQuizDetail } from '../types';
import {
  Busy,
  Button,
  Card,
  Choice,
  ErrorBanner,
  Label,
  notifyError,
  radius,
  styles,
  usePalette,
} from '../ui';
import { QuizIcon } from './icons';
import { Chip, IconAction, SharingSheet, accentOf, categoryOptions } from './library';
import { ANSWER_ACCENTS, useLayout, usePlay } from './theme';

type Status = 'DRAFT' | 'PUBLISHED';
type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'error'; message: string };
type Selection = 'details' | string;

const AUTOSAVE_MS = 2500;
const tr = (key: string, vars?: Record<string, string | number>) => t(key, vars);

/** Turns the server's copy of a quiz into the builder's model. */
export function editorFromQuiz(quiz: GameQuizDetail): EditorQuiz {
  const language = (QUIZ_LANGUAGE_CODES as readonly string[]).includes(quiz.language)
    ? (quiz.language as QuizLanguage)
    : 'en';
  return {
    meta: {
      title: quiz.title,
      description: quiz.description ?? '',
      category: quiz.category,
      language,
      accentColor: (ACCENT_COLORS as readonly string[]).includes(quiz.accentColor ?? '')
        ? (quiz.accentColor as AccentColor)
        : null,
      coverImagePath: quiz.coverImagePath ?? null,
      coverImageUrl: quiz.coverImagePath ? quiz.images[quiz.coverImagePath] ?? null : null,
    },
    questions: quiz.questions.map(q => ({
      key: newKey(),
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      explanation: q.explanation ?? '',
      imagePath: q.imagePath,
      imageUrl: q.imagePath ? quiz.images[q.imagePath] ?? null : null,
      timeLimitSeconds: q.timeLimitSeconds,
      points: q.points,
      options: q.options.map(o => ({ key: newKey(), text: o.text, isCorrect: o.isCorrect ?? false })),
    })),
  };
}

/** Picks an image from the device and uploads it for this family's quizzes. */
function useImageUpload() {
  const { games } = useClient();
  return useCallback(async () => {
    const file = await pickFile();
    if (!file) return null;
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type))
      throw new Error(t('Use a PNG, JPEG, WebP or GIF image.'));
    if (file.size > 4 * 1024 * 1024) throw new Error(t('Images must be 4 MB or smaller.'));
    return games.uploadImage(file);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

// ---------------------------------------------------------------------------
// The builder
// ---------------------------------------------------------------------------

/**
 * Create or edit a quiz. Phones stack everything in one column (question
 * strip, then the selected panel); tablets and landscape show the question
 * list beside the editor. Existing quizzes save themselves as you go; Back
 * asks before dropping unsaved changes.
 */
export function QuizBuilder({
  id,
  setBackGuard,
}: {
  id?: string;
  setBackGuard: (guard: ((proceed: () => void) => boolean) | null) => void;
}) {
  const { games, gameAction } = useClient();
  const c = usePalette();
  const { wide, height } = useLayout();
  const [quizId, setQuizId] = useState<string | null>(id ?? null);
  const [quiz, setQuiz] = useState<EditorQuiz | null>(id ? null : blankQuiz());
  const [status, setStatus] = useState<Status>('DRAFT');
  const [categories, setCategories] = useState<GameCategories | null>(null);
  const [selected, setSelected] = useState<Selection>('details');
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [dirty, setDirty] = useState(false);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const [showIssues, setShowIssues] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Whoever creates a quiz may always share it.
  const [canManage, setCanManage] = useState(!id);
  const [loadError, setLoadError] = useState('');
  const revision = useRef(0);
  const saving = useRef(false);

  const load = useCallback(async () => {
    try {
      const [loaded, cats] = await Promise.all([
        id ? games.edit(id) : Promise.resolve(null),
        games.categories(),
      ]);
      setCategories(cats);
      if (loaded) {
        const editor = editorFromQuiz(loaded);
        setQuiz(editor);
        setStatus(loaded.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT');
        setCanManage(!!loaded.canManage);
        setSelected(editor.questions[0]?.key ?? 'details');
      }
      setLoadError('');
    } catch (problem) {
      setLoadError(problem instanceof Error ? problem.message : String(problem));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  const issues = useMemo(() => (quiz ? publishIssues(toDraft(quiz)) : []), [quiz]);
  const issuesFor = (index: number) => issues.filter(i => i.questionIndex === index);

  const update = useCallback((next: (current: EditorQuiz) => EditorQuiz) => {
    setQuiz(current => (current ? next(current) : current));
    setDirty(true);
    revision.current += 1;
  }, []);
  const setQuestion = (key: string, next: EditorQuestion) =>
    update(current => ({
      ...current,
      questions: current.questions.map(q => (q.key === key ? next : q)),
    }));

  const persist = useCallback(
    async (intent: 'draft' | 'publish' | 'save', quiet = false): Promise<boolean> => {
      if (!quiz || saving.current) return false;
      saving.current = true;
      const atRevision = revision.current;
      const keys = quiz.questions.map(q => q.key);
      setSave({ kind: 'saving' });
      try {
        const result = await gameAction<{
          id: string;
          status: Status;
          questionIds: string[];
        }>(
          quizId ? 'game-quiz-update' : 'game-quiz-create',
          quizId ?? undefined,
          toDraft(quiz) as unknown as Record<string, unknown>,
          intent,
        );
        const ids = new Map(keys.map((key, i) => [key, result.questionIds[i]]));
        setQuiz(current =>
          current
            ? {
                ...current,
                questions: current.questions.map(q =>
                  ids.get(q.key) ? { ...q, id: ids.get(q.key) } : q,
                ),
              }
            : current,
        );
        setStatus(result.status);
        setQuizId(result.id);
        if (revision.current === atRevision) setDirty(false);
        setSave({ kind: 'saved' });
        return true;
      } catch (problem) {
        const message = problem instanceof Error ? problem.message : String(problem);
        setSave({ kind: 'error', message });
        if (!quiet) {
          if (problem instanceof ApiError && problem.issues?.length) setShowIssues(true);
          notifyError(problem);
        }
        return false;
      } finally {
        saving.current = false;
      }
    },
    [quiz, quizId, gameAction],
  );

  // Existing quizzes save themselves. A published quiz only while it stays
  // valid, so it never silently drops out of the library.
  useEffect(() => {
    if (!dirty || !quizId || save.kind === 'saving') return;
    if (status === 'PUBLISHED' && issues.length) return;
    const timer = setTimeout(() => void persist('save', true), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [dirty, quizId, status, issues.length, persist, save.kind, quiz]);

  // Back (and leaving through the tabs) asks first while changes are unsaved.
  useEffect(() => {
    if (!dirty) {
      setBackGuard(null);
      return;
    }
    // A published quiz can't be saved while it has problems.
    const savable = status !== 'PUBLISHED' || !issues.length;
    setBackGuard(proceed => {
      Alert.alert(
        t('Leave without saving?'),
        savable
          ? t('Your latest changes are not saved yet.')
          : t("Your latest edits can't be saved while the quiz has problems, so they will be lost."),
        [
          { text: t('Keep editing'), style: 'cancel' },
          { text: t('Discard changes'), style: 'destructive', onPress: proceed },
          ...(savable
            ? [
                {
                  text: t('Save and leave'),
                  onPress: () =>
                    void persist(status === 'PUBLISHED' ? 'save' : 'draft').then(
                      ok => ok && proceed(),
                    ),
                },
              ]
            : []),
        ],
      );
      return true;
    });
  }, [dirty, issues.length, persist, setBackGuard, status]);
  useEffect(() => () => setBackGuard(null), [setBackGuard]);

  const publish = async () => {
    if (issues.length) {
      setShowIssues(true);
      Alert.alert(
        t('Not ready to publish'),
        t('Fix the highlighted problems first: {count} left.', { count: issues.length }),
      );
      return;
    }
    if (await persist('publish'))
      Alert.alert(t('Published'), t('Your family can find it in the library and host it.'));
  };

  if (!quiz)
    return loadError ? (
      <View style={styles.content}>
        <ErrorBanner message={loadError} retry={() => void load()} />
      </View>
    ) : (
      <Busy text={t('Loading…')} />
    );

  const index = quiz.questions.findIndex(q => q.key === selected);
  const question = index >= 0 ? quiz.questions[index] : null;
  const addQuestion = () => {
    if (quiz.questions.length >= MAX_QUESTIONS) return;
    const last = quiz.questions[quiz.questions.length - 1];
    const next = newQuestion('SINGLE_CHOICE', quiz.meta.language, {
      timeLimitSeconds: last?.timeLimitSeconds,
    });
    const at = index >= 0 ? index + 1 : quiz.questions.length;
    update(current => {
      const questions = [...current.questions];
      questions.splice(at, 0, next);
      return { ...current, questions };
    });
    setSelected(next.key);
    setView('edit');
  };
  const duplicate = (key: string) => {
    const at = quiz.questions.findIndex(q => q.key === key);
    if (at < 0 || quiz.questions.length >= MAX_QUESTIONS) return;
    const copy = duplicateQuestion(quiz.questions[at]);
    update(current => {
      const questions = [...current.questions];
      questions.splice(at + 1, 0, copy);
      return { ...current, questions };
    });
    setSelected(copy.key);
  };
  const remove = (key: string) => {
    const at = quiz.questions.findIndex(q => q.key === key);
    Alert.alert(
      t('Delete question {number}?', { number: at + 1 }),
      t('Its answers and image go with it.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: () => {
            update(current => ({
              ...current,
              questions: current.questions.filter(q => q.key !== key),
            }));
            const neighbour = quiz.questions[at + 1] ?? quiz.questions[at - 1];
            setSelected(neighbour && neighbour.key !== key ? neighbour.key : 'details');
          },
        },
      ],
    );
  };
  const move = (from: number, to: number) =>
    update(current => ({ ...current, questions: moveItem(current.questions, from, to) }));

  // A phone on its side is too short for a bottom bar: the buttons join the header.
  const short = height < 500;
  const buttonStyle = short ? undefined : { flex: 1 };
  const saveButtons = (
    <>
      <Button
        secondary
        testID="builder-save"
        style={buttonStyle}
        disabled={save.kind === 'saving'}
        onPress={() => void persist(status === 'PUBLISHED' ? 'save' : 'draft')}
      >
        {status === 'PUBLISHED' ? t('Save') : t('Save draft')}
      </Button>
      {status === 'DRAFT' ? (
        <Button
          testID="builder-publish"
          style={buttonStyle}
          disabled={save.kind === 'saving'}
          onPress={() => void publish()}
        >
          {t('Publish')}
        </Button>
      ) : null}
    </>
  );

  const header = (
    <View style={{ gap: 10 }}>
      <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <View style={{ gap: 2, flexShrink: 1 }}>
          <Label large>{quizId ? t('Edit quiz') : t('New quiz')}</Label>
          <SaveLine
            status={status}
            save={save}
            dirty={dirty}
            blocked={status === 'PUBLISHED' && issues.length > 0}
          />
        </View>
        <View style={styles.row}>
          <IconAction
            icon="eye"
            label={view === 'preview' ? t('Back to editing') : t('Preview')}
            testID="builder-preview"
            onPress={() => setView(view === 'preview' ? 'edit' : 'preview')}
          />
          {short ? saveButtons : null}
        </View>
      </View>
      {quizId && (canManage || status === 'PUBLISHED') ? (
        <View style={styles.wrap}>
          {canManage ? (
            <IconAction
              icon="share"
              label={t('Sharing & permissions')}
              testID="builder-sharing"
              onPress={() => setSharing(true)}
            />
          ) : null}
          {status === 'PUBLISHED' ? (
            <IconAction
              icon="down"
              label={t('Move to drafts')}
              testID="builder-unpublish"
              disabled={save.kind === 'saving'}
              onPress={() => void persist('draft')}
            />
          ) : null}
        </View>
      ) : null}
      {issues.length ? (
        <IssuesBanner
          issues={issues}
          open={showIssues}
          onToggle={() => setShowIssues(!showIssues)}
          onPick={issue => {
            setShowIssues(true);
            setSelected(
              issue.questionIndex === null
                ? 'details'
                : quiz.questions[issue.questionIndex]?.key ?? 'details',
            );
            setView('edit');
          }}
        />
      ) : null}
    </View>
  );

  const panel =
    view === 'preview' ? (
      <QuestionPreview
        question={question ?? quiz.questions[0] ?? null}
        number={(index >= 0 ? index : 0) + 1}
        total={quiz.questions.length}
        accent={quizAccent(quiz.meta.category, quiz.meta.accentColor)}
      />
    ) : question ? (
      <QuestionPanel
        key={question.key}
        question={question}
        number={index + 1}
        total={quiz.questions.length}
        language={quiz.meta.language}
        issues={showIssues ? issuesFor(index) : []}
        onChange={next => setQuestion(question.key, next)}
        onDuplicate={() => duplicate(question.key)}
        onDelete={() => remove(question.key)}
        onMove={delta => {
          move(index, index + delta);
        }}
      />
    ) : (
      <DetailsPanel
        quiz={quiz}
        categories={categories}
        issues={showIssues ? issues.filter(i => i.questionIndex === null) : []}
        onCategoryCreated={(name, cats) => {
          setCategories(cats);
          update(current => ({ ...current, meta: { ...current.meta, category: name } }));
        }}
        onChange={meta => update(current => ({ ...current, meta: { ...current.meta, ...meta } }))}
      />
    );

  const footer = (
    <View
      style={{
        flexDirection: 'row',
        gap: 10,
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderTopWidth: 1,
        borderTopColor: c.line,
        backgroundColor: c.surface,
      }}
    >
      {saveButtons}
    </View>
  );

  const navigator = (
    <QuestionList
      quiz={quiz}
      selected={selected}
      issues={issues}
      onSelect={key => {
        setSelected(key);
        if (key === 'details') setView('edit');
      }}
      onAdd={addQuestion}
      onReorder={() => setReordering(true)}
      vertical={wide}
    />
  );

  return (
    <View style={{ flex: 1 }}>
      {wide ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            style={{ width: 300, flexGrow: 0, borderRightWidth: 1, borderRightColor: c.line }}
            contentContainerStyle={{ padding: 16, gap: 12 }}
          >
            {navigator}
          </ScrollView>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {header}
            {panel}
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {header}
          {navigator}
          {panel}
        </ScrollView>
      )}
      {short ? null : footer}
      {sharing && quizId ? (
        <SharingSheet
          quizId={quizId}
          title={quiz.meta.title || t('Untitled quiz')}
          onClose={() => setSharing(false)}
        />
      ) : null}
      {reordering ? (
        <ReorderSheet
          questions={quiz.questions}
          onMove={move}
          onClose={() => setReordering(false)}
        />
      ) : null}
    </View>
  );
}

function SaveLine({
  status,
  save,
  dirty,
  blocked,
}: {
  status: Status;
  save: SaveState;
  dirty: boolean;
  /** Published, but with problems: changes wait until they're fixed. */
  blocked: boolean;
}) {
  const c = usePalette();
  const play = usePlay();
  const text =
    save.kind === 'saving'
      ? t('Saving…')
      : save.kind === 'error' && dirty
      ? save.message
      : dirty && blocked
      ? t('Unsaved — fix issues to keep it published')
      : dirty
      ? t('Unsaved changes')
      : save.kind === 'saved'
      ? t('Saved')
      : '';
  return (
    <View style={[styles.row, { gap: 8 }]}>
      <View
        style={{
          backgroundColor: status === 'PUBLISHED' ? play.greenSoft : play.amberSoft,
          borderRadius: 10,
          paddingHorizontal: 9,
          paddingVertical: 2,
        }}
      >
        <Text
          style={{
            color: status === 'PUBLISHED' ? play.green : play.amber,
            fontSize: 12,
            fontWeight: '600',
          }}
        >
          {status === 'PUBLISHED' ? t('Published') : t('Draft')}
        </Text>
      </View>
      {text ? (
        <Text
          testID="builder-save-state"
          accessibilityLiveRegion="polite"
          style={{
            color: save.kind === 'error' && dirty ? c.danger : c.muted,
            fontSize: 13 * c.fontScale,
            flexShrink: 1,
          }}
        >
          {text}
        </Text>
      ) : null}
    </View>
  );
}

function IssuesBanner({
  issues,
  open,
  onToggle,
  onPick,
}: {
  issues: PublishIssue[];
  open: boolean;
  onToggle: () => void;
  onPick: (issue: PublishIssue) => void;
}) {
  const c = usePalette();
  const play = usePlay();
  return (
    <View
      style={{
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: play.amber,
        backgroundColor: play.amberSoft,
        padding: 12,
        gap: 6,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        testID="builder-issues"
        onPress={onToggle}
        style={[styles.row, { minHeight: 32 }]}
      >
        <QuizIcon name="alert" color={play.amber} />
        <Text style={{ flex: 1, color: c.text, fontSize: 14 * c.fontScale, fontWeight: '500' }}>
          {issues.length === 1
            ? t('1 thing to fix before publishing')
            : t('{count} things to fix before publishing', { count: issues.length })}
        </Text>
        <Text style={{ color: c.muted, fontSize: 13 }}>{open ? t('Hide') : t('Show')}</Text>
      </Pressable>
      {open
        ? issues.map((issue, i) => (
            <Pressable
              key={`${issue.questionIndex}-${issue.field}-${i}`}
              accessibilityRole="button"
              onPress={() => onPick(issue)}
              style={{ paddingVertical: 6 }}
            >
              <Text style={{ color: c.text, fontSize: 14 * c.fontScale }}>
                • {translateIssue(issue, tr)}
              </Text>
            </Pressable>
          ))
        : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Question list: a strip on phones, a column on tablets
// ---------------------------------------------------------------------------

function QuestionList({
  quiz,
  selected,
  issues,
  onSelect,
  onAdd,
  onReorder,
  vertical,
}: {
  quiz: EditorQuiz;
  selected: Selection;
  issues: PublishIssue[];
  onSelect: (key: Selection) => void;
  onAdd: () => void;
  onReorder: () => void;
  vertical: boolean;
}) {
  const c = usePalette();
  const play = usePlay();
  const flagged = new Set(issues.map(i => i.questionIndex));
  const full = quiz.questions.length >= MAX_QUESTIONS;
  const item = (key: Selection, label: string, sub: string | null, warn: boolean, testID: string) => {
    const active = selected === key;
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={warn ? `${label}, ${t('Needs attention')}` : label}
        testID={testID}
        onPress={() => onSelect(key)}
        style={({ pressed }) => ({
          minHeight: 44,
          minWidth: vertical ? undefined : 48,
          paddingHorizontal: 12,
          paddingVertical: vertical ? 10 : 0,
          borderRadius: radius.control,
          borderWidth: 1,
          borderColor: active ? c.primary : c.line,
          backgroundColor: active ? c.tint : c.surface,
          justifyContent: 'center',
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <View style={[styles.row, { gap: 6 }]}>
          <Text
            style={{
              color: active ? c.primary : c.text,
              fontWeight: active ? '600' : '500',
              fontSize: 14 * c.fontScale,
            }}
          >
            {label}
          </Text>
          {warn ? <QuizIcon name="alert" color={play.amber} size={16} /> : null}
        </View>
        {vertical && sub ? (
          <Text numberOfLines={2} style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
            {sub}
          </Text>
        ) : null}
      </Pressable>
    );
  };
  const items = [
    item('details', t('Quiz details'), quiz.meta.title || null, flagged.has(null), 'builder-details'),
    ...quiz.questions.map((q, i) =>
      item(
        q.key,
        vertical ? t('Question {number}', { number: i + 1 }) : String(i + 1),
        q.prompt || t(QUESTION_TYPE_LABELS[q.type]),
        flagged.has(i),
        `builder-question-${i + 1}`,
      ),
    ),
  ];
  const tools = (
    <>
      <IconAction
        icon="plus"
        label={t('Add question')}
        testID="builder-add"
        compact={!vertical}
        disabled={full}
        onPress={onAdd}
      />
      {quiz.questions.length > 1 ? (
        <IconAction
          icon="grip"
          label={t('Reorder questions')}
          testID="builder-reorder"
          compact={!vertical}
          onPress={onReorder}
        />
      ) : null}
    </>
  );
  return vertical ? (
    <View style={{ gap: 8 }} accessibilityLabel={t('Questions')}>
      {items}
      <View style={{ gap: 8, marginTop: 4 }}>{tools}</View>
    </View>
  ) : (
    <View style={[styles.row, { gap: 6 }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ gap: 6, paddingRight: 6 }}
        accessibilityLabel={t('Questions')}
      >
        {items}
      </ScrollView>
      {tools}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Quiz details
// ---------------------------------------------------------------------------

function DetailsPanel({
  quiz,
  categories,
  issues,
  onChange,
  onCategoryCreated,
}: {
  quiz: EditorQuiz;
  categories: GameCategories | null;
  issues: PublishIssue[];
  onChange: (meta: Partial<EditorQuiz['meta']>) => void;
  onCategoryCreated: (name: string, categories: GameCategories) => void;
}) {
  const { games, gameAction } = useClient();
  const c = usePalette();
  const play = usePlay();
  const upload = useImageUpload();
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const meta = quiz.meta;
  const options = categoryOptions(categories);
  if (!options.some(o => o.value === meta.category))
    options.push({ value: meta.category, label: t(meta.category) });

  const createCategory = async () => {
    const name = (newCategory ?? '').trim();
    if (!name) return;
    try {
      await gameAction('game-category-create', undefined, { name });
      onCategoryCreated(name, await games.categories());
      setNewCategory(null);
    } catch (problem) {
      notifyError(problem);
    }
  };
  const pickCover = async () => {
    setUploading(true);
    try {
      const image = await upload();
      if (image) onChange({ coverImagePath: image.path, coverImageUrl: image.url });
    } catch (problem) {
      notifyError(problem);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Card>
      <Label style={styles.sectionTitle}>{t('Quiz details')}</Label>
      <Field
        label={t('Title')}
        value={meta.title}
        max={TEXT_LIMITS.title}
        testID="builder-title"
        placeholder={t('Family trivia night')}
        problem={issues.find(i => i.field === 'title')}
        onChange={title => onChange({ title })}
      />
      <Field
        label={t('Description')}
        hint={t('Optional')}
        value={meta.description}
        max={TEXT_LIMITS.description}
        multiline
        onChange={description => onChange({ description })}
      />
      <Choice
        label={t('Category')}
        value={meta.category}
        options={options}
        onChange={category => onChange({ category })}
      />
      {newCategory === null ? (
        <Button quiet onPress={() => setNewCategory('')}>
          {t('New category')}
        </Button>
      ) : (
        <View style={{ gap: 8 }}>
          <Field
            label={t('New category name')}
            value={newCategory}
            max={TEXT_LIMITS.category}
            testID="builder-category-name"
            onChange={setNewCategory}
          />
          <View style={styles.row}>
            <Button secondary style={{ flex: 1 }} onPress={() => setNewCategory(null)}>
              {t('Cancel')}
            </Button>
            <Button style={{ flex: 1 }} disabled={!newCategory.trim()} onPress={() => void createCategory()}>
              {t('Add')}
            </Button>
          </View>
        </View>
      )}
      <View style={{ gap: 6 }}>
        <Label>{t('Language')}</Label>
        <Label muted style={{ fontSize: 13 }}>
          {t('The language the questions are written in.')}
        </Label>
        <View style={styles.wrap}>
          {QUIZ_LANGUAGES.map(language => (
            <Chip
              key={language.code}
              label={language.nativeLabel}
              selected={meta.language === language.code}
              onPress={() => onChange({ language: language.code })}
            />
          ))}
        </View>
      </View>
      <View style={{ gap: 6 }}>
        <Label>{t('Accent colour')}</Label>
        <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={t('Accent colour')}>
          <Swatch
            color={accentOf(play, meta.category)}
            label={t('Category colour')}
            selected={meta.accentColor === null}
            onPress={() => onChange({ accentColor: null })}
            plain
          />
          {ACCENT_COLORS.map(color => (
            <Swatch
              key={color}
              color={play[color]}
              label={t('{color} accent', { color: t(color) })}
              selected={meta.accentColor === color}
              onPress={() => onChange({ accentColor: color })}
            />
          ))}
        </View>
      </View>
      <ImagePicker
        label={t('Cover image')}
        url={meta.coverImageUrl}
        busy={uploading}
        onPick={() => void pickCover()}
        onRemove={() => onChange({ coverImagePath: null, coverImageUrl: null })}
      />
      <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
        {t('Questions: {count}', { count: quiz.questions.length })}
      </Text>
    </Card>
  );
}

function Swatch({
  color,
  label,
  selected,
  onPress,
  plain = false,
}: {
  color: string;
  label: string;
  selected: boolean;
  onPress: () => void;
  plain?: boolean;
}) {
  const c = usePalette();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: selected ? 3 : 1,
        borderColor: selected ? c.text : c.line,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 15,
          backgroundColor: plain ? 'transparent' : color,
          borderWidth: plain ? 5 : 0,
          borderColor: color,
        }}
      />
    </Pressable>
  );
}

function ImagePicker({
  label,
  url,
  busy,
  onPick,
  onRemove,
}: {
  label: string;
  url: string | null;
  busy: boolean;
  onPick: () => void;
  onRemove: () => void;
}) {
  const c = usePalette();
  return (
    <View style={{ gap: 8 }}>
      <Label>{label}</Label>
      {url ? (
        <Image
          source={{ uri: url }}
          style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.control, backgroundColor: c.subtle }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          accessibilityLabel={label}
        />
      ) : null}
      <View style={styles.wrap}>
        <IconAction
          icon="image"
          label={busy ? t('Uploading…') : url ? t('Replace image') : t('Add image')}
          disabled={busy}
          onPress={onPick}
        />
        {url ? <IconAction icon="trash" label={t('Remove image')} danger onPress={onRemove} /> : null}
      </View>
      <Text style={{ color: c.muted, fontSize: 12 * c.fontScale }}>
        {t('PNG, JPEG, WebP or GIF, up to 4 MB.')}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// One question
// ---------------------------------------------------------------------------

function QuestionPanel({
  question,
  number,
  total,
  language,
  issues,
  onChange,
  onDuplicate,
  onDelete,
  onMove,
}: {
  question: EditorQuestion;
  number: number;
  total: number;
  language: QuizLanguage;
  issues: PublishIssue[];
  onChange: (next: EditorQuestion) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMove: (delta: number) => void;
}) {
  const c = usePalette();
  const upload = useImageUpload();
  const [uploading, setUploading] = useState(false);
  const { max } = optionCountRange(question.type);
  const problem = (field: PublishIssue['field']) => issues.find(i => i.field === field);
  const pickImage = async () => {
    setUploading(true);
    try {
      const image = await upload();
      if (image) onChange({ ...question, imagePath: image.path, imageUrl: image.url });
    } catch (error) {
      notifyError(error);
    } finally {
      setUploading(false);
    }
  };
  const answerProblems = issues.filter(i => i.field === 'options' || i.field === 'correct');

  return (
    <Card>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Label style={styles.sectionTitle} >
          {t('Question {number} of {total}', { number, total })}
        </Label>
        <View style={[styles.row, { gap: 0 }]}>
          <IconAction compact icon="up" label={t('Move up')} disabled={number === 1} onPress={() => onMove(-1)} />
          <IconAction compact icon="down" label={t('Move down')} disabled={number === total} onPress={() => onMove(1)} />
          <IconAction compact icon="copy" label={t('Duplicate question')} testID="question-duplicate" onPress={onDuplicate} />
          <IconAction compact icon="trash" label={t('Delete question')} danger testID="question-delete" onPress={onDelete} />
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <Label>{t('Question type')}</Label>
        <View style={styles.wrap}>
          {QUESTION_TYPES.map(type => (
            <Chip
              key={type}
              label={t(QUESTION_TYPE_LABELS[type])}
              selected={question.type === type}
              testID={`question-type-${type}`}
              onPress={() => onChange(changeType(question, type, language))}
            />
          ))}
        </View>
      </View>

      <Field
        label={t('Question')}
        value={question.prompt}
        max={TEXT_LIMITS.prompt}
        multiline
        testID="question-prompt"
        placeholder={t('What would you like to ask?')}
        problem={problem('prompt')}
        onChange={prompt => onChange({ ...question, prompt })}
      />

      <View style={{ gap: 8 }}>
        <Label>{t('Answers')}</Label>
        <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
          {question.type === 'MULTIPLE_SELECT'
            ? t('Tick every correct answer. Players must pick all of them.')
            : t('Tick the one correct answer.')}
        </Text>
        {question.options.map((option, i) => (
          <AnswerRow
            key={option.key}
            index={i}
            text={option.text}
            correct={option.isCorrect}
            multiple={question.type === 'MULTIPLE_SELECT'}
            fixed={question.type === 'TRUE_FALSE'}
            removable={question.type !== 'TRUE_FALSE' && question.options.length > optionCountRange(question.type).min}
            onText={text =>
              onChange({
                ...question,
                options: question.options.map(o => (o.key === option.key ? { ...o, text } : o)),
              })
            }
            onCorrect={() => onChange(markCorrect(question, option.key))}
            onRemove={() => onChange(removeOption(question, option.key))}
          />
        ))}
        {question.type !== 'TRUE_FALSE' && question.options.length < max ? (
          <IconAction
            icon="plus"
            label={t('Add answer')}
            testID="question-add-answer"
            onPress={() => onChange(addOption(question))}
          />
        ) : null}
        {answerProblems.map((issue, i) => (
          <Text key={i} style={{ color: c.danger, fontSize: 13 * c.fontScale }}>
            {translateIssue(issue, tr)}
          </Text>
        ))}
      </View>

      <PresetPicker
        label={t('Time limit')}
        value={question.timeLimitSeconds}
        presets={TIMER_PRESETS}
        format={value => `${value}s`}
        min={MIN_TIME_LIMIT_SECONDS}
        max={MAX_TIME_LIMIT_SECONDS}
        customLabel={t('Custom time limit in seconds')}
        testID="question-time"
        onChange={timeLimitSeconds => onChange({ ...question, timeLimitSeconds })}
      />
      <PresetPicker
        label={t('Points')}
        value={question.points}
        presets={POINT_PRESETS}
        format={value => (value === 0 ? t('No points') : value.toLocaleString())}
        min={MIN_POINTS}
        max={MAX_POINTS}
        customLabel={t('Custom points')}
        testID="question-points"
        onChange={points => onChange({ ...question, points })}
      />

      <ImagePicker
        label={t('Question image')}
        url={question.imageUrl}
        busy={uploading}
        onPick={() => void pickImage()}
        onRemove={() => onChange({ ...question, imagePath: null, imageUrl: null })}
      />

      <Field
        label={t('Explanation')}
        hint={t('Shown after the reveal')}
        value={question.explanation}
        max={TEXT_LIMITS.explanation}
        multiline
        onChange={explanation => onChange({ ...question, explanation })}
      />
    </Card>
  );
}

function AnswerRow({
  index,
  text,
  correct,
  multiple,
  fixed,
  removable,
  onText,
  onCorrect,
  onRemove,
}: {
  index: number;
  text: string;
  correct: boolean;
  multiple: boolean;
  fixed: boolean;
  removable: boolean;
  onText: (text: string) => void;
  onCorrect: () => void;
  onRemove: () => void;
}) {
  const c = usePalette();
  const play = usePlay();
  const accent = play[ANSWER_ACCENTS[index % ANSWER_ACCENTS.length]];
  const letter = OPTION_LABELS[index];
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderRadius: radius.control,
        borderWidth: correct ? 2 : 1,
        borderColor: correct ? play.green : c.line,
        backgroundColor: c.surface,
        paddingLeft: 8,
        paddingRight: 4,
        minHeight: 56,
      }}
    >
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 8,
          backgroundColor: accent,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: play.onAccent, fontWeight: '700' }}>{letter}</Text>
      </View>
      <TextInput
        testID={`answer-${letter}`}
        accessibilityLabel={t('Answer {letter}', { letter })}
        value={text}
        editable={!fixed}
        maxLength={TEXT_LIMITS.answer}
        onChangeText={onText}
        placeholder={t('Answer {letter}', { letter })}
        placeholderTextColor={c.muted}
        style={{ flex: 1, color: c.text, fontSize: 16 * c.fontScale, paddingVertical: 10 }}
      />
      <Pressable
        accessibilityRole={multiple ? 'checkbox' : 'radio'}
        accessibilityState={{ checked: correct }}
        accessibilityLabel={t('Answer {letter} is correct', { letter })}
        testID={`answer-${letter}-correct`}
        onPress={onCorrect}
        hitSlop={6}
        style={{
          width: 44,
          height: 44,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: multiple ? 6 : 13,
            borderWidth: 2,
            borderColor: correct ? play.green : c.muted,
            backgroundColor: correct ? play.green : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {correct ? <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>✓</Text> : null}
        </View>
      </Pressable>
      {removable ? (
        <IconAction compact icon="trash" label={t('Remove answer {letter}', { letter })} onPress={onRemove} />
      ) : null}
    </View>
  );
}

function PresetPicker({
  label,
  value,
  presets,
  format,
  min,
  max,
  customLabel,
  testID,
  onChange,
}: {
  label: string;
  value: number;
  presets: readonly number[];
  format: (value: number) => string;
  min: number;
  max: number;
  customLabel: string;
  testID: string;
  onChange: (value: number) => void;
}) {
  const c = usePalette();
  const isPreset = presets.includes(value);
  const [custom, setCustom] = useState(!isPreset);
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    const next = Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <View style={styles.wrap}>
        {presets.map(preset => (
          <Chip
            key={preset}
            label={format(preset)}
            selected={!custom && value === preset}
            testID={`${testID}-${preset}`}
            onPress={() => {
              setCustom(false);
              onChange(preset);
            }}
          />
        ))}
        <Chip
          label={t('Custom')}
          selected={custom}
          testID={`${testID}-custom`}
          onPress={() => setCustom(true)}
        />
      </View>
      {custom ? (
        <View style={[styles.row, { gap: 8 }]}>
          <TextInput
            testID={`${testID}-input`}
            accessibilityLabel={customLabel}
            keyboardType="number-pad"
            value={draft}
            onChangeText={text => setDraft(text.replace(/[^0-9]/g, '').slice(0, 4))}
            onEndEditing={commit}
            onBlur={commit}
            style={{
              width: 110,
              backgroundColor: c.input,
              color: c.text,
              borderWidth: 1,
              borderColor: c.inputLine,
              borderRadius: radius.control,
              paddingHorizontal: 12,
              minHeight: 46,
              fontSize: 16 * c.fontScale,
            }}
          />
          <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
            {t('Between {min} and {max}', { min, max })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function Field({
  label,
  hint,
  value,
  max,
  multiline = false,
  placeholder,
  problem,
  testID,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  max: number;
  multiline?: boolean;
  placeholder?: string;
  problem?: PublishIssue;
  testID?: string;
  onChange: (value: string) => void;
}) {
  const c = usePalette();
  return (
    <View style={{ gap: 6 }}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Label>
          {label}
          {hint ? <Text style={{ color: c.muted }}>{`  ${hint}`}</Text> : null}
        </Label>
        {value.length > max * 0.8 ? (
          <Text style={{ color: value.length >= max ? c.danger : c.muted, fontSize: 12 }}>
            {value.length}/{max}
          </Text>
        ) : null}
      </View>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={problem ? translateIssue(problem, tr) : undefined}
        value={value}
        maxLength={max}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={c.muted}
        onChangeText={onChange}
        style={{
          backgroundColor: c.input,
          color: c.text,
          borderWidth: problem ? 2 : 1,
          borderColor: problem ? c.danger : c.inputLine,
          borderRadius: radius.control,
          paddingHorizontal: 14,
          paddingVertical: 12,
          fontSize: 16 * c.fontScale,
          minHeight: multiline ? 96 : 48,
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
      {problem ? (
        <Text style={{ color: c.danger, fontSize: 13 * c.fontScale }}>
          {translateIssue(problem, tr)}
        </Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Participant preview
// ---------------------------------------------------------------------------

/** What players will see for this question (without a timer running). */
function QuestionPreview({
  question,
  number,
  total,
  accent,
}: {
  question: EditorQuestion | null;
  number: number;
  total: number;
  accent: AccentColor;
}) {
  const play = usePlay();
  const { wide } = useLayout();
  if (!question)
    return (
      <Card>
        <Label muted>{t('Add a question to preview it.')}</Label>
      </Card>
    );
  return (
    <View
      testID="builder-preview-card"
      style={{ backgroundColor: play.stage, borderRadius: radius.panel, padding: 18, gap: 14 }}
    >
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={{ color: play.stageMuted, fontSize: 13 }}>
          {t('Question {number} of {total}', { number, total })}
        </Text>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: play.stageRaised,
            borderRadius: 14,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <QuizIcon name="clock" color={play.stageText} size={16} />
          <Text style={{ color: play.stageText, fontWeight: '700' }}>{question.timeLimitSeconds}s</Text>
        </View>
      </View>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: play[accent] }} />
      <Text style={{ color: play.stageText, fontSize: 22, fontWeight: '700', lineHeight: 29 }}>
        {question.prompt || t('Your question appears here')}
      </Text>
      {question.imageUrl ? (
        <Image
          source={{ uri: question.imageUrl }}
          style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.control }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {question.type === 'MULTIPLE_SELECT' ? (
        <Text style={{ color: play.stageMuted, fontSize: 14 }}>{t('Select all that apply')}</Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {question.options.map((option, i) => (
          <View
            key={option.key}
            style={{
              width: wide || question.options.length > 2 ? '48%' : '100%',
              flexGrow: 1,
              minHeight: 64,
              borderRadius: 14,
              backgroundColor: play[ANSWER_ACCENTS[i % ANSWER_ACCENTS.length]],
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 14,
            }}
          >
            <Text style={{ color: play.onAccent, fontWeight: '800', fontSize: 16 }}>{OPTION_LABELS[i]}</Text>
            <Text style={{ color: play.onAccent, fontSize: 16, flex: 1 }}>
              {option.text || t('Answer {letter}', { letter: OPTION_LABELS[i] })}
            </Text>
            {/* Only here, for whoever writes the quiz: players never see it. */}
            {option.isCorrect ? (
              <Text
                accessibilityLabel={t('Correct answer')}
                style={{ color: play.onAccent, fontWeight: '800', fontSize: 18 }}
              >
                ✓
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      <Text style={{ color: play.stageMuted, fontSize: 13 }}>
        {question.points
          ? t('Worth up to {points} points', { points: question.points })
          : t('No points')}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Reordering: drag a handle, or use Move up / Move down
// ---------------------------------------------------------------------------

const ROW_HEIGHT = 64;

/** Where a row dragged by dy points would land. */
export const dropIndex = (from: number, dy: number, count: number) =>
  Math.max(0, Math.min(count - 1, from + Math.round(dy / ROW_HEIGHT)));

function ReorderSheet({
  questions,
  onMove,
  onClose,
}: {
  questions: EditorQuestion[];
  onMove: (from: number, to: number) => void;
  onClose: () => void;
}) {
  const c = usePalette();
  // While a row is dragged the list itself stays put (moving native views
  // under a finger cancels the touch); the other rows slide out of the way,
  // and the order changes when the finger lifts.
  const [dragging, setDragging] = useState<{ from: number; to: number; dy: number } | null>(null);
  const offsetOf = (index: number) => {
    if (!dragging) return 0;
    const { from, to, dy } = dragging;
    if (index === from) return dy;
    if (index > from && index <= to) return -ROW_HEIGHT;
    if (index < from && index >= to) return ROW_HEIGHT;
    return 0;
  };
  return (
    <Modal animationType={c.reducedMotion ? 'none' : 'slide'} onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }}>
        <View
          style={[
            styles.row,
            { paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.line },
          ]}
        >
          <Text style={{ flex: 1, fontSize: 22, color: c.text }}>{t('Reorder questions')}</Text>
          <Button quiet onPress={onClose} testID="reorder-done">
            {t('Done')}
          </Button>
        </View>
        <ScrollView scrollEnabled={!dragging} contentContainerStyle={{ padding: 16, gap: 0 }}>
          <Label muted style={{ marginBottom: 10 }}>
            {t('Drag a question by its handle, or use the arrows.')}
          </Label>
          {questions.map((question, index) => (
            <DragRow
              key={question.key}
              question={question}
              index={index}
              count={questions.length}
              offset={offsetOf(index)}
              active={dragging?.from === index}
              onDrag={setDragging}
              onMove={onMove}
            />
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function DragRow({
  question,
  index,
  count,
  offset,
  active,
  onDrag,
  onMove,
}: {
  question: EditorQuestion;
  index: number;
  count: number;
  offset: number;
  active: boolean;
  onDrag: (drag: { from: number; to: number; dy: number } | null) => void;
  onMove: (from: number, to: number) => void;
}) {
  const c = usePalette();
  // The responder outlives renders: read the latest position through a ref.
  const latest = useRef({ index, count, onMove, onDrag });
  latest.current = { index, count, onMove, onDrag };
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const from = latest.current.index;
        latest.current.onDrag({ from, to: from, dy: 0 });
      },
      onPanResponderMove: (_, { dy }) => {
        const from = latest.current.index;
        latest.current.onDrag({ from, to: dropIndex(from, dy, latest.current.count), dy });
      },
      onPanResponderRelease: (_, { dy }) => {
        const from = latest.current.index;
        const to = dropIndex(from, dy, latest.current.count);
        latest.current.onDrag(null);
        if (to !== from) latest.current.onMove(from, to);
      },
      onPanResponderTerminate: () => latest.current.onDrag(null),
    }),
  ).current;

  const label = t('Question {number}', { number: index + 1 });
  return (
    <View
      testID={`reorder-row-${index + 1}`}
      accessible
      accessibilityLabel={`${label}: ${question.prompt || t(QUESTION_TYPE_LABELS[question.type])}`}
      accessibilityActions={[
        { name: 'moveUp', label: t('Move up') },
        { name: 'moveDown', label: t('Move down') },
      ]}
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'moveUp') onMove(index, index - 1);
        if (event.nativeEvent.actionName === 'moveDown') onMove(index, index + 1);
      }}
      style={{
        height: ROW_HEIGHT - 6,
        marginBottom: 6,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderRadius: radius.control,
        borderWidth: 1,
        borderColor: active ? c.primary : c.line,
        backgroundColor: active ? c.tint : c.surface,
        paddingHorizontal: 6,
        zIndex: active ? 2 : 0,
        elevation: active ? 6 : 0,
        transform: [{ translateY: offset }],
      }}
    >
      <View
        {...responder.panHandlers}
        testID={`reorder-handle-${index + 1}`}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <QuizIcon name="grip" color={c.muted} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontWeight: '600', fontSize: 14 * c.fontScale }}>{label}</Text>
        <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
          {question.prompt || t(QUESTION_TYPE_LABELS[question.type])}
        </Text>
      </View>
      <IconAction compact icon="up" label={t('Move up')} disabled={index === 0} onPress={() => onMove(index, index - 1)} />
      <IconAction compact icon="down" label={t('Move down')} disabled={index === count - 1} onPress={() => onMove(index, index + 1)} />
    </View>
  );
}

