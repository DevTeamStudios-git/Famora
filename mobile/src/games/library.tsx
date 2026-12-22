import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useClient } from '../client';
import {
  OPTION_LABELS,
  SLIDE_FACTS,
  isChoice,
  isScored,
  takesAnswers,
  categoryLabel,
  quizAccent,
  tKey,
} from '../builder';
import { t } from '../i18n';
import type {
  GameCategories,
  GameQuiz,
  GameQuizDetail,
  QuizScope,
  QuizSharing,
  QuizSharingAction,
  QuizSharingRules,
  Route,
} from '../types';
import {
  Busy,
  Button,
  Card,
  Empty,
  ErrorBanner,
  Label,
  Sheet,
  notifyError,
  radius,
  styles,
  usePalette,
} from '../ui';
import { QuizIcon, type QuizIconName } from './icons';
import { QuizoraMark } from './parts';
import { ANSWER_ACCENTS, useLayout, usePlay, type PlayPalette } from './theme';

type Navigate = (route: Route) => void;

// ---------------------------------------------------------------------------
// Small shared controls (also used by the builder)
// ---------------------------------------------------------------------------

/** A selectable pill: filters, presets, segmented choices. */
export function Chip({
  label,
  selected = false,
  onPress,
  testID,
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const c = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        minHeight: 38,
        paddingHorizontal: 14,
        borderRadius: 19,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: selected ? c.primary : c.line,
        backgroundColor: selected ? c.tint : c.surface,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text
        style={{
          color: selected ? c.primary : c.text,
          fontSize: 14 * c.fontScale,
          fontWeight: selected ? '600' : '400',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A labelled action with an icon, for quiz pages and the builder. */
export function IconAction({
  icon,
  label,
  onPress,
  danger = false,
  disabled = false,
  compact = false,
  testID,
}: {
  icon: QuizIconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Icon only (the label stays as the accessible name). */
  compact?: boolean;
  testID?: string;
}) {
  const c = usePalette();
  const color = danger ? c.danger : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        minHeight: 44,
        minWidth: 44,
        paddingHorizontal: compact ? 0 : 14,
        borderRadius: radius.control,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        borderWidth: compact ? 0 : 1,
        borderColor: c.line,
        backgroundColor: pressed ? c.subtle : compact ? 'transparent' : c.surface,
        opacity: disabled ? 0.4 : 1,
      })}
    >
      <QuizIcon name={icon} color={color} size={compact ? 20 : 18} />
      {compact ? null : (
        <Text style={{ color, fontSize: 14 * c.fontScale }}>{label}</Text>
      )}
    </Pressable>
  );
}

/** The quiz's accent colour, or its category's. */
export const accentOf = (
  play: PlayPalette,
  category: string,
  accent?: string | null,
): string => play[quizAccent(category, accent)];

export const minutesLabel = (seconds: number) =>
  t('~{minutes} min', { minutes: Math.max(1, Math.round(seconds / 60)) });

const countLabel = (count: number, one: string, many: string) =>
  t(count === 1 ? one : many, { count });

/** Every category a quiz can use: built-in ones, then the family's own. */
export function categoryOptions(categories: GameCategories | null) {
  return [
    ...(categories?.builtIn ?? []).map(c => ({ value: c.key, label: t(c.label) })),
    ...(categories?.custom ?? []).map(c => ({ value: c.name, label: c.name })),
  ];
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

type Scope = 'all' | 'mine' | 'drafts';

/** Every quiz the family can see: search, filter, open, host or create. */
export function QuizLibrary({ navigate }: { navigate: Navigate }) {
  const { games, gameAction, session } = useClient();
  const c = usePalette();
  const { wide } = useLayout();
  const canCreate = !!session?.permissions.includes('games.create');
  const [items, setItems] = useState<GameQuiz[] | null>(null);
  const [categories, setCategories] = useState<GameCategories | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [library, cats] = await Promise.all([
        games.library({ search, category }),
        categories ? Promise.resolve(categories) : games.categories(),
      ]);
      setItems(library.items);
      setCategories(cats);
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, category]);
  // Search as you type, after a short pause.
  useEffect(() => {
    const timer = setTimeout(() => void load(), search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  // A custom category can be removed by whoever made it (or a moderator).
  const removable = categories?.custom.find(
    entry => entry.name === category && entry.canDelete,
  );
  const removeCategory = () => {
    if (!removable) return;
    Alert.alert(
      t('Remove category {label}?', { label: removable.name }),
      t('Quizzes in it keep the name.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Remove'),
          style: 'destructive',
          onPress: () =>
            void (async () => {
              try {
                await gameAction('game-category-delete', removable.id);
                setCategories(await games.categories());
                setCategory('');
              } catch (problem) {
                notifyError(problem);
              }
            })(),
        },
      ],
    );
  };

  const shown = useMemo(
    () =>
      (items ?? []).filter(quiz =>
        scope === 'mine'
          ? quiz.isMine
          : scope === 'drafts'
          ? quiz.status === 'DRAFT'
          : true,
      ),
    [items, scope],
  );

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={loading && !!items}
          onRefresh={() => void load()}
          tintColor={c.primary}
        />
      }
    >
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <View style={{ gap: 4, flexShrink: 1 }}>
          <QuizoraMark />
          <Label large>{t('Quiz library')}</Label>
        </View>
        {canCreate ? (
          <Button
            testID="library-create"
            onPress={() => navigate({ name: 'game-quiz-edit' })}
          >
            {t('Create quiz')}
          </Button>
        ) : null}
      </View>
      <TextInput
        testID="library-search"
        accessibilityLabel={t('Search quizzes')}
        placeholder={t('Search quizzes')}
        placeholderTextColor={c.muted}
        value={search}
        onChangeText={setSearch}
        returnKeyType="search"
        style={{
          backgroundColor: c.input,
          color: c.text,
          borderWidth: 1,
          borderColor: c.inputLine,
          borderRadius: radius.control,
          paddingHorizontal: 14,
          minHeight: 48,
          fontSize: 16 * c.fontScale,
        }}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingRight: 8 }}
        accessibilityLabel={t('Filter by category')}
      >
        <Chip label={t('All')} selected={!category} onPress={() => setCategory('')} />
        {categoryOptions(categories).map(option => (
          <Chip
            key={option.value}
            label={option.label}
            selected={category === option.value}
            onPress={() => setCategory(category === option.value ? '' : option.value)}
          />
        ))}
      </ScrollView>
      {canCreate && removable ? (
        <View style={{ alignItems: 'flex-start' }}>
          <IconAction
            icon="trash"
            danger
            label={t('Remove category {label}', { label: removable.name })}
            testID="library-remove-category"
            onPress={removeCategory}
          />
        </View>
      ) : null}
      {canCreate ? (
        <View style={styles.wrap}>
          {(
            [
              ['all', tKey('Every quiz')],
              ['mine', tKey('My quizzes')],
              ['drafts', tKey('Drafts')],
            ] as const
          ).map(([value, label]) => (
            <Chip
              key={value}
              label={t(label)}
              selected={scope === value}
              onPress={() => setScope(value)}
            />
          ))}
        </View>
      ) : null}
      <ErrorBanner message={error} retry={() => void load()} />
      {items === null && loading ? <Busy text={t('Loading…')} /> : null}
      {items !== null && !shown.length ? (
        <Empty
          title={t('No quizzes yet')}
          body={
            search || category || scope !== 'all'
              ? t('Nothing matches. Try another search or category.')
              : canCreate
              ? t('Create the first quiz for your family.')
              : t('Quizzes your family publishes will appear here.')
          }
        />
      ) : null}
      <View
        style={
          wide
            ? { flexDirection: 'row', flexWrap: 'wrap', gap: 14 }
            : { gap: 12 }
        }
      >
        {shown.map(quiz => (
          <View key={quiz.id} style={wide ? { width: '48.5%' } : undefined}>
            <QuizCard
              quiz={quiz}
              onPress={() => navigate({ name: 'game-quiz', id: quiz.id })}
            />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function QuizCard({ quiz, onPress }: { quiz: GameQuiz; onPress: () => void }) {
  const c = usePalette();
  const play = usePlay();
  const accent = accentOf(play, quiz.category, quiz.accentColor);
  const played = quiz.completedSessions ?? 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={quiz.title || t('Untitled quiz')}
      testID={`quiz-${quiz.id}`}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: c.surface,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: c.line,
        overflow: 'hidden',
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View style={{ height: 6, backgroundColor: accent }} />
      <View style={{ padding: 16, gap: 8 }}>
        <View style={[styles.row, { alignItems: 'flex-start' }]}>
          <Text
            style={{
              flex: 1,
              color: c.text,
              fontSize: 18 * c.fontScale,
              fontWeight: '600',
            }}
            numberOfLines={2}
          >
            {quiz.title || t('Untitled quiz')}
          </Text>
          {quiz.status === 'DRAFT' ? <StatusChip label={t('Draft')} /> : null}
        </View>
        {quiz.description ? (
          <Label muted style={{ fontSize: 14 }}>
            {quiz.description}
          </Label>
        ) : null}
        <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
          {[
            t(quiz.categoryLabel),
            countLabel(quiz.questionCount, tKey('{count} question'), tKey('{count} questions')),
            minutesLabel(quiz.estimatedSeconds),
          ].join(' · ')}
        </Text>
        <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
          {[
            quiz.isMine ? t('You') : quiz.creatorName ?? '',
            played
              ? countLabel(played, tKey('{count} game'), tKey('{count} games'))
              : t('Not played yet'),
            quiz.lastPlayedAt
              ? t('Played {day}', {
                  day: new Date(quiz.lastPlayedAt).toLocaleDateString(),
                })
              : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

function StatusChip({ label }: { label: string }) {
  const play = usePlay();
  return (
    <View
      style={{
        backgroundColor: play.amberSoft,
        borderRadius: 10,
        paddingHorizontal: 9,
        paddingVertical: 3,
      }}
    >
      <Text style={{ color: play.amber, fontSize: 12, fontWeight: '600' }}>
        {label}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// A quiz's page
// ---------------------------------------------------------------------------

/** A quiz: details, questions (when shared), and what you may do with it. */
export function QuizPage({
  id,
  navigate,
  replace,
  back,
}: {
  id: string;
  navigate: Navigate;
  replace: Navigate;
  back: () => void;
}) {
  const { games, gameAction } = useClient();
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const [quiz, setQuiz] = useState<GameQuizDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [sharing, setSharing] = useState(false);

  const load = useCallback(async () => {
    try {
      setQuiz(await games.quiz(id));
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, operation: () => Promise<void>) => {
    setBusy(key);
    try {
      await operation();
    } catch (problem) {
      notifyError(problem);
    } finally {
      setBusy('');
    }
  };
  if (!quiz)
    return error ? (
      <View style={styles.content}>
        <ErrorBanner message={error} retry={() => void load()} />
      </View>
    ) : (
      <Busy text={t('Loading…')} />
    );

  const title = quiz.title || t('Untitled quiz');
  const host = () =>
    run('host', async () => {
      const created = await gameAction<{ sessionId: string }>(
        'game-session-create',
        undefined,
        { quizId: quiz.id },
      );
      navigate({ name: 'game', id: created.sessionId });
    });
  const duplicate = () =>
    run('duplicate', async () => {
      const copy = await gameAction<{ id: string }>('game-quiz-duplicate', quiz.id);
      Alert.alert(t('Copied to your drafts.'));
      replace({ name: 'game-quiz', id: copy.id });
    });
  const publish = (published: boolean) =>
    run('publish', async () => {
      await gameAction('game-quiz-publish', quiz.id, { published });
      await load();
    });
  const remove = () =>
    Alert.alert(
      t('Delete “{title}”?', { title }),
      t(
        "The quiz leaves the library. Results of games already played stay in your family's history.",
      ),
      [
        { text: t('Keep quiz'), style: 'cancel' },
        {
          text: t('Delete quiz'),
          style: 'destructive',
          onPress: () =>
            void run('delete', async () => {
              await gameAction('game-quiz-delete', quiz.id);
              back();
            }),
        },
      ],
    );

  const cover = quiz.coverImagePath ? quiz.images[quiz.coverImagePath] : null;
  const hero = (
    <View
      style={{
        backgroundColor: play.stage,
        borderRadius: radius.panel,
        overflow: 'hidden',
      }}
    >
      {cover ? (
        <Image
          source={{ uri: cover }}
          style={{ width: '100%', aspectRatio: 16 / 7 }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View style={{ height: 8, backgroundColor: accentOf(play, quiz.category, quiz.accentColor) }} />
      )}
      <View style={{ padding: 20, gap: 8 }}>
        <View style={styles.row}>
          <QuizoraMark size={20} />
          {quiz.status === 'DRAFT' ? <StatusChip label={t('Draft')} /> : null}
        </View>
        <Text
          accessibilityRole="header"
          style={{ color: play.stageText, fontSize: 26, fontWeight: '700' }}
        >
          {title}
        </Text>
        {quiz.description ? (
          <Text style={{ color: play.stageMuted, fontSize: 15, lineHeight: 21 }}>
            {quiz.description}
          </Text>
        ) : null}
        <Text style={{ color: play.stageMuted, fontSize: 13 }}>
          {[
            t(quiz.categoryLabel),
            countLabel(quiz.questionCount, tKey('{count} question'), tKey('{count} questions')),
            minutesLabel(quiz.estimatedSeconds),
            quiz.isMine ? t('You') : quiz.creatorName,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
    </View>
  );

  const actions = (
    <Card>
      {quiz.canHost && quiz.status === 'PUBLISHED' ? (
        <Button testID="quiz-host" onPress={() => void host()} disabled={!!busy}
          style={{ backgroundColor: play.coral }}>
          {busy === 'host' ? t('Opening the waiting room…') : t('Host a game')}
        </Button>
      ) : null}
      {quiz.status === 'DRAFT' && quiz.canEdit ? (
        <Label muted>
          {t('Drafts are visible only to you and anyone you let edit it. Publish it to host a game.')}
        </Label>
      ) : null}
      <View style={styles.wrap}>
        {quiz.canEdit ? (
          <IconAction
            icon="pencil"
            label={t('Edit')}
            testID="quiz-edit"
            onPress={() => navigate({ name: 'game-quiz-edit', id: quiz.id })}
          />
        ) : null}
        {quiz.canEdit && quiz.status === 'DRAFT' ? (
          <IconAction
            icon="star"
            label={t('Publish')}
            testID="quiz-publish"
            disabled={!!busy}
            onPress={() => void publish(true)}
          />
        ) : null}
        {quiz.canEdit && quiz.status === 'PUBLISHED' ? (
          <IconAction
            icon="down"
            label={t('Move to drafts')}
            disabled={!!busy}
            onPress={() => void publish(false)}
          />
        ) : null}
        {quiz.canDuplicate ? (
          <IconAction
            icon="copy"
            label={t('Duplicate')}
            testID="quiz-duplicate"
            disabled={!!busy}
            onPress={() => void duplicate()}
          />
        ) : null}
        {quiz.canManage ? (
          <IconAction
            icon="share"
            label={t('Sharing & permissions')}
            testID="quiz-sharing"
            onPress={() => setSharing(true)}
          />
        ) : null}
        {quiz.canDelete ? (
          <IconAction
            icon="trash"
            label={t('Delete')}
            danger
            disabled={!!busy}
            onPress={remove}
          />
        ) : null}
      </View>
    </Card>
  );

  const questions = (
    <Card>
      <Label style={styles.sectionTitle}>{t('Questions')}</Label>
      {!quiz.canPreview ? (
        <Label muted>
          {t('{name} keeps the questions private until you play.', {
            name: quiz.creatorName ?? '',
          })}
        </Label>
      ) : null}
      {quiz.questions.map((question, index) => {
        const image = question.imagePath ? quiz.images[question.imagePath] : null;
        return (
          <View
            key={question.id}
            style={{
              gap: 8,
              paddingVertical: 10,
              borderTopWidth: index ? 1 : 0,
              borderTopColor: c.line,
            }}
          >
            <Text style={{ color: c.muted, fontSize: 13 * c.fontScale }}>
              {[
                t('Slide {number}', { number: index + 1 }),
                t(SLIDE_FACTS[question.type].label),
                takesAnswers(question.type) ? `${question.timeLimitSeconds}s` : '',
                isScored(question.type)
                  ? question.points
                    ? t('{points} points', { points: question.points })
                    : t('No points')
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {question.prompt ? (
              <Text style={{ color: c.text, fontSize: 16 * c.fontScale, fontWeight: '500' }}>
                {question.prompt}
              </Text>
            ) : null}
            {image ? (
              <Image
                source={{ uri: image }}
                style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.control }}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
            ) : null}
            <View style={{ gap: 6 }}>
              {question.options.map((option, i) => {
                const accent = play[ANSWER_ACCENTS[i % ANSWER_ACCENTS.length]];
                return (
                  <View key={option.id} style={[styles.row, { gap: 10 }]}>
                    <View
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 7,
                        backgroundColor: accent,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ color: play.onAccent, fontWeight: '700', fontSize: 13 }}>
                        {question.type === 'PUZZLE' && quiz.includesAnswers ? i + 1 : OPTION_LABELS[i]}
                      </Text>
                    </View>
                    <Text style={{ flex: 1, color: c.text, fontSize: 15 * c.fontScale }}>
                      {option.text}
                    </Text>
                    {quiz.includesAnswers && isChoice(question.type) && option.isCorrect ? (
                      <Text
                        accessibilityLabel={t('Correct answer')}
                        style={{ color: play.green, fontWeight: '700' }}
                      >
                        ✓
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
            {quiz.includesAnswers && question.explanation ? (
              <Label muted style={{ fontSize: 14 }}>
                {question.explanation}
              </Label>
            ) : null}
          </View>
        );
      })}
    </Card>
  );

  return (
    <>
      <ScrollView contentContainerStyle={styles.content}>
        <ErrorBanner message={error} retry={() => void load()} />
        {hero}
        {wide ? (
          <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
            <View style={{ flex: 3 }}>{questions}</View>
            <View style={{ flex: 2 }}>{actions}</View>
          </View>
        ) : (
          <>
            {actions}
            {questions}
          </>
        )}
      </ScrollView>
      {sharing ? (
        <SharingSheet quizId={quiz.id} title={title} onClose={() => setSharing(false)} />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Sharing & permissions
// ---------------------------------------------------------------------------

const SHARING_ACTIONS: { action: QuizSharingAction; label: string; hint: string }[] = [
  { action: 'VIEW', label: tKey('See it'), hint: tKey('Find it in the library and open its page.') },
  { action: 'PREVIEW', label: tKey('Preview questions'), hint: tKey('Read the questions, without the answers.') },
  { action: 'HOST', label: tKey('Host games'), hint: tKey('Start live games with this quiz.') },
  { action: 'DUPLICATE', label: tKey('Make a copy'), hint: tKey('Copy it into their own quizzes, answers included.') },
  { action: 'EDIT', label: tKey('Edit'), hint: tKey('Change questions, answers and details.') },
  { action: 'MANAGE', label: tKey('Manage sharing'), hint: tKey('Change who can do what.') },
];
const SCOPES: { scope: QuizScope; label: string }[] = [
  { scope: 'EVERYONE', label: tKey('Everyone') },
  { scope: 'OWNER', label: tKey('Only the owner') },
  { scope: 'CUSTOM', label: tKey('Custom') },
];

/** Who may see, preview, host, copy, edit and share a quiz. */
export function SharingSheet({
  quizId,
  title,
  onClose,
}: {
  quizId: string;
  title: string;
  onClose: () => void;
}) {
  const { games, gameAction } = useClient();
  const c = usePalette();
  const [data, setData] = useState<QuizSharing | null>(null);
  const [rules, setRules] = useState<QuizSharingRules | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    games
      .sharing(quizId)
      .then(result => {
        if (!live) return;
        setData(result);
        setRules(result.rules);
      })
      .catch(problem => live && setError(problem instanceof Error ? problem.message : String(problem)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizId]);

  const setRule = (action: QuizSharingAction, next: Partial<QuizSharingRules[QuizSharingAction]>) =>
    setRules(prev => (prev ? { ...prev, [action]: { ...prev[action], ...next } } : prev));
  const toggleMember = (action: QuizSharingAction, memberId: string) =>
    setRules(prev => {
      if (!prev) return prev;
      const ids = prev[action].memberIds;
      return {
        ...prev,
        [action]: {
          ...prev[action],
          memberIds: ids.includes(memberId) ? ids.filter(id => id !== memberId) : [...ids, memberId],
        },
      };
    });
  const save = async () => {
    if (!rules) return;
    setSaving(true);
    try {
      await gameAction('game-quiz-sharing-save', quizId, { rules });
      Alert.alert(t('Sharing updated.'));
      onClose();
    } catch (problem) {
      notifyError(problem);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title={t('Sharing & permissions')} onClose={onClose}>
      <Label muted>
        {data ? `${t('{name} owns “{title}”.', { name: data.ownerName, title })} ` : ''}
        {t('Choose what other family members can do with it. Deleting always stays with the owner.')}
      </Label>
      <ErrorBanner message={error} />
      {!rules && !error ? <Busy text={t('Loading…')} /> : null}
      {rules && data
        ? SHARING_ACTIONS.map(({ action, label, hint }) => (
            <Card key={action}>
              <View style={{ gap: 2 }}>
                <Label style={{ fontWeight: '600' }}>{t(label)}</Label>
                <Label muted style={{ fontSize: 14 }}>
                  {t(hint)}
                </Label>
              </View>
              <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={t(label)}>
                {SCOPES.map(({ scope, label: scopeLabel }) => (
                  <Chip
                    key={scope}
                    label={t(scopeLabel)}
                    selected={rules[action].scope === scope}
                    testID={`sharing-${action}-${scope}`}
                    onPress={() => setRule(action, { scope })}
                  />
                ))}
              </View>
              {rules[action].scope === 'CUSTOM' ? (
                <View style={{ gap: 8 }}>
                  {data.members.length ? (
                    <View style={styles.wrap}>
                      {data.members.map(member => (
                        <Chip
                          key={member.id}
                          label={member.name}
                          selected={rules[action].memberIds.includes(member.id)}
                          onPress={() => toggleMember(action, member.id)}
                        />
                      ))}
                    </View>
                  ) : (
                    <Label muted>{t('No other active family members yet.')}</Label>
                  )}
                  {!rules[action].memberIds.length ? (
                    <Text style={{ color: c.muted, fontSize: 13 }}>
                      {t('Nobody picked yet, so only the owner can.')}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </Card>
          ))
        : null}
      {rules ? (
        <Button testID="sharing-save" onPress={() => void save()} disabled={saving}>
          {saving ? t('Saving…') : t('Save sharing')}
        </Button>
      ) : null}
    </Sheet>
  );
}

/** A category's label in the reader's language. */
export const categoryText = (key: string) => t(categoryLabel(key));
