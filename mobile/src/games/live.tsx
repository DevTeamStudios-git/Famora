import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  Image,
  ScrollView,
  Share,
  Text,
  Vibration,
  View,
} from 'react-native';
import { useClient } from '../client';
import type { AvatarConfig } from '../avatar';
import { type MapPoint,
  OPTION_LABELS,
  PODIUM_DONE,
  SLIDE_FACTS,
  readContent,
  type SlideAction,
} from '../builder';
import { AppText } from '../components';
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
import { space, TARGET } from '../theme';
import { QuizAvatar } from './QuizAvatar';
import { ChangeName, KeptOut, ManagePlayers } from './players';
import { PlayerBadge, Pill, Stage, StageText, Standings } from './parts';
import { PuzzleInput, PuzzleOrder, itemName } from './puzzle';
import { PinMap } from './pin-map';
import { ImageSlide, Podium, PollResults, RevealedMap, TitleSlide, VideoSlide, useSlideMedia } from './slides';
import { ANSWER_ACCENTS, useLayout, usePlay, type PlayPalette } from './theme';
import type {
  HostView,
  ParticipantView,
  PlayerCard,
  ResultsView,
  SlideMedia,
} from './types';
import { useGame, useSecondsLeft } from './useGame';

type Navigate = (route: Route) => void;
type Act = ReturnType<typeof useGame>['act'];

const LIVE = ['LOBBY', 'PRESENTING', 'QUESTION_ACTIVE', 'ANSWER_REVEAL', 'LEADERBOARD'];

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
  const { view, error, keptOut, act, now } = useGame(id);
  const state = view?.state;
  const role = view?.role;

  useEffect(() => {
    if (state === 'COMPLETED' || state === 'CANCELLED')
      replace({ name: 'game-results', id });
  }, [state, id, replace]);

  useEffect(() => {
    if (!state || !LIVE.includes(state) || keptOut) {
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
  }, [state, role, keptOut, setBackGuard]);

  if (keptOut) return <KeptOut message={keptOut} back={() => replace({ name: 'games' })} />;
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
  const media = useSlideMedia(view);
  return (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          padding: space.sm,
          borderRadius: radius.card,
          borderWidth: 1,
          borderColor: c.line,
          backgroundColor: c.surface,
        }}
      >
        <PlayerBadge player={view.me} size={38} />
        <View style={{ flex: 1 }}>
          <AppText role="body" numberOfLines={1} style={{ color: c.text, fontWeight: '600' }}>
            {view.me.name}
          </AppText>
          <AppText role="caption" numberOfLines={1} style={{ color: c.muted }}>
            {view.quizTitle}
          </AppText>
        </View>
        {view.state !== 'LOBBY' ? (
          <AppText role="heading" style={{ color: c.text, fontWeight: '700' }}>
            {view.me.score.toLocaleString()}
          </AppText>
        ) : null}
      </View>
      {view.state === 'LOBBY' ? (
        <PlayerLobby view={view} act={act} replace={replace} />
      ) : (
        <PlayerStage
          view={view}
          media={media}
          now={now}
          onSubmit={async (optionIds, pin) =>
            attempt(() =>
              act('game-session-submit', {
                sessionQuestionId: view.question!.sessionQuestionId,
                optionIds,
                ...(pin ? { pin } : {}),
              }),
            )
          }
        />
      )}
      {view.state !== 'LOBBY' && view.timing.pausedAt ? (
        <Label muted style={{ textAlign: 'center' }}>{t('The host paused the game.')}</Label>
      ) : null}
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
              minWidth: TARGET,
              height: TARGET,
              paddingHorizontal: space.md,
              borderRadius: radius.full,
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
        {random || view.me.chosenName ? `${t('Your game name is')} ${view.me.name}. ` : ''}
        {t('Waiting for {host} to start.', { host: view.hostName })}
      </StageText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' }}>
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
      <Label heading>{t('Players in the room')}</Label>
      <PlayerGrid players={view.players} />
      {random ? null : (
        <ChangeName
          current={view.me.name}
          busy={busy}
          onSave={async name => {
            setBusy(true);
            const saved = await attempt(() => act('game-session-name', { name }));
            setBusy(false);
            return saved;
          }}
        />
      )}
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
        <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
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
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {players.map(p => (
        <View
          key={p.participantId}
          style={{
            width: tile,
            alignItems: 'center',
            gap: space.xs,
            paddingVertical: space.sm,
            borderRadius: 16,
            backgroundColor: c.subtle,
          }}
        >
          {p.avatar ? (
            <QuizAvatar avatar={p.avatar} variant="full" size={Math.min(58, tile * 0.6)} />
          ) : (
            <PlayerBadge player={p} size={48} />
          )}
          <AppText role="caption" numberOfLines={1} style={{ color: c.text, fontWeight: '500', maxWidth: tile - 8 }}>
            {p.name}
            {p.isYou ? ` ${t('(you)')}` : ''}
          </AppText>
          {subtitle?.(p) ? (
            <AppText role="caption" numberOfLines={1} style={{ color: c.muted, maxWidth: tile - 8 }}>
              {subtitle(p)}
            </AppText>
          ) : null}
          {p.status === 'DISCONNECTED' ? (
            <AppText role="caption" style={{ color: c.muted }}>{t('Reconnecting')}</AppText>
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

type LoadingMedia = SlideMedia & { loading: boolean };

/** What a player sees for the current slide. Also used by the builder's preview. */
export function PlayerStage({
  view,
  media,
  now,
  onSubmit,
}: {
  view: ParticipantView;
  media: LoadingMedia;
  now: () => number;
  /** Sends an answer; false when the server refused it. */
  onSubmit: (optionIds: string[], pin?: MapPoint) => Promise<boolean>;
}) {
  const q = view.question;
  if (q?.type === 'LEADERBOARD') return <Podium view={view} />;
  if (view.state === 'LEADERBOARD' && view.standings)
    return (
      <Card>
        <Label heading>{t('Leaderboard')}</Label>
        <Standings rows={view.standings} />
      </Card>
    );
  if (view.state === 'PRESENTING' && q) {
    const Slide = q.type === 'TITLE' ? TitleSlide : q.type === 'IMAGE' ? ImageSlide : VideoSlide;
    return <Slide key={q.sessionQuestionId} view={view} media={media} now={now} />;
  }
  if (view.state === 'QUESTION_ACTIVE' && q)
    return <PlayerQuestion key={q.sessionQuestionId} view={view} media={media} now={now} onSubmit={onSubmit} />;
  if (view.state === 'ANSWER_REVEAL') return <PlayerReveal view={view} media={media} />;
  return <Busy text={t('Your results are on the way.')} />;
}

/** "Question 3 of 10", or the slide's type when it isn't a scored question. */
const slideHeading = (view: ParticipantView | HostView) => {
  const q = view.question!;
  return q.number
    ? t('Question {number} of {total}', { number: q.number, total: view.questionCount })
    : t(SLIDE_FACTS[q.type].label);
};

/** A question's picture, whole, above the answers. */
function SlidePicture({ url }: { url: string | null }) {
  const { height } = useLayout();
  return url ? (
    <Image
      source={{ uri: url }}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
      style={{ width: '100%', height: Math.min(240, height * 0.28), borderRadius: 14 }}
    />
  ) : null;
}

function PlayerQuestion({
  view,
  media,
  now,
  onSubmit,
}: {
  view: ParticipantView;
  media: LoadingMedia;
  now: () => number;
  onSubmit: (optionIds: string[], pin?: MapPoint) => Promise<boolean>;
}) {
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const q = view.question!;
  const poll = q.type === 'POLL' ? readContent('POLL', q.content) : null;
  const puzzle = q.type === 'PUZZLE';
  const multi = q.type === 'MULTIPLE_SELECT' || !!poll?.multiple;
  const map = q.type === 'MAP_PIN';
  const { height } = useLayout();
  // A map pin can be moved until it is confirmed.
  const [pin, setPin] = useState<MapPoint | null>(null);
  const myPin = view.me.submittedPin ?? pin;
  const [picked, setPicked] = useState<string[]>([]);
  const [order, setOrder] = useState(() => q.options.map(o => o.id));
  const [sent, setSent] = useState<string[] | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const left = useSecondsLeft(view.timing.questionEndsAt, now);
  const timeUp = left === 0;
  const submitted = sent ?? view.me.submittedOptionIds;
  const locked = submitted && !(changing && !timeUp) ? submitted : null;

  const submit = async (optionIds: string[], at?: MapPoint) => {
    if (busy || locked || (!optionIds.length && !at)) return;
    setBusy(true);
    Vibration.vibrate(15);
    if (await (at ? onSubmit(optionIds, at) : onSubmit(optionIds))) {
      setSent(optionIds);
      setChanging(false);
    }
    setBusy(false);
  };

  return (
    <>
      <Stage>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, alignSelf: 'stretch' }}>
          <View style={{ flex: 1 }}>
            <StageText muted size={13} center={false}>
              {slideHeading(view)}
            </StageText>
          </View>
          <Countdown endsAt={view.timing.questionEndsAt} now={now} />
        </View>
        <StageText size={wide ? 26 : 21} bold>
          {q.prompt}
        </StageText>
        {q.description ? <StageText muted>{q.description}</StageText> : null}
        {puzzle ? (
          <StageText muted size={13}>{t('Put these in the right order')}</StageText>
        ) : multi ? (
          <StageText muted size={13}>{poll ? t('Select all that apply') : t('Choose every correct answer.')}</StageText>
        ) : null}
        {map ? null : <SlidePicture url={media.url} />}
      </Stage>
      {map ? (
        media.url ? (
          <PinMap
            testID="play-map"
            uri={media.url}
            label={q.prompt}
            maxHeight={height * 0.55}
            onPick={locked || busy || timeUp ? undefined : setPin}
            markers={myPin ? [{ ...myPin, kind: 'mine' }] : []}
          />
        ) : (
          <Busy text={t('Loading the picture…')} />
        )
      ) : puzzle ? (
        <PuzzleInput
          items={q.options}
          order={locked ?? order}
          urls={media.optionUrls}
          disabled={!!locked || busy || timeUp}
          onChange={setOrder}
        />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {q.options.map((option, i) => {
            const accent = accentOf(play, i);
            const chosen = (locked ?? picked).includes(option.id);
            return (
              <Pressable
                key={option.id}
                testID={`play-answer-${option.label}`}
                accessibilityRole={multi ? 'checkbox' : 'button'}
                accessibilityState={{ selected: chosen, checked: multi ? chosen : undefined, disabled: !!locked || timeUp }}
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
                  gap: space.md,
                  padding: space.md,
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
                <AppText role="body" style={{ flex: 1, color: c.text, fontWeight: '500' }}>{option.text}</AppText>
              </Pressable>
            );
          })}
        </View>
      )}
      {map && !locked ? (
        <Button testID="play-submit" disabled={!pin || busy || timeUp} onPress={() => pin && void submit([], pin)}>
          {t('Confirm my pin')}
        </Button>
      ) : puzzle && !locked ? (
        <Button testID="play-submit" disabled={busy || timeUp} onPress={() => void submit(order)}>
          {t('Submit my order')}
        </Button>
      ) : multi && !locked ? (
        <Button testID="play-submit" disabled={!picked.length || busy || timeUp} onPress={() => void submit(picked)}>
          {t('Lock in my answers')}
        </Button>
      ) : null}
      <Label muted style={{ textAlign: 'center' }}>
        {locked
          ? poll
            ? t('Vote sent')
            : t('Answer locked in. Waiting for the others…')
          : timeUp
          ? poll
            ? t('Voting closed')
            : t("Time's up!")
          : map
          ? pin
            ? t('Tap again to move your pin.')
            : t('Tap the picture to place your pin.')
          : puzzle
          ? t('Drag the items, or use the arrows.')
          : multi
          ? t('Pick your answers, then lock them in.')
          : t('Tap an answer to lock it in.')}
      </Label>
      {locked && poll?.allowChange && !timeUp ? (
        <Button
          secondary
          testID="play-change-vote"
          onPress={() => {
            setPicked(locked);
            setChanging(true);
          }}
        >
          {t('Change my vote')}
        </Button>
      ) : null}
    </>
  );
}

function PlayerReveal({ view, media }: { view: ParticipantView; media: LoadingMedia }) {
  const play = usePlay();
  const q = view.question;
  const result = view.me.lastResult;
  if (q?.type === 'POLL' && view.reveal)
    return (
      <>
        <Stage>
          <StageText size={21} bold>{q.prompt}</StageText>
          <StageText muted>{votersLabel(view.reveal.answeredCount)}</StageText>
        </Stage>
        <PollResults
          options={q.options}
          votes={view.reveal.distribution}
          voterCount={view.reveal.answeredCount}
          mine={view.me.submittedOptionIds ?? []}
        />
      </>
    );
  const puzzle = q?.type === 'PUZZLE';
  const correct = puzzle ? [] : q?.options.filter(o => view.reveal?.correctOptionIds.includes(o.id)) ?? [];
  const mine = view.me.submittedOptionIds ?? [];
  const tone =
    result?.status === 'CORRECT' ? play.green : result?.status === 'INCORRECT' ? play.coral : play.stageMuted;
  return (
    <>
      <Stage style={{ paddingVertical: 30 }}>
        <Text accessibilityLiveRegion="assertive" style={{ color: tone, fontSize: 30, fontWeight: '700' }}>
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
      {q?.type === 'MAP_PIN' ? <RevealedMap view={view} media={media} /> : null}
      {puzzle && q && view.reveal ? (
        <>
          <Label heading>{t('The right order')}</Label>
          <PuzzleOrder items={q.options} order={view.reveal.correctOptionIds} urls={media.optionUrls} />
          {mine.length && result?.status !== 'CORRECT' ? (
            <Label muted>
              {t('Your order: {items}', {
                items: mine
                  .flatMap(id => q.options.find(o => o.id === id) ?? [])
                  .map(itemName)
                  .join(' → '),
              })}
            </Label>
          ) : null}
        </>
      ) : null}
    </>
  );
}

const votersLabel = (count: number) =>
  count === 1 ? t('1 person voted') : t('{count} people voted', { count });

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

/** The host sees who is who, and may take people out or let them back in. */
function Players({ view, act }: { view: HostView; act: Act }) {
  const [busy, setBusy] = useState(false);
  const real = new Map(view.identities.map(player => [player.participantId, player.memberName]));
  const run = async (action: string, data: Record<string, unknown>) => {
    setBusy(true);
    const done = await attempt(() => act(action, data));
    setBusy(false);
    return done;
  };
  return (
    <ManagePlayers
      players={view.players.map(p => ({ id: p.participantId, name: p.name, realName: real.get(p.participantId) ?? p.name }))}
      removed={view.removed?.map(p => ({ id: p.participantId, name: p.memberName }))}
      busy={busy}
      onRemove={(participantId, block) => run('game-session-remove', { participantId, block })}
      onRestore={participantId => run('game-session-restore', { participantId })}
    />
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
        minHeight: TARGET,
        paddingHorizontal: space.md,
        borderRadius: radius.full,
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
  const [revealed, setRevealed] = useState(false);
  const disguised = view.players.some(p => identities.get(p.participantId) !== p.name);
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            void Share.share({
              message: t('Join my Quizora game with code {code}: {url}', { code: view.code, url: joinUrl }),
            })
          }
          style={{ minHeight: TARGET, paddingHorizontal: space.md, borderRadius: 12, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}
        >
          <Text style={{ color: play.stageText, fontWeight: '600' }}>{t('Share code')}</Text>
        </Pressable>
        <Pill>{t('{count} / {max} players', { count: view.playerCount, max: view.lobby.maxPlayers })}</Pill>
      </View>
    </Stage>
  );
  const players = (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Label heading style={{ flex: 1 }}>
          {t('Players')} ({view.playerCount})
        </Label>
        {/* Host or games moderator: both may lock. */}
        <LockButton view={view} act={act} />
      </View>
      <AppText role="secondary" tone="muted">
        {random
          ? t('Players see only their game names. Only you can see who is who.')
          : t('Players use their Famora name or one they choose.')}
      </AppText>
      <PlayerGrid
        players={view.players}
        subtitle={
          revealed
            ? p => (identities.get(p.participantId) === p.name ? undefined : identities.get(p.participantId))
            : undefined
        }
      />
      {disguised ? (
        <Button secondary testID="lobby-show-names" onPress={() => setRevealed(!revealed)}>
          {revealed ? t('Hide real names') : t('Show real names')}
        </Button>
      ) : null}
      {view.isHost ? <Players view={view} act={act} /> : null}
      {view.isHost ? (
        <View style={{ gap: space.sm, marginTop: 6 }}>
          <Button disabled={busy || !enough} testID="host-start" onPress={() => void run('game-session-start', { expectedVersion: view.stateVersion })}>
            {t('Start game')}
          </Button>
          {!enough ? (
            <AppText role="caption" tone="muted" style={{ textAlign: 'center' }}>
              {minPlayers === 1
                ? t('Needs at least {count} player.', { count: minPlayers })
                : t('Needs at least {count} players.', { count: minPlayers })}
            </AppText>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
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
    <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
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

/** What the host's screen shows for the current slide. Also used by the builder's preview. */
export function HostStage({
  view,
  media,
  now,
  onVideoEnded,
}: {
  view: HostView;
  media: LoadingMedia;
  now: () => number;
  onVideoEnded?: () => void;
}) {
  const c = usePalette();
  const play = usePlay();
  const { wide } = useLayout();
  const q = view.question;
  if (!q) return null;
  if (q.type === 'LEADERBOARD') return <Podium view={view} />;
  if (view.state === 'LEADERBOARD' && view.standings)
    return (
      <Card>
        <Label heading>
          {q.index + 1 >= view.slideCount ? t('Final standings') : t('Leaderboard')}
        </Label>
        <Standings rows={view.standings} />
      </Card>
    );
  if (q.type === 'TITLE') return <TitleSlide view={view} media={media} now={now} />;
  if (q.type === 'IMAGE') return <ImageSlide key={q.sessionQuestionId} view={view} media={media} now={now} />;
  if (q.type === 'VIDEO')
    return <VideoSlide key={q.sessionQuestionId} view={view} media={media} now={now} onEnded={onVideoEnded} />;

  const { reveal } = view;
  const poll = q.type === 'POLL';
  const votes = reveal?.distribution ?? view.liveVotes;
  return (
    <>
      <Stage>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, alignSelf: 'stretch' }}>
          <View style={{ flex: 1 }}>
            <StageText muted size={13} center={false}>
              {slideHeading(view)}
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
        {q.description ? <StageText muted>{q.description}</StageText> : null}
        {q.type === 'PUZZLE' ? <StageText muted size={13}>{t('Put these in the right order')}</StageText> : null}
        {q.type === 'MAP_PIN' && !reveal ? <StageText muted size={13}>{t('Place your pin on your own screen')}</StageText> : null}
        {q.type === 'MAP_PIN' && reveal?.pin ? <RevealedMap view={view} media={media} /> : <SlidePicture url={media.url} />}
        {reveal?.explanation ? <StageText muted size={14}>{reveal.explanation}</StageText> : null}
      </Stage>
      {poll && votes ? (
        <PollResults options={q.options} votes={votes} voterCount={view.answeredCount} voters={reveal?.voters} />
      ) : q.type === 'PUZZLE' ? (
        <PuzzleOrder
          items={q.options}
          order={reveal ? reveal.correctOptionIds : q.options.map(o => o.id)}
          answer={reveal ? reveal.correctOptionIds : undefined}
          urls={media.optionUrls}
        />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {q.options.map((option, i) => {
            const accent = accentOf(play, i);
            const right = reveal?.correctOptionIds.includes(option.id);
            const count = reveal?.distribution[option.id];
            const share =
              count !== undefined && q.type === 'TRUE_FALSE' && reveal?.answeredCount
                ? `${Math.round((count / reveal.answeredCount) * 100)}% · `
                : '';
            return (
              <View
                key={option.id}
                style={{
                  width: wide || q.options.length > 2 ? '48.5%' : '100%',
                  minHeight: 64,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.sm,
                  padding: space.md,
                  borderRadius: 16,
                  borderWidth: 3,
                  borderColor: right ? play.green : 'transparent',
                  backgroundColor: accent.soft as string,
                  opacity: reveal && !right ? 0.55 : 1,
                }}
              >
                <View style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: accent.ink, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: play.onAccent, fontWeight: '700' }}>{option.label}</Text>
                </View>
                <AppText role="body" style={{ flex: 1, color: c.text, fontWeight: '500' }}>{option.text}</AppText>
                {count !== undefined ? <Text style={{ color: c.text, fontWeight: '700' }}>{share}{count}</Text> : null}
              </View>
            );
          })}
        </View>
      )}
      {reveal ? (
        <Label muted style={{ textAlign: 'center' }}>
          {!reveal.answeredCount
            ? t('Nobody answered this one.')
            : poll
            ? votersLabel(reveal.answeredCount)
            : reveal.answeredCount === 1
            ? t('{correct} of 1 answer correct', { correct: reveal.correctCount })
            : t('{correct} of {total} answers correct', { correct: reveal.correctCount, total: reveal.answeredCount })}
        </Label>
      ) : null}
    </>
  );
}

function HostLive({ view, act, now }: { view: HostView; act: Act; now: () => number }) {
  const c = usePalette();
  const media = useSlideMedia(view);
  const [busy, setBusy] = useState(false);
  const q = view.question;
  const type = q?.type ?? 'SINGLE_CHOICE';
  const run = async (action: string, data: Record<string, unknown> = { expectedVersion: view.stateVersion }) => {
    setBusy(true);
    await attempt(() => act(action, data));
    setBusy(false);
  };
  const slide = (action: SlideAction) =>
    void run('game-session-slide', { slideId: q?.sessionQuestionId, action });
  const paused = !!view.timing.pausedAt;
  const poll = type === 'POLL';
  const asking = view.state === 'QUESTION_ACTIVE';
  const last = !!q && q.index + 1 >= view.slideCount;
  const podium = type === 'LEADERBOARD' ? view.slideState.podiumStep ?? PODIUM_DONE : PODIUM_DONE;
  const revealing = podium < PODIUM_DONE;
  const video = view.slideState.video?.status ?? 'idle';
  const countdown = type === 'TITLE' && q ? readContent('TITLE', q.content).countdownSeconds : 0;
  const caption = type === 'IMAGE' && q ? readContent('IMAGE', q.content).caption : '';
  const captionHidden = view.slideState.captionShown === false;
  const canPause = view.settings.allowPause !== false && !asking && !revealing;
  const left = useSecondsLeft(asking ? view.timing.questionEndsAt : null, now);
  const autoNext = useSecondsLeft(asking || paused ? null : view.timing.phaseEndsAt, now);
  const extra = { flexGrow: 1 } as const;
  return (
    <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
        <Label muted>{q ? t('Slide {number} of {total}', { number: q.index + 1, total: view.slideCount }) : ''}</Label>
        <Label muted>
          {paused
            ? t('Paused')
            : autoNext
            ? t('Moving on in {seconds}s', { seconds: autoNext })
            : view.playerCount === 1
            ? t('1 player')
            : t('{count} players', { count: view.playerCount })}
        </Label>
      </View>
      <HostStage
        view={view}
        media={media}
        now={now}
        onVideoEnded={view.isHost && video === 'playing' ? () => slide('VIDEO_ENDED') : undefined}
      />
      {asking ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
          {view.players.map(p => (
            <View key={p.participantId} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: space.sm, paddingLeft: 3, paddingVertical: 3, borderRadius: 16, borderWidth: 1, borderColor: c.line }}>
              <PlayerBadge player={p} size={24} />
              <AppText role="caption" style={{ color: c.text }}>{p.name}</AppText>
            </View>
          ))}
        </View>
      ) : null}
      {view.isHost ? (
        <View style={{ gap: space.sm }}>
          {/* What this slide can do, and nothing else. */}
          {view.state === 'PRESENTING' && !paused ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {type === 'VIDEO' ? (
                <>
                  <Button testID="host-video" style={extra} disabled={busy} onPress={() => slide(video === 'playing' ? 'VIDEO_PAUSE' : 'VIDEO_PLAY')}>
                    {video === 'playing' ? t('Pause video') : video === 'paused' ? t('Resume video') : t('Play video')}
                  </Button>
                  {video !== 'idle' ? (
                    <Button secondary style={extra} disabled={busy} onPress={() => slide('VIDEO_RESTART')}>
                      {t('Restart')}
                    </Button>
                  ) : null}
                </>
              ) : null}
              {caption ? (
                <Button secondary testID="host-caption" style={extra} disabled={busy} onPress={() => slide(captionHidden ? 'CAPTION_SHOW' : 'CAPTION_HIDE')}>
                  {captionHidden ? t('Show caption') : t('Hide caption')}
                </Button>
              ) : null}
              {view.canGoBack ? (
                <Button secondary style={extra} disabled={busy} onPress={() => void run('game-session-previous')}>
                  {t('Previous slide')}
                </Button>
              ) : null}
            </View>
          ) : null}
          {asking && left !== 0 && (poll || view.settings.revealMode === 'MANUAL') ? (
            <Button secondary testID="host-close" disabled={busy} onPress={() => void run('game-session-close')}>
              {poll ? t('Close the poll') : t('Stop answers')}
            </Button>
          ) : null}
          {asking ? (
            <Button testID="host-reveal" disabled={busy} onPress={() => void run('game-session-reveal')}>
              {poll ? t('Show the results') : t('Reveal answer')}
            </Button>
          ) : revealing ? (
            <>
              <Button testID="host-podium" disabled={busy} onPress={() => slide('PODIUM_NEXT')}>
                {podium >= 3 ? t('Show the full ranking') : t('Reveal the next place')}
              </Button>
              <Button secondary disabled={busy} onPress={() => slide('PODIUM_ALL')}>
                {t('Show everything')}
              </Button>
            </>
          ) : countdown && !view.timing.phaseEndsAt ? (
            <Button testID="host-countdown" disabled={busy || paused} onPress={() => slide('COUNTDOWN')}>
              {t('Start the countdown')}
            </Button>
          ) : (
            <Button testID="host-next" disabled={busy || paused} onPress={() => void run('game-session-next')}>
              {last
                ? view.state === 'LEADERBOARD' || !view.questionCount
                  ? t('Finish game')
                  : t('Final standings')
                : view.leaderboardNext
                ? t('Show leaderboard')
                : t('Next')}
            </Button>
          )}
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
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
          <Players view={view} act={act} />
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
        <Label heading>{t('Players')}</Label>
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
          <AppText role="secondary" tone="muted">
            {t('Off with random names: a familiar character would give players away.')}
          </AppText>
        ) : null}
        <Toggle
          label={t('Lock lobby')}
          value={view.lobby.locked}
          onChange={value => void attempt(() => act(value ? 'game-lobby-lock' : 'game-lobby-unlock'))}
        />
        <AppText role="secondary" tone="muted">
          {t('Applies right away. Players already in the game can always rejoin.')}
        </AppText>
        <Toggle label={t('Lock the lobby automatically when the game starts')} value={s.autoLockOnStart !== false} onChange={value => lobby && void change({ autoLockOnStart: value })} />
      </Card>
      <AppText role="secondary" tone="muted">
        {t('More settings are on the web.')}
      </AppText>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export function GameResults({ id, navigate }: { id: string; navigate: Navigate }) {
  const { games, gameAction } = useClient();
  const { wide } = useLayout();
  const [blocking, setBlocking] = useState(false);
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
          <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap', justifyContent: 'center' }}>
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
      <Label heading>{t('Your game')}</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
        <Stat label={t('Score')} value={results.me.stats.score.toLocaleString()} />
        <Stat label={t('Accuracy')} value={`${Math.round(results.me.stats.accuracy * 100)}%`} />
        <Stat label={t('Best streak')} value={String(results.me.stats.bestStreak)} />
        <Stat label={t('Rank')} value={`#${results.me.rank}`} />
      </View>
    </Card>
  ) : null;
  const polls = results.polls?.length ? (
    <Card>
      <Label heading>{t('Polls')}</Label>
      {results.polls.map(poll => (
        <View key={poll.index} style={{ gap: space.sm }}>
          <Label>{poll.prompt}</Label>
          <PollResults
            options={poll.options.map((o, i) => ({ id: String(i), label: OPTION_LABELS[i], text: o.text }))}
            votes={Object.fromEntries(poll.options.map((o, i) => [String(i), o.votes]))}
            voterCount={poll.answeredCount}
          />
        </View>
      ))}
    </Card>
  ) : null;
  const rankings = (
    <Card>
      <Label heading>{t('Final rankings')}</Label>
      <Standings rows={results.standings} />
      {results.identities && results.standings.length ? (
        <ManagePlayers
          over
          players={results.standings.map(row => ({
            id: row.participantId,
            name: row.name,
            realName: results.identities?.find(p => p.participantId === row.participantId)?.memberName ?? row.name,
          }))}
          busy={blocking}
          onRemove={async (participantId, block) => {
            setBlocking(true);
            const done = await attempt(() => gameAction('game-session-remove', id, { participantId, block }));
            setBlocking(false);
            return done;
          }}
        />
      ) : null}
    </Card>
  );
  return (
    <ScrollView contentContainerStyle={styles.content}>
      {wide ? (
        <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: space.lg }}>
            {podium}
            {mine}
          </View>
          <View style={{ flex: 1, gap: space.lg }}>
            {rankings}
            {polls}
          </View>
        </View>
      ) : (
        <>
          {podium}
          {mine}
          {rankings}
          {polls}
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
      <AppText role="caption" style={{ color: c.muted }}>{label}</AppText>
      <AppText role="title" style={{ color: c.text, fontWeight: '700' }}>{value}</AppText>
    </View>
  );
}

