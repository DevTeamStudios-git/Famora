import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ApiError, useClient } from '../client';
import { parseAvatar, randomAvatar, tKey, type AvatarConfig } from '../avatar';
import { t } from '../i18n';
import type { GameQuiz, Route } from '../types';
import { Busy, Button, ErrorBanner, Icon, Label, notifyError, styles, usePalette } from '../ui';
import { AppText, ListGroup, ListRow, Page, SectionHeader } from '../components';
import { radius, space } from '../theme';
import { AvatarEditor } from './AvatarEditor';
import { CODE_LENGTH, CodeBoxes, LobbyLocked, PlayerBadge, QuizoraMark } from './parts';
import { NameField } from './players';
import { accentOf } from './library';
import { useLayout, usePlay } from './theme';
import type { ActiveGame, CodeCheck, RecentGame } from './types';

type Navigate = (route: Route) => void;
/** The rest are one tap away in the library. */
const HOST_ROWS = 4;

const STATUS_ERRORS: Partial<Record<CodeCheck['status'], string>> = {
  not_found: tKey('No open game uses that code in your family. Check the code and try again.'),
  started: tKey('This game has already started.'),
  finished: tKey('This game has already finished.'),
  full: tKey('This game is full.'),
  removed: tKey('The host took you out of this game.'),
  blocked: tKey('This host has blocked you from their games.'),
};

// ---------------------------------------------------------------------------
// Quizora home
// ---------------------------------------------------------------------------

/** Join, continue, host a published quiz, or look back at recent games. */
export function GamesHome({ navigate, replace }: { navigate: Navigate; replace: Navigate }) {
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
      setLibrary(lib.items.filter(quiz => quiz.canHost && quiz.status === 'PUBLISHED'));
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
      const created = await gameAction<{ sessionId: string }>('game-session-create', undefined, {
        quizId: quiz.id,
      });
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
        borderRadius: radius.panel,
        padding: space.xl,
        gap: space.md,
      }}
    >
      <AppText role="title" accessibilityRole="header" style={{ color: play.stageText }}>
        {t('Join a game')}
      </AppText>
      <AppText style={{ color: play.stageMuted }}>
        {t('Enter the six characters shown on the host’s screen.')}
      </AppText>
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
    <Section title={t('Continue playing')}>
      {active.map(game => (
        <ListRow
          key={game.sessionId}
          title={game.quizTitle}
          detail={game.role === 'HOST' ? t('You are hosting') : t('You are playing')}
          leading={<Icon name="play" color={play.teal} />}
          onPress={() => navigate({ name: 'game', id: game.sessionId })}
        />
      ))}
    </Section>
  ) : null;
  const hosting =
    can('games.host') && (library.length || !loading) ? (
      <Section
        title={t('Host a quiz')}
        action={
          library.length > HOST_ROWS
            ? { label: t('View all'), onPress: () => navigate({ name: 'game-library' }) }
            : undefined
        }
      >
        {library.slice(0, HOST_ROWS).map(quiz => (
          <ListRow
            key={quiz.id}
            title={quiz.title}
            detail={
              starting === quiz.id
                ? t('Opening the waiting room…')
                : quiz.questionCount === 1
                  ? t('{count} question', { count: quiz.questionCount })
                  : t('{count} questions', { count: quiz.questionCount })
            }
            disabled={starting !== null}
            leading={
              <View
                style={{
                  width: space.md,
                  height: space.md,
                  borderRadius: radius.full,
                  backgroundColor: accentOf(play, quiz.category, quiz.accentColor),
                }}
              />
            }
            onPress={() => void host(quiz)}
          />
        ))}
        {library.length ? null : (
          <AppText tone="muted" style={{ padding: space.lg }}>
            {t('Publish a quiz to host it here.')}
          </AppText>
        )}
      </Section>
    ) : null;
  const quizzes = (
    <Section title={t('Quizzes')}>
      <ListRow
        testID="games-library"
        title={t('Quiz library')}
        detail={t('Browse your family’s quizzes')}
        leading={<Icon name="grid" color={c.primary} />}
        onPress={() => navigate({ name: 'game-library' })}
      />
      {can('games.create') ? (
        <ListRow
          testID="games-create"
          title={t('Create quiz')}
          leading={<Icon name="plus" color={c.primary} />}
          onPress={() => navigate({ name: 'game-quiz-edit' })}
        />
      ) : null}
    </Section>
  );
  const history = recent.length ? (
    <Section title={t('Recent games')}>
      {recent.slice(0, 6).map(game => (
        <ListRow
          key={game.sessionId}
          title={game.quizTitle}
          detail={
            game.winnerNames.length
              ? t('Winner: {names}', { names: game.winnerNames.join(', ') })
              : undefined
          }
          onPress={() => navigate({ name: 'game-results', id: game.sessionId })}
        />
      ))}
    </Section>
  ) : null;

  return (
    <Page onRefresh={load}>
      <QuizoraMark />
      {error ? <ErrorBanner message={error} retry={() => void load()} /> : null}
      {wide ? (
        <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: space.xl }}>
            {joinCard}
            {continuing}
            {quizzes}
          </View>
          <View style={{ flex: 1, gap: space.xl }}>
            {hosting}
            {history}
          </View>
        </View>
      ) : (
        <>
          {joinCard}
          {continuing}
          {hosting}
          {quizzes}
          {history}
        </>
      )}
    </Page>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: { label: string; onPress: () => void };
  children: React.ReactNode;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader title={title} action={action} />
      <ListGroup>{children}</ListGroup>
    </View>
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
  anyGame = false,
  replace,
  back,
}: {
  initialCode?: string;
  /** Opened from the Playroom: the code may be for a table as well. */
  anyGame?: boolean;
  replace: Navigate;
  back: () => void;
}) {
  const { games, gameAction } = useClient();
  const c = usePalette();
  const play = usePlay();
  const [code, setCode] = useState(initialCode);
  const [step, setStep] = useState<JoinStep>({ kind: 'code' });
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = async (value: string, avatar?: AvatarConfig, save?: boolean) => {
    try {
      const joined = await gameAction<{ sessionId: string }>(
        'game-session-join',
        undefined,
        { code: value, ...(name ? { name } : {}), ...(avatar ? { avatar, saveAvatar: save } : {}) },
      );
      replace({ name: 'game', id: joined.sessionId });
    } catch (problem) {
      if (problem instanceof ApiError && problem.reason === 'LOCKED') setStep({ kind: 'locked' });
      else {
        // A name to correct: stay here, with the character as it is.
        if (!(problem instanceof ApiError) || problem.reason || !name) setStep({ kind: 'code' });
        setError(problem instanceof Error ? problem.message : String(problem));
      }
    }
  };

  const check = async (value: string) => {
    if (value.length !== CODE_LENGTH || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (anyGame) {
        const target = await games.enter(value);
        if (target.kind === 'TABLE') return replace({ name: 'game-table', id: target.tableId });
      }
      const result = (await games.check(value)) as CodeCheck;
      const { status, game } = result;
      if (status === 'locked') return setStep({ kind: 'locked' });
      const message = STATUS_ERRORS[status];
      if (message || !game) return setError(t(message ?? STATUS_ERRORS.not_found!));
      if (status !== 'open' || (!game.avatarsEnabled && game.nameMode === 'RANDOM')) return await enter(value);
      const saved = game.savedAvatarAllowed ? parseAvatar((await games.avatar()).avatar) : null;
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

  const join = (avatar?: AvatarConfig, save?: boolean) => {
    if (busy) return;
    setError(null);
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
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={{ gap: space.xs }}>
          <AppText role="secondary" style={{ color: play.teal, fontWeight: '600' }}>
            {t('Step 2 of 2')}
          </AppText>
          <Label large>{game.avatarsEnabled ? t('Create your character') : t('Choose your name')}</Label>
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
        {game.nameMode === 'FAMILY' ? <NameField value={name} onChange={setName} /> : null}
        <ErrorBanner message={error ?? ''} />
        {saved && game.avatarsEnabled ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.md,
              padding: space.md,
              borderRadius: radius.card,
              backgroundColor: play.tealSoft,
            }}
          >
            <PlayerBadge player={{ name: '', avatar: saved }} size={48} />
            <AppText role="secondary" style={{ flex: 1 }}>
              {t('Play as your saved character, or change it for this game.')}
            </AppText>
            <Button disabled={busy} onPress={() => join(saved, false)}>
              {t('Use my avatar')}
            </Button>
          </View>
        ) : null}
        {game.avatarsEnabled ? (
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
        ) : (
          <Button testID="join-named" disabled={busy} onPress={() => join()}>
            {t('Join game')}
          </Button>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { alignItems: 'center' }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: '100%', maxWidth: 440, gap: space.lg, alignItems: 'center' }}>
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: radius.card,
            backgroundColor: play.tealSoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="play" color={play.teal} />
        </View>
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
        <AppText
          role="secondary"
          accessibilityRole="alert"
          style={{ textAlign: 'center', color: error ? play.coral : c.muted }}
        >
          {error || t('Letters and numbers only — no 0, O, 1, I or L.')}
        </AppText>
        {busy ? <Busy text={t('Joining…')} /> : null}
        <Button
          testID="join-submit"
          disabled={busy || code.length !== CODE_LENGTH}
          onPress={() => void check(code)}
          style={{ alignSelf: 'stretch' }}
        >
          {t('Join game')}
        </Button>
        <Button quiet onPress={back}>
          {t('Back to Playroom')}
        </Button>
      </View>
    </ScrollView>
  );
}
