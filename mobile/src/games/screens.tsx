import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { ApiError, useClient } from '../client';
import { parseAvatar, randomAvatar, tKey, type AvatarConfig } from '../avatar';
import { t } from '../i18n';
import type { GameQuiz, Route } from '../types';
import {
  Busy,
  Button,
  Card,
  ErrorBanner,
  Icon,
  Label,
  Row,
  notifyError,
  styles,
  usePalette,
} from '../ui';
import { AvatarEditor } from './AvatarEditor';
import { CODE_LENGTH, CodeBoxes, LobbyLocked, PlayerBadge, QuizoraMark } from './parts';
import { useLayout, usePlay } from './theme';
import type { ActiveGame, CodeCheck, RecentGame } from './types';

type Navigate = (route: Route) => void;

const STATUS_ERRORS: Partial<Record<CodeCheck['status'], string>> = {
  not_found: tKey(
    'No open game uses that code in your family. Check the code and try again.',
  ),
  started: tKey('This game has already started.'),
  finished: tKey('This game has already finished.'),
  full: tKey('This game is full.'),
};

// ---------------------------------------------------------------------------
// Playroom home
// ---------------------------------------------------------------------------

/** Join, continue, host a published quiz, or look back at recent games. */
export function GamesHome({
  navigate,
  replace,
}: {
  navigate: Navigate;
  replace: Navigate;
}) {
  const { games, gameAction, session } = useClient();
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const can = (key: string) => !!session?.permissions.includes(key);
  const [library, setLibrary] = useState<GameQuiz[]>([]);
  const [active, setActive] = useState<ActiveGame[]>([]);
  const [recent, setRecent] = useState<RecentGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [lib, rec] = await Promise.all([
        can('games.host') ? games.library() : Promise.resolve({ items: [] }),
        games.recent(),
      ]);
      setLibrary(
        lib.items.filter(quiz => quiz.canHost && quiz.status === 'PUBLISHED'),
      );
      setActive(rec.active as ActiveGame[]);
      setRecent(rec.items as RecentGame[]);
      setError(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const host = async (quiz: GameQuiz) => {
    setStarting(quiz.id);
    try {
      const created = await gameAction<{ sessionId: string }>(
        'game-session-create',
        undefined,
        { quizId: quiz.id },
      );
      replace({ name: 'game', id: created.sessionId });
    } catch (problem) {
      notifyError(problem);
    } finally {
      setStarting(null);
    }
  };

  const joinCard = (
    <View
      style={{
        backgroundColor: play.stage,
        borderRadius: 24,
        padding: 22,
        gap: 12,
      }}
    >
      <Text style={{ color: play.stageText, fontSize: 24, fontWeight: '600' }}>
        {t('Join a game')}
      </Text>
      <Text style={{ color: play.stageMuted, fontSize: 15, lineHeight: 21 }}>
        {t('Enter the six characters shown on the host’s screen.')}
      </Text>
      <Button
        testID="games-join"
        onPress={() => navigate({ name: 'game-join' })}
        style={{ backgroundColor: play.coral }}
      >
        {t('Join game')}
      </Button>
    </View>
  );
  const continuing = active.length ? (
    <Card>
      <Label style={styles.sectionTitle}>{t('Continue playing')}</Label>
      {active.map(game => (
        <Row
          key={game.sessionId}
          title={game.quizTitle}
          body={game.role === 'HOST' ? t('You are hosting') : t('You are playing')}
          onPress={() => navigate({ name: 'game', id: game.sessionId })}
        />
      ))}
    </Card>
  ) : null;
  const quizzes = (
    <Card>
      <Label style={styles.sectionTitle}>{t('Quizzes')}</Label>
      <Label muted>
        {t('Browse your family’s quizzes, or build a new one.')}
      </Label>
      <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
        <Button
          secondary
          testID="games-library"
          style={{ flexGrow: 1 }}
          onPress={() => navigate({ name: 'game-library' })}
        >
          {t('Quiz library')}
        </Button>
        {can('games.create') ? (
          <Button
            testID="games-create"
            style={{ flexGrow: 1 }}
            onPress={() => navigate({ name: 'game-quiz-edit' })}
          >
            {t('Create quiz')}
          </Button>
        ) : null}
      </View>
    </Card>
  );
  const hosting = can('games.host') ? (
    <Card>
      <Label style={styles.sectionTitle}>{t('Host a quiz')}</Label>
      {library.map(quiz => (
        <Row
          key={quiz.id}
          title={quiz.title}
          body={
            starting === quiz.id
              ? t('Opening the waiting room…')
              : t('{count} questions', { count: quiz.questionCount })
          }
          onPress={() => void host(quiz)}
        />
      ))}
      {!library.length && !loading ? (
        <Label muted>{t('Publish a quiz to host it here.')}</Label>
      ) : null}
    </Card>
  ) : null;
  const history = recent.length ? (
    <Card>
      <Label style={styles.sectionTitle}>{t('Recent games')}</Label>
      {recent.slice(0, 6).map(game => (
        <Row
          key={game.sessionId}
          title={game.quizTitle}
          body={
            game.winnerNames.length
              ? t('Winner: {names}', { names: game.winnerNames.join(', ') })
              : undefined
          }
          onPress={() => navigate({ name: 'game-results', id: game.sessionId })}
        />
      ))}
    </Card>
  ) : null;

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={loading}
          onRefresh={() => void load()}
          tintColor={c.primary}
        />
      }
    >
      <View style={{ gap: 4 }}>
        <QuizoraMark />
        <Label large>{t('Playroom')}</Label>
      </View>
      <ErrorBanner message={error ?? ''} retry={() => void load()} />
      {wide ? (
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 16 }}>
            {joinCard}
            {continuing}
            {quizzes}
          </View>
          <View style={{ flex: 1, gap: 16 }}>
            {hosting}
            {history}
          </View>
        </View>
      ) : (
        <>
          {joinCard}
          {continuing}
          {quizzes}
          {hosting}
          {history}
        </>
      )}
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Join: code → character → lobby (or the locked screen)
// ---------------------------------------------------------------------------

type JoinStep =
  | { kind: 'code' }
  | {
      kind: 'avatar';
      game: NonNullable<CodeCheck['game']>;
      saved: AvatarConfig | null;
      start: AvatarConfig;
    }
  | { kind: 'locked' };

export function JoinGame({
  initialCode = '',
  replace,
  back,
}: {
  initialCode?: string;
  replace: Navigate;
  back: () => void;
}) {
  const { games, gameAction } = useClient();
  const c = usePalette();
  const play = usePlay();
  const [code, setCode] = useState(initialCode);
  const [step, setStep] = useState<JoinStep>({ kind: 'code' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = async (value: string, avatar?: AvatarConfig, save?: boolean) => {
    try {
      const joined = await gameAction<{ sessionId: string }>(
        'game-session-join',
        undefined,
        avatar ? { code: value, avatar, saveAvatar: save } : { code: value },
      );
      replace({ name: 'game', id: joined.sessionId });
    } catch (problem) {
      if (problem instanceof ApiError && problem.reason === 'LOCKED')
        setStep({ kind: 'locked' });
      else {
        setStep({ kind: 'code' });
        setError(problem instanceof Error ? problem.message : String(problem));
      }
    }
  };

  const check = async (value: string) => {
    if (value.length !== CODE_LENGTH || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = (await games.check(value)) as CodeCheck;
      const { status, game } = result;
      if (status === 'locked') return setStep({ kind: 'locked' });
      const message = STATUS_ERRORS[status];
      if (message || !game) return setError(t(message ?? STATUS_ERRORS.not_found!));
      if (status !== 'open' || !game.avatarsEnabled) return await enter(value);
      const saved = game.savedAvatarAllowed
        ? parseAvatar((await games.avatar()).avatar)
        : null;
      setStep({ kind: 'avatar', game, saved, start: saved ?? randomAvatar() });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialCode.length === CODE_LENGTH) void check(initialCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const join = (avatar: AvatarConfig, save: boolean) => {
    if (busy) return;
    setBusy(true);
    void enter(code, avatar, save).finally(() => setBusy(false));
  };

  if (step.kind === 'locked')
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <LobbyLocked
          onTryAgain={() => {
            setStep({ kind: 'code' });
            void check(code);
          }}
          onBack={back}
        />
      </ScrollView>
    );

  if (step.kind === 'avatar') {
    const { game, saved } = step;
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <View style={{ gap: 4 }}>
          <Text style={{ color: play.teal, fontWeight: '600', fontSize: 13 }}>
            {t('Step 2 of 2')}
          </Text>
          <Label large>{t('Create your character')}</Label>
          <Label muted>
            {t('{quiz} · hosted by {host}', {
              quiz: game.quizTitle,
              host: game.hostName,
            })}
          </Label>
          <Label muted>
            {t('{count} / {max} players', {
              count: game.playerCount,
              max: game.maxPlayers,
            })}
          </Label>
        </View>
        {saved ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              padding: 12,
              borderRadius: 18,
              backgroundColor: play.tealSoft,
            }}
          >
            <PlayerBadge player={{ name: '', avatar: saved }} size={48} />
            <Text style={{ flex: 1, color: c.text, fontSize: 14 }}>
              {t('Play as your saved character, or change it for this game.')}
            </Text>
            <Button disabled={busy} onPress={() => join(saved, false)}>
              {t('Use my avatar')}
            </Button>
          </View>
        ) : null}
        <ErrorBanner message={error ?? ''} />
        <AvatarEditor
          initial={step.start}
          allowSave={game.savedAvatarAllowed}
          defaultSave={!saved}
          note={
            game.nameMode === 'RANDOM'
              ? t(
                  "Names are random in this game, so this character is only used here and isn't saved.",
                )
              : undefined
          }
          submitLabel={t('Save & join')}
          busy={busy}
          onSubmit={join}
          onCancel={() => setStep({ kind: 'code' })}
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { alignItems: 'center' }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: '100%', maxWidth: 440, gap: 18, alignItems: 'center' }}>
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 18,
            backgroundColor: play.tealSoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="play" color={play.teal} />
        </View>
        <Label large style={{ textAlign: 'center' }}>
          {t('Join a game')}
        </Label>
        <Label muted style={{ textAlign: 'center' }}>
          {t('Enter the six characters shown on the host’s screen.')}
        </Label>
        <CodeBoxes
          value={code}
          onChange={next => {
            setCode(next);
            setError(null);
          }}
          onComplete={value => void check(value)}
          invalid={!!error}
        />
        <Text
          accessibilityRole="alert"
          style={{
            minHeight: 20,
            textAlign: 'center',
            color: error ? play.coral : c.muted,
            fontSize: 13.5,
          }}
        >
          {error || t('Letters and numbers only — no 0, O, 1, I or L.')}
        </Text>
        {busy ? <Busy text={t('Joining…')} /> : null}
        <Button
          testID="join-submit"
          disabled={busy || code.length !== CODE_LENGTH}
          onPress={() => void check(code)}
          style={{ alignSelf: 'stretch' }}
        >
          {t('Join game')}
        </Button>
        <Pressable accessibilityRole="button" onPress={back}>
          <Text style={{ color: c.muted, fontSize: 14 }}>{t('Back to Playroom')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
