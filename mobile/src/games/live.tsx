import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  Text,
  Vibration,
  View,
} from 'react-native';
import { useClient } from '../client';
import type { AvatarConfig } from '../avatar';
import { t } from '../i18n';
import type { Route } from '../types';
import {
  Busy,
  Button,
  Card,
  Choice,
  ErrorBanner,
  Label,
  Sheet,
  Toggle,
  notifyError,
  radius,
  styles,
  usePalette,
} from '../ui';
import { AvatarEditor } from './AvatarEditor';
import { QuizAvatar } from './QuizAvatar';
import { PlayerBadge, Pill, Stage, StageText, Standings } from './parts';
import { ANSWER_ACCENTS, useLayout, usePlay, type PlayPalette } from './theme';
import type {
  HostView,
  ParticipantView,
  PlayerCard,
  ResultsView,
} from './types';
import { useGame, useSecondsLeft } from './useGame';

type Navigate = (route: Route) => void;
type Act = ReturnType<typeof useGame>['act'];

const LIVE = ['LOBBY', 'QUESTION_ACTIVE', 'ANSWER_REVEAL', 'LEADERBOARD'];

/** Runs an action, reporting failures; resolves true when it worked. */
async function attempt(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (problem) {
    notifyError(problem);
    return false;
  }
}

/**
 * One live game, for the host or a player. Back asks first while the game
 * is running; leaving this screen never ends the game (the host's Back
 * only leaves the screen, and players can come back with the same code).
 */
export function GameScreen({
  id,
  replace,
  setBackGuard,
}: {
  id: string;
  replace: Navigate;
  setBackGuard: (guard: ((proceed: () => void) => boolean) | null) => void;
}) {
  const { view, error, act, now } = useGame(id);
  const state = view?.state;
  const role = view?.role;

  useEffect(() => {
    if (state === 'COMPLETED' || state === 'CANCELLED')
      replace({ name: 'game-results', id });
  }, [state, id, replace]);

  useEffect(() => {
    if (!state || !LIVE.includes(state)) {
      setBackGuard(null);
      return;
    }
    setBackGuard(proceed => {
      Alert.alert(
        role === 'HOST' ? t('Leave the host screen?') : t('Leave this screen?'),
        role === 'HOST'
          ? t('The game keeps going. Come back from the Playroom to keep hosting.')
          : t('You stay in the game. Come back from the Playroom to keep playing.'),
        [
          { text: t('Stay'), style: 'cancel' },
          { text: t('Leave'), onPress: proceed },
        ],
      );
      return true;
    });
    return () => setBackGuard(null);
  }, [state, role, setBackGuard]);

  if (!view)
    return (
      <View style={styles.content}>
        <ErrorBanner message={error ?? ''} />
        {!error ? <Busy text={t('Loading the game…')} /> : null}
      </View>
    );
  return (
    <ScrollView contentContainerStyle={styles.content}>
      {error ? <ErrorBanner message={error ?? ''} /> : null}
      {view.role === 'HOST' ? (
        <HostGame view={view} act={act} now={now} />
      ) : (
        <PlayerGame view={view} act={act} now={now} replace={replace} />
      )}
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

function PlayerGame({
  view,
  act,
  now,
  replace,
}: {
  view: ParticipantView;
  act: Act;
  now: () => number;
  replace: Navigate;
}) {
  const c = usePalette();
  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          padding: 10,
          borderRadius: radius.card,
          borderWidth: 1,
          borderColor: c.line,
          backgroundColor: c.surface,
        }}
      >
        <PlayerBadge player={view.me} size={38} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: c.text, fontWeight: '600', fontSize: 15 }}>
            {view.me.name}
          </Text>
          <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12 }}>
            {view.quizTitle}
          </Text>
        </View>
        {view.state !== 'LOBBY' ? (
          <Text style={{ color: c.text, fontWeight: '700', fontSize: 17 }}>
            {view.me.score.toLocaleString()}
          </Text>
        ) : null}
      </View>
      {view.state === 'LOBBY' ? (
        <PlayerLobby view={view} act={act} replace={replace} />
      ) : view.state === 'QUESTION_ACTIVE' && view.question ? (
        <PlayerQuestion key={view.question.sessionQuestionId} view={view} act={act} now={now} />
      ) : view.state === 'ANSWER_REVEAL' ? (
        <PlayerReveal view={view} />
      ) : view.state === 'LEADERBOARD' && view.standings ? (
        <Card>
          <Label style={styles.sectionTitle}>{t('Leaderboard')}</Label>
          <Standings rows={view.standings} />
        </Card>
      ) : (
        <Busy text={t('Your results are on the way.')} />
      )}
    </>
  );
}

function PlayerLobby({
  view,
  act,
  replace,
}: {
  view: ParticipantView;
  act: Act;
  replace: Navigate;
}) {
  const { wide } = useLayout();
  const play = usePlay();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const random = view.settings.nameMode === 'RANDOM';
  const save = async (avatar: AvatarConfig, saveAvatar: boolean) => {
    setBusy(true);
    if (await attempt(() => act('game-session-avatar', { avatar, saveAvatar })))
      setEditing(false);
    setBusy(false);
  };
  const stage = (
    <Stage style={{ paddingVertical: 28 }}>
      <View>
        {view.me.avatar ? (
          <QuizAvatar avatar={view.me.avatar} variant="full" size={wide ? 170 : 140} label={t('Your character')} />
        ) : (
          <PlayerBadge player={view.me} size={80} />
        )}
        {view.me.avatarEditable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Change my character')}
            testID="edit-character"
            onPress={() => setEditing(true)}
            style={{
              position: 'absolute',
              right: -6,
              bottom: 4,
              minWidth: 44,
              height: 44,
              paddingHorizontal: 12,
              borderRadius: 22,
              backgroundColor: play.coral,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: play.onAccent, fontWeight: '600' }}>{t('Edit')}</Text>
          </Pressable>
        ) : null}
      </View>
      <StageText size={28} bold>
        {t('You’re in!')}
      </StageText>
      {view.me.avatar ? <StageText muted>{t('Your character is ready.')}</StageText> : null}
      <StageText muted>
        {random ? `${t('Your game name is')} ${view.me.name}. ` : ''}
        {t('Waiting for {host} to start.', { host: view.hostName })}
      </StageText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
        <Pill>{t('{count} / {max} players', { count: view.playerCount, max: view.lobby.maxPlayers })}</Pill>
        <Pill>{view.language.toUpperCase()}</Pill>
        {view.lobby.locked ? <Pill>{t('Lobby locked')}</Pill> : null}
      </View>
      <StageText muted size={13}>
        {t('Waiting for the host to start…')}
      </StageText>
    </Stage>
  );
  const players = (
    <Card>
      <Label style={styles.sectionTitle}>{t('Players in the room')}</Label>
      <PlayerGrid players={view.players} />
      <Button
        quiet
        danger
        onPress={() =>
          void attempt(async () => {
            await act('game-session-leave');
            replace({ name: 'games' });
          })
        }
      >
        {t('Leave lobby')}
      </Button>
    </Card>
  );
  return (
    <>
      {wide ? (
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
          <View style={{ flex: 7 }}>{stage}</View>
          <View style={{ flex: 5 }}>{players}</View>
        </View>
      ) : (
        <>
          {stage}
          {players}
        </>
      )}
      {editing ? (
        <Sheet title={t('Change my character')} onClose={() => setEditing(false)}>
          <Label muted>{t('You can change it until the game starts.')}</Label>
          <AvatarEditor
            initial={view.me.avatar}
            allowSave={!random}
            defaultSave={false}
            submitLabel={t('Save character')}
            busy={busy}
            onSubmit={(avatar, saveAvatar) => void save(avatar, saveAvatar)}
            onCancel={() => setEditing(false)}
          />
        </Sheet>
      ) : null}
    </>
  );
}

/** Players as characters in a grid (or initials when characters are off). */
function PlayerGrid({ players, subtitle }: { players: PlayerCard[]; subtitle?: (p: PlayerCard) => string | undefined }) {
  const c = usePalette();
  const { width, wide } = useLayout();
  const perRow = wide ? 4 : width >= 400 ? 4 : 3;
  const tile = Math.floor((Math.min(width, wide ? width * 0.45 : width) - 64 - (perRow - 1) * 8) / perRow);
  if (!players.length)
    return <Label muted>{t('Waiting for players to join…')}</Label>;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {players.map(p => (
        <View
          key={p.participantId}
          style={{
            width: tile,
            alignItems: 'center',
            gap: 4,
            paddingVertical: 8,
            borderRadius: 16,
            backgroundColor: c.subtle,
          }}
        >
          {p.avatar ? (
            <QuizAvatar avatar={p.avatar} variant="full" size={Math.min(58, tile * 0.6)} />
          ) : (
            <PlayerBadge player={p} size={48} />
          )}
          <Text numberOfLines={1} style={{ color: c.text, fontSize: 12.5, fontWeight: '500', maxWidth: tile - 8 }}>
            {p.name}
            {p.isYou ? ` ${t('(you)')}` : ''}
          </Text>
          {subtitle?.(p) ? (
            <Text numberOfLines={1} style={{ color: c.muted, fontSize: 11, maxWidth: tile - 8 }}>
              {subtitle(p)}
            </Text>
          ) : null}
          {p.status === 'DISCONNECTED' ? (
            <Text style={{ color: c.muted, fontSize: 11 }}>{t('Reconnecting')}</Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function accentOf(play: PlayPalette, index: number) {
  const name = ANSWER_ACCENTS[index % ANSWER_ACCENTS.length];
  return {
    ink: play[name],
    soft: play[`${name}Soft` as keyof PlayPalette],
  };
}

function Countdown({ endsAt, now }: { endsAt: string | null; now: () => number }) {
  const play = usePlay();
  const left = useSecondsLeft(endsAt, now);
  if (left === null) return null;
  return (
    <View
      accessibilityRole="timer"
      accessibilityLabel={t('{seconds} seconds left', { seconds: left })}
      style={{
        width: 58,
        height: 58,
        borderRadius: 29,
        borderWidth: 4,
        borderColor: left <= 5 ? play.coral : play.amber,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: play.stageText, fontSize: 20, fontWeight: '700' }}>{left}</Text>
    </View>
  );
}

function PlayerQuestion({ view, act, now }: { view: ParticipantView; act: Act; now: () => number }) {
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const q = view.question!;
  const multi = q.type === 'MULTIPLE_SELECT';
  const [picked, setPicked] = useState<string[]>([]);
  const [sent, setSent] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = view.me.submittedOptionIds ?? sent;
  const left = useSecondsLeft(view.timing.questionEndsAt, now);
  const timeUp = left === 0;

  const submit = async (optionIds: string[]) => {
    if (busy || locked || !optionIds.length) return;
    setBusy(true);
    Vibration.vibrate(15);
    if (
      await attempt(() =>
        act('game-session-submit', { sessionQuestionId: q.sessionQuestionId, optionIds }),
      )
    )
      setSent(optionIds);
    setBusy(false);
  };

  return (
    <>
      <Stage>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' }}>
          <View style={{ flex: 1 }}>
            <StageText muted size={13} center={false}>
              {t('Question {number} of {total}', { number: q.index + 1, total: q.total })}
            </StageText>
          </View>
          <Countdown endsAt={view.timing.questionEndsAt} now={now} />
        </View>
        <StageText size={wide ? 26 : 21} bold>
          {q.prompt}
        </StageText>
        {multi ? <StageText muted size={13}>{t('Choose every correct answer.')}</StageText> : null}
      </Stage>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {q.options.map((option, i) => {
          const accent = accentOf(play, i);
          const chosen = (locked ?? picked).includes(option.id);
          return (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              accessibilityState={{ selected: chosen, disabled: !!locked || timeUp }}
              accessibilityLabel={`${option.label}. ${option.text}`}
              disabled={!!locked || timeUp || busy}
              onPress={() => {
                if (multi) {
                  Vibration.vibrate(8);
                  setPicked(current =>
                    current.includes(option.id)
                      ? current.filter(x => x !== option.id)
                      : [...current, option.id],
                  );
                } else void submit([option.id]);
              }}
              style={({ pressed }) => ({
                width: wide || q.options.length > 2 ? '48.5%' : '100%',
                minHeight: wide ? 96 : 76,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 14,
                borderRadius: 18,
                borderWidth: 3,
                borderColor: chosen ? accent.ink : 'transparent',
                backgroundColor: accent.soft as string,
                opacity: (locked && !chosen) || timeUp ? 0.5 : pressed ? 0.8 : 1,
              })}
            >
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  backgroundColor: accent.ink,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: play.onAccent, fontWeight: '700' }}>{option.label}</Text>
              </View>
              <Text style={{ flex: 1, color: c.text, fontSize: 16, fontWeight: '500' }}>{option.text}</Text>
            </Pressable>
          );
        })}
      </View>
      {multi && !locked ? (
        <Button disabled={!picked.length || busy || timeUp} onPress={() => void submit(picked)}>
          {t('Lock in my answers')}
        </Button>
      ) : null}
      <Label muted style={{ textAlign: 'center' }}>
        {locked
          ? t('Answer locked in. Waiting for the others…')
          : timeUp
          ? t("Time's up!")
          : multi
          ? t('Pick your answers, then lock them in.')
          : t('Tap an answer to lock it in.')}
      </Label>
    </>
  );
}

function PlayerReveal({ view }: { view: ParticipantView }) {
  const play = usePlay();
  const result = view.me.lastResult;
  const correct = view.question?.options.filter(o => view.reveal?.correctOptionIds.includes(o.id)) ?? [];
  const tone =
    result?.status === 'CORRECT' ? play.green : result?.status === 'INCORRECT' ? play.coral : play.stageMuted;
  return (
    <Stage style={{ paddingVertical: 30 }}>
      <Text style={{ color: tone, fontSize: 30, fontWeight: '700' }}>
        {result?.status === 'CORRECT'
          ? t('Correct!')
          : result?.status === 'INCORRECT'
          ? t('Not this time')
          : t('No answer')}
      </Text>
      {result && result.points > 0 ? (
        <StageText size={20} bold>
          {t('+{points} points', { points: result.points })}
        </StageText>
      ) : null}
      {correct.length ? (
        <StageText muted>
          {t('Answer: {answer}', { answer: correct.map(o => o.text).join(', ') })}
        </StageText>
      ) : null}
      {view.reveal?.explanation ? <StageText muted size={14}>{view.reveal.explanation}</StageText> : null}
    </Stage>
  );
}

// ---------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------

function HostGame({ view, act, now }: { view: HostView; act: Act; now: () => number }) {
  const [settings, setSettings] = useState(false);
  return (
    <>
      {view.state === 'LOBBY' ? (
        <HostLobby view={view} act={act} onSettings={() => setSettings(true)} />
      ) : (
        <HostLive view={view} act={act} now={now} />
      )}
      {settings ? <HostSettings view={view} act={act} onClose={() => setSettings(false)} /> : null}
    </>
  );
}

function LockButton({ view, act }: { view: HostView; act: Act }) {
  const play = usePlay();
  const c = usePalette();
  const [busy, setBusy] = useState(false);
  const locked = view.lobby.locked;
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: locked, disabled: busy }}
      accessibilityLabel={locked ? t('Unlock the lobby') : t('Lock the lobby')}
      testID="lobby-lock"
      disabled={busy}
      onPress={async () => {
        setBusy(true);
        await attempt(() => act(locked ? 'game-lobby-unlock' : 'game-lobby-lock'));
        setBusy(false);
      }}
      style={{
        minHeight: 40,
        paddingHorizontal: 14,
        borderRadius: 20,
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: locked ? play.amber : c.line,
        backgroundColor: locked ? play.amberSoft : c.surface,
        opacity: busy ? 0.6 : 1,
      }}
    >
      <Text style={{ color: locked ? play.amber : c.text, fontWeight: '600' }}>
        {locked ? t('Locked') : t('Open')}
      </Text>
    </Pressable>
  );
}

function HostLobby({ view, act, onSettings }: { view: HostView; act: Act; onSettings: () => void }) {
  const { server } = useClient();
  const { wide } = useLayout();
  const play = usePlay();
  const [busy, setBusy] = useState(false);
  const random = view.settings.nameMode === 'RANDOM';
  const identities = new Map(view.identities.map(i => [i.participantId, i.memberName]));
  const minPlayers = Number(view.settings.minPlayers ?? 1);
  const enough = view.playerCount >= minPlayers;
  const joinUrl = `${server.replace(/\/$/, '')}/games/join?code=${view.code}`;
  const run = async (action: string, data: Record<string, unknown> = {}) => {
    setBusy(true);
    await attempt(() => act(action, data));
    setBusy(false);
  };
  const stage = (
    <Stage style={{ alignItems: 'stretch' }}>
      <StageText muted size={13} center={false}>
        {t('Waiting room')}
      </StageText>
      <StageText size={22} bold center={false}>
        {view.quizTitle}
      </StageText>
      <StageText muted size={14} center={false}>
        {t('Game code')}
      </StageText>
      <Text
        accessibilityLabel={t('Game code {code}', { code: view.code.split('').join(' ') })}
        style={{ color: play.stageText, fontSize: wide ? 58 : 46, fontWeight: '700', letterSpacing: 6 }}
      >
        {`${view.code.slice(0, 3)} ${view.code.slice(3)}`}
      </Text>
      <StageText muted size={13} center={false}>
        {view.lobby.locked ? t("Locked: new players can't join.") : t('Open: anyone in your family can join with the code.')}
      </StageText>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            void Share.share({
              message: t('Join my Quizora game with code {code}: {url}', { code: view.code, url: joinUrl }),
            })
          }
          style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}
        >
          <Text style={{ color: play.stageText, fontWeight: '600' }}>{t('Share code')}</Text>
        </Pressable>
        <Pill>{t('{count} / {max} players', { count: view.playerCount, max: view.lobby.maxPlayers })}</Pill>
      </View>
    </Stage>
  );
  const players = (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Label style={[styles.sectionTitle, { flex: 1 }]}>
          {t('Players')} ({view.playerCount})
        </Label>
        {/* Host or games moderator: both may lock. */}
        <LockButton view={view} act={act} />
      </View>
      <Label muted style={{ fontSize: 13 }}>
        {random ? t('Players see only their game names. You can see who is who.') : t('Players appear with their Famora names.')}
      </Label>
      <PlayerGrid players={view.players} subtitle={random ? p => identities.get(p.participantId) : undefined} />
      {view.isHost ? (
        <View style={{ gap: 8, marginTop: 6 }}>
          <Button disabled={busy || !enough} testID="host-start" onPress={() => void run('game-session-start', { expectedVersion: view.stateVersion })}>
            {t('Start game')}
          </Button>
          {!enough ? (
            <Label muted style={{ fontSize: 12, textAlign: 'center' }}>
              {minPlayers === 1
                ? t('Needs at least {count} player.', { count: minPlayers })
                : t('Needs at least {count} players.', { count: minPlayers })}
            </Label>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button secondary style={{ flex: 1 }} onPress={onSettings}>
              {t('Settings')}
            </Button>
            <Button
              secondary
              danger
              style={{ flex: 1 }}
              onPress={() =>
                Alert.alert(t('Close this game?'), t('Everyone in the waiting room will be sent back. The code stops working.'), [
                  { text: t('Keep playing'), style: 'cancel' },
                  { text: t('Close game'), style: 'destructive', onPress: () => void run('game-session-cancel') },
                ])
              }
            >
              {t('Close session')}
            </Button>
          </View>
        </View>
      ) : null}
    </Card>
  );
  return wide ? (
    <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
      <View style={{ flex: 1 }}>{stage}</View>
      <View style={{ flex: 1 }}>{players}</View>
    </View>
  ) : (
    <>
      {stage}
      {players}
    </>
  );
}

function HostLive({ view, act, now }: { view: HostView; act: Act; now: () => number }) {
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const [busy, setBusy] = useState(false);
  const q = view.question;
  const run = async (action: string) => {
    setBusy(true);
    await attempt(() => act(action, { expectedVersion: view.stateVersion }));
    setBusy(false);
  };
  const paused = !!view.timing.pausedAt;
  const canPause = view.settings.allowPause !== false && (view.state === 'ANSWER_REVEAL' || view.state === 'LEADERBOARD');
  return (
    <>
      {view.state === 'LEADERBOARD' && view.standings ? (
        <Card>
          <Label style={styles.sectionTitle}>{t('Leaderboard')}</Label>
          <Standings rows={view.standings} />
        </Card>
      ) : q ? (
        <>
          <Stage>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' }}>
              <View style={{ flex: 1 }}>
                <StageText muted size={13} center={false}>
                  {t('Question {number} of {total}', { number: q.index + 1, total: q.total })}
                </StageText>
                <StageText muted size={13} center={false}>
                  {t('{answered} of {players} answered', { answered: view.answeredCount, players: view.playerCount })}
                </StageText>
              </View>
              {view.state === 'QUESTION_ACTIVE' ? <Countdown endsAt={view.timing.questionEndsAt} now={now} /> : null}
            </View>
            <StageText size={wide ? 26 : 21} bold>
              {q.prompt}
            </StageText>
          </Stage>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {q.options.map((option, i) => {
              const accent = accentOf(play, i);
              const right = view.reveal?.correctOptionIds.includes(option.id);
              const count = view.reveal?.distribution[option.id];
              return (
                <View
                  key={option.id}
                  style={{
                    width: wide || q.options.length > 2 ? '48.5%' : '100%',
                    minHeight: 64,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    padding: 12,
                    borderRadius: 16,
                    borderWidth: 3,
                    borderColor: right ? play.green : 'transparent',
                    backgroundColor: accent.soft as string,
                    opacity: view.reveal && !right ? 0.55 : 1,
                  }}
                >
                  <View style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: accent.ink, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: play.onAccent, fontWeight: '700' }}>{option.label}</Text>
                  </View>
                  <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '500' }}>{option.text}</Text>
                  {count !== undefined ? <Text style={{ color: c.text, fontWeight: '700' }}>{count}</Text> : null}
                </View>
              );
            })}
          </View>
          {view.state === 'QUESTION_ACTIVE' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
              {view.players.map(p => (
                <View key={p.participantId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 10, paddingLeft: 3, paddingVertical: 3, borderRadius: 16, borderWidth: 1, borderColor: c.line }}>
                  <PlayerBadge player={p} size={24} />
                  <Text style={{ color: c.text, fontSize: 12.5 }}>{p.name}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
      {view.isHost ? (
        <View style={{ gap: 8 }}>
          {view.state === 'QUESTION_ACTIVE' ? (
            <Button disabled={busy} onPress={() => void run('game-session-reveal')}>
              {t('Reveal answer')}
            </Button>
          ) : (
            <Button disabled={busy || paused} onPress={() => void run('game-session-next')}>
              {q && q.index + 1 >= q.total && view.state !== 'ANSWER_REVEAL' ? t('Finish game') : t('Next')}
            </Button>
          )}
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {canPause ? (
              <Button secondary style={{ flex: 1 }} disabled={busy} onPress={() => void run(paused ? 'game-session-resume' : 'game-session-pause')}>
                {paused ? t('Resume') : t('Pause')}
              </Button>
            ) : null}
            <Button
              secondary
              danger
              style={{ flex: 1 }}
              onPress={() =>
                Alert.alert(t('End the game now?'), t("Scores so far become the final results. The question on screen won't count unless it was revealed."), [
                  { text: t('Keep playing'), style: 'cancel' },
                  { text: t('End game'), style: 'destructive', onPress: () => void run('game-session-end') },
                ])
              }
            >
              {t('End game')}
            </Button>
            <LockButton view={view} act={act} />
          </View>
        </View>
      ) : null}
    </>
  );
}

function HostSettings({ view, act, onClose }: { view: HostView; act: Act; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const s = view.settings;
  const lobby = view.state === 'LOBBY';
  const change = async (patch: Record<string, unknown>) => {
    setBusy(true);
    await attempt(() => act('game-session-settings', { settings: patch }));
    setBusy(false);
  };
  return (
    <Sheet title={t('Game settings')} onClose={onClose}>
      <Label muted>
        {lobby ? t('Everything can be changed until you start the game.') : t('Some settings are locked now that the game has started.')}
      </Label>
      <Card>
        <Label style={styles.sectionTitle}>{t('Players')}</Label>
        <Choice
          label={t('Player names')}
          value={s.nameMode}
          options={[
            { value: 'FAMILY', label: t('Family names') },
            { value: 'RANDOM', label: t('Randomized') },
          ]}
          onChange={value => lobby && !busy && void change({ nameMode: value })}
        />
        <Toggle label={t('Custom player characters')} value={s.avatarsEnabled !== false} onChange={value => lobby && void change({ avatarsEnabled: value })} />
        {s.avatarsEnabled !== false && s.nameMode !== 'RANDOM' ? (
          <Toggle label={t("Use players' saved characters")} value={s.useSavedAvatars !== false} onChange={value => lobby && void change({ useSavedAvatars: value })} />
        ) : null}
        {s.nameMode === 'RANDOM' ? (
          <Label muted style={{ fontSize: 13 }}>
            {t('Off with random names: a familiar character would give players away.')}
          </Label>
        ) : null}
        <Toggle
          label={t('Lock lobby')}
          value={view.lobby.locked}
          onChange={value => void attempt(() => act(value ? 'game-lobby-lock' : 'game-lobby-unlock'))}
        />
        <Label muted style={{ fontSize: 13 }}>
          {t('Applies right away. Players already in the game can always rejoin.')}
        </Label>
        <Toggle label={t('Lock the lobby automatically when the game starts')} value={s.autoLockOnStart !== false} onChange={value => lobby && void change({ autoLockOnStart: value })} />
      </Card>
      <Label muted style={{ fontSize: 13 }}>
        {t('More settings are on the web.')}
      </Label>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export function GameResults({ id, navigate }: { id: string; navigate: Navigate }) {
  const { games } = useClient();
  const play = usePlay();
  const { wide } = useLayout();
  const [results, setResults] = useState<ResultsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    games
      .results(id)
      .then(data => setResults(data as unknown as ResultsView))
      .catch(problem => setError(problem instanceof Error ? problem.message : String(problem)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!results)
    return (
      <View style={styles.content}>
        <ErrorBanner message={error ?? ''} />
        {!error ? <Busy text={t('Adding up the final scores…')} /> : null}
      </View>
    );
  const winners = results.standings.filter(row => results.winners.includes(row.participantId));
  const podium = (
    <Stage style={{ paddingVertical: 28 }}>
      <StageText muted size={13}>
        {results.quizTitle}
      </StageText>
      {results.state === 'CANCELLED' ? (
        <StageText size={24} bold>
          {t('This game was closed')}
        </StageText>
      ) : winners.length ? (
        <>
          <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            {winners.map(w => (
              <View key={w.participantId} style={{ alignItems: 'center', gap: 6 }}>
                {w.avatar ? <QuizAvatar avatar={w.avatar} variant="full" size={wide ? 130 : 110} label={w.name} /> : <PlayerBadge player={w} size={84} />}
                <Pill tone="amber">{winners.length > 1 ? t('Joint winner') : t('Winner')}</Pill>
              </View>
            ))}
          </View>
          <StageText size={26} bold>
            {winners.length > 1
              ? t('{names} share the win!', { names: winners.map(w => w.name).join(' & ') })
              : t('{name} wins!', { name: winners[0].name })}
          </StageText>
        </>
      ) : null}
    </Stage>
  );
  const mine = results.me ? (
    <Card>
      <Label style={styles.sectionTitle}>{t('Your game')}</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        <Stat label={t('Score')} value={results.me.stats.score.toLocaleString()} />
        <Stat label={t('Accuracy')} value={`${Math.round(results.me.stats.accuracy * 100)}%`} />
        <Stat label={t('Best streak')} value={String(results.me.stats.bestStreak)} />
        <Stat label={t('Rank')} value={`#${results.me.rank}`} />
      </View>
    </Card>
  ) : null;
  const rankings = (
    <Card>
      <Label style={styles.sectionTitle}>{t('Final rankings')}</Label>
      <Standings rows={results.standings} />
    </Card>
  );
  return (
    <ScrollView contentContainerStyle={styles.content}>
      {wide ? (
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 16 }}>
            {podium}
            {mine}
          </View>
          <View style={{ flex: 1 }}>{rankings}</View>
        </View>
      ) : (
        <>
          {podium}
          {mine}
          {rankings}
        </>
      )}
      <Button secondary onPress={() => navigate({ name: 'games' })}>
        {t('Back to Playroom')}
      </Button>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const c = usePalette();
  return (
    <View style={{ minWidth: 110, gap: 2 }}>
      <Text style={{ color: c.muted, fontSize: 12.5 }}>{label}</Text>
      <Text style={{ color: c.text, fontSize: 22, fontWeight: '700' }}>{value}</Text>
    </View>
  );
}

