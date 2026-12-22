import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
  type TextInput,
} from 'react-native';
import { ApiError, useClient } from '../client';
import {
  ACCENT_COLORS,
  MAX_QUESTIONS,
  SLIDE_FACTS,
  QUIZ_LANGUAGES,
  QUIZ_LANGUAGE_CODES,
  TEXT_LIMITS,
  blankQuiz,
  dropBlankOptions,
  duplicateQuestion,
  estimateQuizDurationSeconds,
  moveItem,
  newKey,
  newQuestion,
  publishIssues,
  quizAccent,
  toDraft,
  translateIssue,
  type AccentColor,
  type EditorQuestion,
  type EditorQuiz,
  type PublishIssue,
  leaderboardLast,
  readContent,
  takesAnswers,
  type SlideType,
  type QuizLanguage,
} from '../builder';
import { t } from '../i18n';
import type { GameCategories, GameQuizDetail } from '../types';
import {
  Busy,
  Button,
  Choice,
  ErrorBanner,
  Label,
  Sheet,
  notifyError,
  radius,
  styles,
  usePalette,
} from '../ui';
import { BottomSheet, Field, MediaBox, TopBar, tr, useImageUpload } from './builder-parts';
import { QuestionEditor } from './builder-question';
import { PreviewSheet, ReorderSheet, TypeSheet } from './builder-sheets';
import { SlideMini } from './slides';
import { QuizIcon } from './icons';
import { Chip, IconAction, SharingSheet, accentOf, categoryOptions, minutesLabel } from './library';
import { useLayout, usePlay } from './theme';

type Status = 'DRAFT' | 'PUBLISHED';
type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'error'; message: string };
type OpenSheet = 'settings' | 'sharing' | 'reorder' | 'preview' | 'add' | 'issues' | null;

const AUTOSAVE_MS = 2500;

/** What gets checked and saved: optional answers left blank are not part of it. */
const draftOf = (quiz: EditorQuiz) =>
  toDraft({ ...quiz, questions: quiz.questions.map(dropBlankOptions) });

/** The link to a slide's uploaded video, if it has one. */
function uploadedVideo(slide: GameQuizDetail['questions'][number], links: Record<string, string>) {
  const source = slide.type === 'VIDEO' ? readContent('VIDEO', slide.content).source : null;
  return source?.kind === 'upload' ? links[source.path] ?? null : null;
}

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
      description: q.description ?? '',
      content: q.content,
      videoUrl: uploadedVideo(q, quiz.images),
      explanation: q.explanation ?? '',
      imagePath: q.imagePath,
      imageUrl: q.imagePath ? quiz.images[q.imagePath] ?? null : null,
      timeLimitSeconds: q.timeLimitSeconds,
      points: q.points,
      options: q.options.map(o => ({
        key: newKey(),
        text: o.text,
        isCorrect: o.isCorrect ?? false,
        description: o.description ?? '',
        imagePath: o.imagePath,
        imageUrl: o.imagePath ? quiz.images[o.imagePath] ?? null : null,
      })),
    })),
  };
}

// ---------------------------------------------------------------------------
// The builder
// ---------------------------------------------------------------------------

/**
 * Create or edit a quiz, on two full screens: the quiz overview (cover, title,
 * look, status and the list of questions) and the question editor. Existing
 * quizzes save themselves as you go; leaving asks before dropping unsaved
 * changes.
 */
export function QuizBuilder({
  id,
  onClose,
  setBackGuard,
}: {
  id?: string;
  /** Leaves the builder (through the Back guard). */
  onClose: () => void;
  setBackGuard: (guard: ((proceed: () => void) => boolean) | null) => void;
}) {
  const { games, gameAction } = useClient();
  const c = usePalette();
  const [quizId, setQuizId] = useState<string | null>(id ?? null);
  const [quiz, setQuiz] = useState<EditorQuiz | null>(id ? null : blankQuiz());
  const [status, setStatus] = useState<Status>('DRAFT');
  const [categories, setCategories] = useState<GameCategories | null>(null);
  /** The question being edited; null shows the overview. */
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [dirty, setDirty] = useState(false);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const [showIssues, setShowIssues] = useState(false);
  // Whoever creates a quiz may always share it.
  const [canManage, setCanManage] = useState(!id);
  const [loadError, setLoadError] = useState('');
  const revision = useRef(0);
  const saving = useRef(false);
  const titleInput = useRef<React.ComponentRef<typeof TextInput>>(null);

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

  const issues = useMemo(() => (quiz ? publishIssues(draftOf(quiz)) : []), [quiz]);

  const update = useCallback((next: (current: EditorQuiz) => EditorQuiz) => {
    setQuiz(current => (current ? next(current) : current));
    setDirty(true);
    revision.current += 1;
  }, []);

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
          draftOf(quiz) as unknown as Record<string, unknown>,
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

  // Back goes from a question to the overview; leaving from there asks first
  // while changes are unsaved.
  useEffect(() => {
    if (selected !== null) {
      setBackGuard(() => {
        setSelected(null);
        return true;
      });
      return;
    }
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
  }, [dirty, issues.length, persist, selected, setBackGuard, status]);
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
    return (
      <View style={{ flex: 1 }}>
        <TopBar>
          <IconAction compact icon="close" label={t('Close')} onPress={onClose} />
        </TopBar>
        {loadError ? (
          <View style={styles.content}>
            <ErrorBanner message={loadError} retry={() => void load()} />
          </View>
        ) : (
          <Busy text={t('Loading…')} />
        )}
      </View>
    );

  const index = quiz.questions.findIndex(q => q.key === selected);
  const setQuestion = (key: string, change: (question: EditorQuestion) => EditorQuestion) =>
    update(current => ({
      ...current,
      questions: current.questions.map(q => (q.key === key ? change(q) : q)),
    }));
  const addQuestion = (type: SlideType) => {
    if (quiz.questions.length >= MAX_QUESTIONS) return;
    const last = quiz.questions.filter(q => takesAnswers(q.type)).pop();
    const next = newQuestion(type, quiz.meta.language, { timeLimitSeconds: last?.timeLimitSeconds });
    const at = index >= 0 ? index + 1 : quiz.questions.length;
    update(current => {
      const questions = [...current.questions];
      questions.splice(at, 0, next);
      return { ...current, questions: leaderboardLast(questions) };
    });
    setSelected(next.key);
  };
  const duplicate = (at: number) => {
    if (quiz.questions.length >= MAX_QUESTIONS) return;
    const copy = duplicateQuestion(quiz.questions[at]);
    update(current => {
      const questions = [...current.questions];
      questions.splice(at + 1, 0, copy);
      return { ...current, questions };
    });
    setSelected(copy.key);
  };
  const remove = (at: number) => {
    const { key } = quiz.questions[at];
    Alert.alert(
      t('Delete slide {number}?', { number: at + 1 }),
      t('Everything on it goes too.'),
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
            setSelected(neighbour?.key ?? null);
          },
        },
      ],
    );
  };
  const move = (from: number, to: number) =>
    update(current => ({ ...current, questions: leaderboardLast(moveItem(current.questions, from, to)) }));
  /** Goes to where a problem can be fixed, and points it out there. */
  const goTo = (issue: PublishIssue) => {
    setShowIssues(true);
    setSheet(null);
    if (issue.questionIndex !== null) setSelected(quiz.questions[issue.questionIndex]?.key ?? null);
    else if (issue.field === 'questions') setSheet('add');
    else titleInput.current?.focus();
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {index >= 0 ? (
        <QuestionEditor
          quiz={quiz}
          index={index}
          issues={issues}
          showIssues={showIssues}
          onChange={change => setQuestion(quiz.questions[index].key, change)}
          onDone={() => setSelected(null)}
          onSelect={setSelected}
          onAdd={addQuestion}
          onDuplicate={() => duplicate(index)}
          onDelete={() => remove(index)}
          onReorder={() => setSheet('reorder')}
          onPreview={() => setSheet('preview')}
        />
      ) : (
        <Overview
          quiz={quiz}
          isNew={!quizId}
          status={status}
          save={save}
          dirty={dirty}
          issues={issues}
          showIssues={showIssues}
          titleInput={titleInput}
          onMeta={meta => update(current => ({ ...current, meta: { ...current.meta, ...meta } }))}
          onClose={onClose}
          onSave={() => void persist(status === 'PUBLISHED' ? 'save' : 'draft')}
          onPublish={() => void publish()}
          onUnpublish={() => void persist('draft')}
          onFix={() => goTo(issues[0])}
          onSheet={setSheet}
          onOpen={setSelected}
          onMove={move}
        />
      )}
      {sheet === 'settings' ? (
        <SettingsSheet
          quiz={quiz}
          categories={categories}
          canShare={canManage}
          saved={!!quizId}
          onShare={() => setSheet('sharing')}
          onClose={() => setSheet(null)}
          onCategoryCreated={(name, cats) => {
            setCategories(cats);
            update(current => ({ ...current, meta: { ...current.meta, category: name } }));
          }}
          onChange={meta => update(current => ({ ...current, meta: { ...current.meta, ...meta } }))}
        />
      ) : null}
      {sheet === 'sharing' && quizId ? (
        <SharingSheet
          quizId={quizId}
          title={quiz.meta.title || t('Untitled quiz')}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'reorder' ? (
        <ReorderSheet questions={quiz.questions} onMove={move} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'preview' && quiz.questions.length ? (
        <PreviewSheet
          questions={quiz.questions}
          start={Math.max(0, index)}
          accent={quizAccent(quiz.meta.category, quiz.meta.accentColor)}
          quizTitle={quiz.meta.title}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'add' ? (
        <TypeSheet
          title={t('Add a slide')}
          testID="add"
          hasLeaderboard={quiz.questions.some(q => q.type === 'LEADERBOARD')}
          onPick={addQuestion}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'issues' ? (
        <BottomSheet title={t('Before you publish')} onClose={() => setSheet(null)}>
          <View>
            {issues.map((issue, i) => (
              <Pressable
                key={`${issue.questionIndex}-${issue.field}-${i}`}
                accessibilityRole="button"
                onPress={() => goTo(issue)}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={{ color: c.text, fontSize: 15 * c.fontScale }}>
                  • {translateIssue(issue, tr)}
                </Text>
              </Pressable>
            ))}
          </View>
        </BottomSheet>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Quiz overview
// ---------------------------------------------------------------------------

function Overview({
  quiz,
  isNew,
  status,
  save,
  dirty,
  issues,
  showIssues,
  titleInput,
  onMeta,
  onClose,
  onSave,
  onPublish,
  onUnpublish,
  onFix,
  onSheet,
  onOpen,
  onMove,
}: {
  quiz: EditorQuiz;
  isNew: boolean;
  status: Status;
  save: SaveState;
  dirty: boolean;
  issues: PublishIssue[];
  showIssues: boolean;
  titleInput: React.Ref<React.ComponentRef<typeof TextInput>>;
  onMeta: (meta: Partial<EditorQuiz['meta']>) => void;
  onClose: () => void;
  onSave: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onFix: () => void;
  onSheet: (sheet: OpenSheet) => void;
  onOpen: (key: string) => void;
  onMove: (from: number, to: number) => void;
}) {
  const c = usePalette();
  const play = usePlay();
  const { wide, gutter, height } = useLayout();
  const cover = useImageUpload(image =>
    onMeta({ coverImagePath: image.path, coverImageUrl: image.url }),
  );
  const { meta, questions } = quiz;
  const busy = save.kind === 'saving';
  const published = status === 'PUBLISHED';
  const flagged = new Set(issues.map(i => i.questionIndex));

  const about = (
    <>
      <MediaBox
        label={t('Cover image')}
        url={meta.coverImageUrl}
        busy={cover.busy}
        testID="builder-cover"
        // On a phone held sideways, leave room for the title below.
        style={height < 500 ? { height: 130 } : { width: '100%', aspectRatio: 16 / 9 }}
        onPick={cover.pick}
        onRemove={() => onMeta({ coverImagePath: null, coverImageUrl: null })}
      />
      <View style={[styles.row, { alignItems: 'flex-start' }]}>
        <View style={{ flex: 1 }}>
          <Field
            label={t('Title')}
            value={meta.title}
            max={TEXT_LIMITS.title}
            testID="builder-title"
            inputRef={titleInput}
            placeholder={t('Family trivia night')}
            problem={showIssues ? issues.find(i => i.field === 'title') : undefined}
            onChange={title => onMeta({ title })}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Quiz settings')}
          testID="builder-settings"
          onPress={() => onSheet('settings')}
          style={({ pressed }) => ({
            // Level with the field, below its label.
            marginTop: 23 * c.fontScale + 6,
            width: 48,
            height: 48,
            borderRadius: radius.control,
            borderWidth: 1,
            borderColor: c.inputLine,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? c.subtle : c.input,
          })}
        >
          <QuizIcon name="settings" color={c.text} size={22} />
        </Pressable>
      </View>
      <View style={{ gap: 6 }}>
        <Label>{t('Accent colour')}</Label>
        <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={t('Accent colour')}>
          <Swatch
            color={accentOf(play, meta.category)}
            label={t('Category colour')}
            selected={meta.accentColor === null}
            onPress={() => onMeta({ accentColor: null })}
            plain
          />
          {ACCENT_COLORS.map(color => (
            <Swatch
              key={color}
              color={play[color]}
              label={t('{color} accent', { color: t(color) })}
              selected={meta.accentColor === color}
              onPress={() => onMeta({ accentColor: color })}
            />
          ))}
        </View>
      </View>
      <View style={{ gap: 6 }}>
        <Label>{t('Status')}</Label>
        <View style={[styles.row, { flexWrap: 'wrap', justifyContent: 'space-between' }]}>
          <View
            style={{
              backgroundColor: published ? play.greenSoft : play.amberSoft,
              borderRadius: radius.chip,
              paddingHorizontal: 12,
              paddingVertical: 6,
            }}
          >
            <Text
              style={{
                color: published ? play.green : play.amber,
                fontSize: 14 * c.fontScale,
                fontWeight: '600',
              }}
            >
              {published ? t('Published') : t('Draft')}
            </Text>
          </View>
          {published ? (
            <Button secondary testID="builder-unpublish" disabled={busy} onPress={onUnpublish}>
              {t('Move to drafts')}
            </Button>
          ) : (
            <Button secondary testID="builder-publish" disabled={busy} onPress={onPublish}>
              {t('Publish')}
            </Button>
          )}
        </View>
      </View>
    </>
  );

  const list = (
    <View style={{ gap: 8 }}>
      <View style={[styles.row, { minHeight: 44 }]}>
        <Label style={{ flex: 1, fontWeight: '500' }}>
          {t('Questions ({count})', { count: questions.length })}
        </Label>
        {questions.length ? (
          <View style={[styles.row, { gap: 4 }]}>
            <QuizIcon name="clock" color={c.muted} size={16} />
            <Label muted style={{ fontSize: 14 * c.fontScale }}>
              {minutesLabel(estimateQuizDurationSeconds(questions))}
            </Label>
          </View>
        ) : null}
        {questions.length > 1 ? (
          <IconAction
            compact
            icon="grip"
            label={t('Reorder questions')}
            testID="builder-reorder"
            onPress={() => onSheet('reorder')}
          />
        ) : null}
      </View>
      {questions.map((question, i) => (
        <QuestionRow
          key={question.key}
          question={question}
          index={i}
          count={questions.length}
          warn={flagged.has(i)}
          onPress={() => onOpen(question.key)}
          onMove={onMove}
        />
      ))}
    </View>
  );
  const add = (
    <Button
      testID="builder-add"
      disabled={questions.length >= MAX_QUESTIONS}
      onPress={() => onSheet('add')}
    >
      {t('Add question')}
    </Button>
  );
  const pinned = {
    paddingHorizontal: gutter,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: c.line,
    backgroundColor: c.surface,
  };

  return (
    <View style={{ flex: 1 }}>
      <TopBar>
        <IconAction compact icon="close" label={t('Close')} testID="builder-close" onPress={onClose} />
        <View style={{ flex: 1 }}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={{ color: c.text, fontSize: 17 * c.fontScale, fontWeight: '500' }}
          >
            {isNew ? t('New quiz') : t('Edit quiz')}
          </Text>
          <SaveLine save={save} dirty={dirty} blocked={published && issues.length > 0} />
        </View>
        <Button testID="builder-save" disabled={busy} onPress={onSave}>
          {t('Save')}
        </Button>
      </TopBar>
      {issues.length ? (
        <IssuesBanner count={issues.length} onOpen={() => onSheet('issues')} onFix={onFix} />
      ) : null}
      {wide ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            style={{ flex: 1, borderRightWidth: 1, borderRightColor: c.line }}
            contentContainerStyle={{ padding: gutter, gap: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            {about}
          </ScrollView>
          <View style={{ flex: 1 }}>
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingHorizontal: gutter, paddingVertical: 10 }}
            >
              {list}
            </ScrollView>
            <View style={pinned}>{add}</View>
          </View>
        </View>
      ) : (
        <>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: gutter, gap: 16, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
          >
            {about}
            {list}
          </ScrollView>
          <View style={pinned}>{add}</View>
        </>
      )}
    </View>
  );
}

function SaveLine({
  save,
  dirty,
  blocked,
}: {
  save: SaveState;
  dirty: boolean;
  /** Published, but with problems: changes wait until they're fixed. */
  blocked: boolean;
}) {
  const c = usePalette();
  const failed = save.kind === 'error' && dirty;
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
  return text ? (
    <Text
      testID="builder-save-state"
      accessibilityLiveRegion="polite"
      numberOfLines={2}
      style={{ color: failed ? c.danger : c.muted, fontSize: 13 * c.fontScale }}
    >
      {text}
    </Text>
  ) : null;
}

/** What is left before publishing: tap the text for the list, or go straight to the first. */
function IssuesBanner({
  count,
  onOpen,
  onFix,
}: {
  count: number;
  onOpen: () => void;
  onFix: () => void;
}) {
  const c = usePalette();
  const play = usePlay();
  return (
    <View
      style={[
        styles.row,
        {
          paddingLeft: 16,
          paddingRight: 12,
          paddingVertical: 4,
          backgroundColor: play.amberSoft,
          borderBottomWidth: 1,
          borderBottomColor: play.amber,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        testID="builder-issues"
        onPress={onOpen}
        style={[styles.row, { flex: 1, minHeight: 44 }]}
      >
        <QuizIcon name="alert" color={play.amber} />
        <Text style={{ flex: 1, color: c.text, fontSize: 14 * c.fontScale, fontWeight: '500' }}>
          {count === 1
            ? t('1 thing to fix before publishing')
            : t('{count} things to fix before publishing', { count })}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        testID="builder-fix"
        onPress={onFix}
        style={({ pressed }) => ({
          minHeight: 44,
          minWidth: 64,
          paddingHorizontal: 14,
          borderRadius: radius.control,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.surface,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Text style={{ color: c.text, fontSize: 14 * c.fontScale, fontWeight: '600' }}>{t('Fix')}</Text>
      </Pressable>
    </View>
  );
}

/** A question in the overview's list. */
function QuestionRow({
  question,
  index,
  count,
  warn,
  onPress,
  onMove,
}: {
  question: EditorQuestion;
  index: number;
  count: number;
  warn: boolean;
  onPress: () => void;
  onMove: (from: number, to: number) => void;
}) {
  const c = usePalette();
  const play = usePlay();
  const type = t(SLIDE_FACTS[question.type].label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        t('Slide {number}', { number: index + 1 }),
        type,
        question.prompt,
        warn ? t('Needs attention') : '',
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityActions={[
        ...(index > 0 ? [{ name: 'moveUp', label: t('Move up') }] : []),
        ...(index < count - 1 ? [{ name: 'moveDown', label: t('Move down') }] : []),
      ]}
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'moveUp') onMove(index, index - 1);
        if (event.nativeEvent.actionName === 'moveDown') onMove(index, index + 1);
      }}
      testID={`overview-question-${index + 1}`}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 72,
        flexDirection: 'row',
        borderRadius: radius.control,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
        overflow: 'hidden',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{ width: 100, alignItems: 'center', justifyContent: 'center', backgroundColor: c.subtle }}
      >
        {question.imageUrl ? (
          <Image
            source={{ uri: question.imageUrl }}
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
        ) : (
          <SlideMini type={question.type} width={92} />
        )}
      </View>
      <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 2 }}>
        <Text style={{ color: c.muted, fontSize: 13 * c.fontScale, fontWeight: '500' }}>
          {`${index + 1} · ${type}`}
        </Text>
        <Text
          numberOfLines={2}
          style={{ color: question.prompt ? c.text : c.muted, fontSize: 15 * c.fontScale, fontWeight: '500' }}
        >
          {question.prompt || (takesAnswers(question.type) ? t('No question text yet') : t('No title'))}
        </Text>
      </View>
      {warn ? (
        <View style={{ padding: 10 }}>
          <QuizIcon name="alert" color={play.amber} />
        </View>
      ) : null}
    </Pressable>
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

// ---------------------------------------------------------------------------
// Quiz settings
// ---------------------------------------------------------------------------

/** What the overview leaves out: description, category, language and sharing. */
function SettingsSheet({
  quiz,
  categories,
  canShare,
  saved,
  onChange,
  onCategoryCreated,
  onShare,
  onClose,
}: {
  quiz: EditorQuiz;
  categories: GameCategories | null;
  canShare: boolean;
  /** Sharing rules belong to a quiz the server already has. */
  saved: boolean;
  onChange: (meta: Partial<EditorQuiz['meta']>) => void;
  onCategoryCreated: (name: string, categories: GameCategories) => void;
  onShare: () => void;
  onClose: () => void;
}) {
  const { games, gameAction } = useClient();
  const [newCategory, setNewCategory] = useState<string | null>(null);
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

  return (
    <Sheet title={t('Quiz settings')} onClose={onClose}>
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
      {canShare ? (
        <View style={{ gap: 6 }}>
          <Label>{t('Sharing & permissions')}</Label>
          {saved ? (
            <Button secondary testID="builder-sharing" onPress={onShare}>
              {t('Choose who can use it')}
            </Button>
          ) : (
            <Label muted style={{ fontSize: 13 }}>
              {t('Save the quiz first, then choose who can use it.')}
            </Label>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}
