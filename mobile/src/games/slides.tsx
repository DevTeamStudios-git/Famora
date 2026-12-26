import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import { useClient } from '../client';
import {
  PODIUM_DONE,
  readContent,
  type SlideBackground,
  type SlideType,
  type TitleTemplate,
} from '../builder';
import { AppText } from '../components';
import { t } from '../i18n';
import { usePalette } from '../ui';
import { radius, space } from '../theme';
import { QuizAvatar } from './QuizAvatar';
import { PlayerBadge, QuizoraMark, Standings } from './parts';
import { PinMap, type MapMarker } from './pin-map';
import { ANSWER_ACCENTS, useLayout, usePlay } from './theme';
import type { QuestionView, SessionView, SlideMedia, StandingRow } from './types';
import { useSecondsLeft } from './useGame';
import { VideoPlayer } from './video';

// Title, image and video slides, poll results and the podium, for players
// and hosts. The live game and the builder's preview both use them.

export const NO_MEDIA: SlideMedia = { url: null, videoUrl: null, optionUrls: {} };

/** Short-lived links for the live slide's pictures and video. */
export function useSlideMedia(view: SessionView): SlideMedia & { loading: boolean } {
  const { games } = useClient();
  const [media, setMedia] = useState<{ key: string; value: SlideMedia } | null>(null);
  const q = view.question;
  const source = q?.type === 'VIDEO' ? readContent('VIDEO', q.content).source : null;
  const key = q && (q.imagePath || source?.kind === 'upload' || q.options.some(o => o.hasImage)) ? q.sessionQuestionId : null;
  useEffect(() => {
    if (!key) return;
    let live = true;
    games
      .media(view.sessionId)
      .then(value => live && setMedia({ key, value }))
      .catch(() => live && setMedia({ key, value: NO_MEDIA }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, view.sessionId]);
  const ready = !!key && media?.key === key;
  return { ...(ready ? media.value : NO_MEDIA), loading: !!key && !ready };
}

/** Text and panel colours for a slide's background. */
function useSurface(background: SlideBackground) {
  const play = usePlay();
  return background === 'stage' ? { bg: play.stage, fg: play.stageText } : { bg: play[background], fg: play.onAccent };
}

/** Original art for each title template (the web's, redrawn for the app). */
export function TitleArt({ template, color, height }: { template: TitleTemplate; color: string; height: number }) {
  const play = usePlay();
  const line = { stroke: color, strokeWidth: 5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const art: Record<TitleTemplate, React.ReactNode> = {
    night: (
      <>
        <Path d="M170 26a34 34 0 1 0 22 58 27 27 0 0 1-22-58z" fill={play.amber} />
        <G rotation={-10} origin="70, 110">
          <Rect x={34} y={66} width={66} height={88} rx={12} fill={play.coral} />
          <Path d="M54 112l10 10 18-22" {...line} stroke="#fff" />
        </G>
        <G rotation={9} origin="130, 120">
          <Rect x={98} y={76} width={66} height={88} rx={12} fill={play.teal} />
          <Circle cx={131} cy={118} r={13} {...line} stroke="#fff" />
        </G>
        <Circle cx={28} cy={40} r={4} fill={color} />
        <Circle cx={98} cy={28} r={3} fill={color} />
      </>
    ),
    lab: (
      <>
        <Ellipse cx={120} cy={100} rx={98} ry={36} {...line} opacity={0.45} rotation={-18} origin="120, 100" />
        <Path d="M104 36h32M110 36v38l-32 62a12 12 0 0 0 11 18h62a12 12 0 0 0 11-18l-32-62V36" {...line} />
        <Path d="M92 118h56l13 25a5 5 0 0 1-5 8H84a5 5 0 0 1-5-8z" fill={play.amber} />
        <Circle cx={112} cy={104} r={6} fill={color} />
        <Circle cx={212} cy={68} r={9} fill={play.coral} />
        <Circle cx={30} cy={132} r={7} fill={color} />
      </>
    ),
    atlas: (
      <>
        <Circle cx={104} cy={98} r={62} {...line} />
        <Path d="M42 98h124M104 36c-34 34-34 90 0 124M104 36c34 34 34 90 0 124" {...line} opacity={0.5} />
        <Path d="M70 124c30 14 62 2 84-38" {...line} strokeDasharray="1 13" stroke={play.amber} strokeWidth={7} />
        <Path d="M160 84V34" {...line} />
        <Path d="M160 36l38 12-38 14z" fill={play.coral} />
      </>
    ),
    cup: (
      <>
        <Path d="M78 38h84v38a42 42 0 0 1-84 0z" fill={play.coral} />
        <Path d="M78 50H52c0 28 12 40 34 42M162 50h26c0 28-12 40-34 42" {...line} />
        <Path d="M120 118v24M92 154h56" {...line} />
        <Path d="M120 54l6 13 14 2-10 10 2 14-12-7-12 7 2-14-10-10 14-2z" fill="#fff" />
      </>
    ),
  };
  return (
    <Svg viewBox="0 0 240 176" height={height} width={(height * 240) / 176} importantForAccessibility="no-hide-descendants">
      {art[template]}
    </Svg>
  );
}

type SlideProps = { view: SessionView; media: SlideMedia & { loading?: boolean }; now: () => number };

export function TitleSlide({ view, media, now }: SlideProps) {
  const { fontScale } = usePalette();
  const { wide } = useLayout();
  const q = view.question!;
  const c = readContent('TITLE', q.content);
  const { bg, fg } = useSurface(media.url ? 'stage' : c.background);
  const left = useSecondsLeft(c.countdownSeconds ? view.timing.phaseEndsAt : null, now);
  const me = view.role === 'PARTICIPANT' ? view.me : null;
  const text = (size: number, weight: '400' | '600' | '700', opacity = 1) => ({
    color: fg,
    fontSize: size * fontScale,
    lineHeight: size * 1.25 * fontScale,
    fontWeight: weight,
    opacity,
    textAlign: 'center' as const,
  });
  return (
    <View testID="slide-title" style={{ minHeight: wide ? 260 : 400, borderRadius: radius.panel, overflow: 'hidden', backgroundColor: bg, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md }}>
      {media.url ? (
        <>
          <Image source={{ uri: media.url }} resizeMode="cover" accessibilityIgnoresInvertColors style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
          <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(15,22,34,0.7)' }} />
        </>
      ) : null}
      {left ? (
        <Text accessibilityRole="timer" accessibilityLiveRegion="assertive" style={text(110, '700')}>
          {left}
        </Text>
      ) : (
        <>
          {me?.avatar ? (
            <QuizAvatar avatar={me.avatar} variant="full" size={96} />
          ) : media.url ? null : (
            <TitleArt template={c.template} color={fg} height={wide ? 110 : 130} />
          )}
          <Text accessibilityRole="header" style={text(wide ? 34 : 29, '700')}>{q.prompt}</Text>
          {c.subtitle ? <Text style={text(17, '600', 0.92)}>{c.subtitle}</Text> : null}
          {q.description ? <Text style={text(15, '400', 0.85)}>{q.description}</Text> : null}
          {c.showHost ? <Text style={text(14, '400', 0.85)}>{t('Hosted by {name}', { name: view.hostName })}</Text> : null}
          {me ? (
            <View style={{ backgroundColor: 'rgba(0,0,0,0.2)', borderRadius: radius.full, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
              <Text style={text(15, '600')}>{c.message || t('Get ready! The host starts soon.')}</Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

export function ImageSlide({ view, media }: SlideProps) {
  const { height, wide } = useLayout();
  const q = view.question!;
  const c = readContent('IMAGE', q.content);
  const behind = c.fit === 'background';
  const { bg, fg } = useSurface(behind ? 'stage' : c.background);
  const caption = view.slideState.captionShown !== false ? c.caption : '';
  // The picture's own shape decides the height, so nothing is cropped.
  const [ratio, setRatio] = useState(4 / 3);
  useEffect(() => {
    if (media.url) Image.getSize(media.url, (w, h) => h && setRatio(w / h), () => {});
  }, [media.url]);
  const words =
    q.prompt || q.description || caption || c.attribution ? (
      <View style={{ padding: space.lg, gap: space.xs, backgroundColor: behind ? 'rgba(0,0,0,0.6)' : undefined }}>
        {q.prompt ? <AppText role="title" accessibilityRole="header" style={{ color: fg, fontWeight: '700' }}>{q.prompt}</AppText> : null}
        {q.description ? <AppText role="body" style={{ color: fg, opacity: 0.9 }}>{q.description}</AppText> : null}
        {caption ? <AppText role="body" style={{ color: fg, fontWeight: '500' }}>{caption}</AppText> : null}
        {c.attribution ? <AppText role="caption" style={{ color: fg, opacity: 0.7 }}>{t('Image: {credit}', { credit: c.attribution })}</AppText> : null}
      </View>
    ) : null;
  const label = q.prompt || caption || t('Picture shown by the host');
  return (
    <View testID="slide-image" style={{ borderRadius: radius.panel, overflow: 'hidden', backgroundColor: bg, justifyContent: 'flex-end', minHeight: behind ? Math.min(460, height * 0.6) : undefined }}>
      {media.url ? (
        <Image
          source={{ uri: media.url }}
          accessibilityLabel={label}
          accessibilityIgnoresInvertColors
          resizeMode={behind ? 'cover' : 'contain'}
          style={
            behind
              ? { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }
              : { width: '100%', aspectRatio: ratio, maxHeight: Math.max(200, height * (wide ? 0.55 : 0.6)) }
          }
        />
      ) : (
        <View style={{ height: 220 }} />
      )}
      {words}
    </View>
  );
}

export function VideoSlide({ view, media, now, onEnded }: SlideProps & { onEnded?: () => void }) {
  const play = usePlay();
  const q = view.question!;
  const c = readContent('VIDEO', q.content);
  const player = view.role === 'PARTICIPANT';
  const follow = !player || c.hostControlled;
  const status = view.slideState.video?.status ?? 'idle';
  const [failed, setFailed] = useState(false);
  return (
    <View testID="slide-video" style={{ borderRadius: radius.panel, backgroundColor: play.stage, padding: space.md, gap: space.sm }}>
      <VideoPlayer
        source={c.source}
        uploadUrl={media.videoUrl}
        loadingUrl={!!media.loading}
        title={q.prompt}
        video={view.slideState.video}
        now={now}
        role={player ? 'player' : 'host'}
        follow={follow}
        controls={player && (c.playerControls || !c.hostControlled)}
        onEnded={onEnded}
        onFailed={setFailed}
      />
      {q.prompt ? <AppText role="title" accessibilityRole="header" style={{ color: play.stageText, fontWeight: '700' }}>{q.prompt}</AppText> : null}
      {q.description ? <AppText role="body" style={{ color: play.stageMuted }}>{q.description}</AppText> : null}
      {follow && !failed && status !== 'playing' ? (
        <AppText role="secondary" accessibilityLiveRegion="polite" style={{ color: play.stageMuted }}>
          {status === 'ended'
            ? t('The video is over.')
            : status === 'paused'
            ? t('The host paused the video.')
            : player
            ? t('The host starts the video.')
            : t('Press Play to start the video for everyone.')}
        </AppText>
      ) : null}
    </View>
  );
}

/** The map with the right spot, its circle and everyone's pins. */
export function RevealedMap({ view, media }: { view: SessionView; media: SlideMedia }) {
  const { height } = useLayout();
  const pin = view.reveal?.pin;
  if (!pin || !media.url) return null;
  const pins: MapMarker[] = pin.pins.map(p => ({ x: p.x, y: p.y, inside: p.inside, kind: p.isYou ? 'mine' : 'other' }));
  return (
    <PinMap
      testID="revealed-map"
      uri={media.url}
      label={view.question?.prompt ?? ''}
      maxHeight={height * 0.55}
      circle={{ target: pin.target, radius: pin.radius }}
      // Your own pin is drawn last, over the others.
      markers={[...pins.filter(m => m.kind === 'other'), { ...pin.target, kind: 'target' }, ...pins.filter(m => m.kind === 'mine')]}
    />
  );
}

/** Bars with counts and shares of the people who voted. */
export function PollResults({
  options,
  votes,
  voterCount,
  voters,
  mine = [],
}: {
  options: Pick<QuestionView['options'][number], 'id' | 'label' | 'text'>[];
  votes: Record<string, number>;
  voterCount: number;
  voters?: Record<string, string[]> | null;
  mine?: string[];
}) {
  const c = usePalette();
  const play = usePlay();
  const most = Math.max(1, ...options.map(o => votes[o.id] ?? 0));
  return (
    <View style={{ gap: space.sm }}>
      {options.map((o, i) => {
        const accent = ANSWER_ACCENTS[i % ANSWER_ACCENTS.length];
        const count = votes[o.id] ?? 0;
        const share = voterCount ? Math.round((count / voterCount) * 100) : 0;
        const countText = count === 1 ? t('1 vote') : t('{count} votes', { count });
        return (
          <View key={o.id} accessible accessibilityLabel={`${o.text}, ${share}%, ${countText}`} style={{ backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, borderRadius: 16, padding: space.md, gap: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <View style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: play[accent], alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: play.onAccent, fontWeight: '700' }}>{o.label}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <AppText role="body" style={{ color: c.text, fontWeight: '500' }}>{o.text}</AppText>
                {mine.includes(o.id) ? <AppText role="caption" style={{ color: c.muted }}>{t('Your vote')}</AppText> : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText role="body" style={{ color: c.text, fontWeight: '700' }}>{share}%</AppText>
                <AppText role="caption" style={{ color: c.muted }}>{countText}</AppText>
              </View>
            </View>
            <View style={{ height: 10, borderRadius: 5, backgroundColor: play[`${accent}Soft`], overflow: 'hidden' }}>
              <View style={{ height: 10, borderRadius: 5, width: `${(count / most) * 100}%`, backgroundColor: play[accent] }} />
            </View>
            {voters?.[o.id]?.length ? <AppText role="secondary" style={{ color: c.muted }}>{voters[o.id].join(', ')}</AppText> : null}
          </View>
        );
      })}
    </View>
  );
}

const LEDGES = [
  { rank: 2, height: 92, accent: 'teal' },
  { rank: 1, height: 138, accent: 'amber' },
  { rank: 3, height: 58, accent: 'coral' },
] as const;

const CONFETTI = Array.from({ length: 36 }, (_, i) => ({
  left: `${(i * 37) % 100}%` as const,
  // When each piece starts and lands, as shares of one fall.
  from: ((i * 53) % 24) / 60,
  accent: ANSWER_ACCENTS[i % ANSWER_ACCENTS.length],
  turn: (i * 47) % 360,
}));

/** Falls twice over the podium, then is gone. Never shown with reduced motion. */
function Confetti() {
  const play = usePlay();
  const { height } = useWindowDimensions();
  const fall = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let disposed = false;
    const animation = Animated.loop(
      Animated.timing(fall, { toValue: 1, duration: 5000, easing: Easing.linear, useNativeDriver: true }),
      { iterations: 2 },
    );
    AccessibilityInfo.isReduceMotionEnabled().then(
      reduced => {
        if (disposed || reduced) return;
        setShown(true);
        animation.start(({ finished }) => {
          if (finished && !disposed) setShown(false);
        });
      },
      () => undefined,
    );
    return () => {
      disposed = true;
      animation.stop();
    };
  }, [fall]);
  if (!shown) return null;
  return (
    <View testID="confetti" pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {CONFETTI.map((piece, i) => {
        const range = { inputRange: [piece.from, piece.from + 0.6], extrapolate: 'clamp' as const };
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              top: -16,
              left: piece.left,
              width: 6,
              height: 12,
              borderRadius: 2,
              backgroundColor: play[piece.accent],
              transform: [
                { translateY: fall.interpolate({ ...range, outputRange: [0, height * 0.9] }) },
                { rotate: fall.interpolate({ ...range, outputRange: [`${piece.turn}deg`, `${piece.turn + 540}deg`] }) },
              ],
            }}
          />
        );
      })}
    </View>
  );
}

/** The final leaderboard. Places not revealed yet never reach the phone. */
export function Podium({ view }: { view: SessionView }) {
  const play = usePlay();
  const { wide } = useLayout();
  const q = view.question!;
  const c = readContent('LEADERBOARD', q.content);
  const rows = view.standings ?? [];
  const done = (view.slideState.podiumStep ?? PODIUM_DONE) >= PODIUM_DONE;
  const celebrate = c.confetti && view.settings.animations !== false && rows.some(r => r.rank === 1);
  const mine = rows.find(r => r.isYou);
  const rest = rows.filter(r => r.rank > 3);
  const list = c.size === 0 ? rest : rest.slice(0, Math.max(0, c.size - 3));
  if (done && mine && mine.rank > 3 && !list.includes(mine)) list.push(mine);
  const person = (row: StandingRow, small: boolean, first: boolean) => (
    <View key={row.participantId} style={{ alignItems: 'center', maxWidth: '100%' }}>
      {row.avatar ? <QuizAvatar avatar={row.avatar} variant="full" size={small ? 44 : first ? 84 : 66} /> : <PlayerBadge player={row} size={small ? 36 : 56} />}
      <AppText role="secondary" numberOfLines={1} style={{ color: play.stageText, fontWeight: '700' }}>{row.name}</AppText>
      <AppText role="secondary" style={{ color: play.stageMuted }}>{t('{points} points', { points: row.score.toLocaleString() })}</AppText>
    </View>
  );
  return (
    <View style={{ gap: space.md }}>
      <View testID="slide-podium" style={{ borderRadius: radius.panel, overflow: 'hidden', backgroundColor: play.stage, paddingTop: space.lg, paddingHorizontal: space.sm }}>
        {celebrate ? <Confetti /> : null}
        <View style={{ alignItems: 'center', gap: 2 }}>
          {view.role === 'HOST' ? <QuizoraMark size={20} color={play.stageText} /> : null}
          <AppText role="title" accessibilityRole="header" style={{ color: play.stageText, fontWeight: '700', textAlign: 'center' }}>
            {q.prompt || t('Final standings')}
          </AppText>
          {q.description ? <AppText role="secondary" style={{ color: play.stageMuted, textAlign: 'center' }}>{q.description}</AppText> : null}
          <AppText role="body" accessibilityLiveRegion="polite" style={{ color: play.stageText, minHeight: 22 }}>
            {mine ? t('You’re #{rank} of {count}', { rank: mine.rank, count: view.playerCount }) : view.role === 'PARTICIPANT' && !done ? t('Will you be on the podium?') : ''}
          </AppText>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, minHeight: wide ? 250 : 300, alignSelf: 'center', width: '100%', maxWidth: 560 }}>
          {LEDGES.map(({ rank, height, accent }) => {
            const people = rows.filter(r => r.rank === rank);
            return (
              <View key={rank} style={{ flex: 1, alignItems: 'center' }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs, marginBottom: 6 }}>
                  {people.slice(0, 3).map(row => person(row, people.length > 1, rank === 1))}
                </View>
                <View accessibilityLabel={`${t('Place')} ${rank}`} style={{ height: wide ? height * 0.75 : height, width: '100%', borderTopLeftRadius: 10, borderTopRightRadius: 10, backgroundColor: play[accent], alignItems: 'center', paddingTop: 6 }}>
                  <AppText role="title" style={{ color: play.onAccent, fontWeight: '800' }}>{rank}</AppText>
                </View>
              </View>
            );
          })}
        </View>
      </View>
      {done && list.length ? <Standings rows={list} /> : null}
    </View>
  );
}

/** A tiny drawing of each slide type, for menus and thumbnails. */
export function SlideMini({ type, width }: { type: SlideType; width: number }) {
  const play = usePlay();
  const c = usePalette();
  const heading = <Rect x={22} y={10} width={52} height={6} rx={3} fill={c.muted} />;
  const tiles = (marked: number[], two = false) =>
    Array.from({ length: two ? 2 : 4 }, (_, i) => {
      const x = 8 + (i % 2) * 41;
      const y = two ? 32 : 28 + Math.floor(i / 2) * 13;
      return (
        <G key={i}>
          <Rect x={x} y={y} width={39} height={two ? 18 : 11} rx={3} fill={play[ANSWER_ACCENTS[i]]} />
          {marked.includes(i) ? <Circle cx={x + 32} cy={y + (two ? 9 : 5.5)} r={3} fill="#fff" /> : null}
        </G>
      );
    });
  const art: Record<SlideType, React.ReactNode> = {
    SINGLE_CHOICE: <>{heading}{tiles([1])}</>,
    MULTIPLE_SELECT: <>{heading}{tiles([0, 3])}</>,
    TRUE_FALSE: <>{heading}{tiles([0], true)}</>,
    MAP_PIN: (
      <>
        <Path d="M10 40c12-10 20 2 32-8s14-20 30-18l14 4v31a5 5 0 0 1-5 5H15a5 5 0 0 1-5-5z" fill={play.teal} />
        <Path d="M54 36s-9-10-9-17a9 9 0 0 1 18 0c0 7-9 17-9 17z" fill={play.coral} />
        <Circle cx={54} cy={19} r={3.5} fill="#fff" />
      </>
    ),
    PUZZLE: (['blue', 'coral', 'teal'] as const).map((name, i) => <Rect key={name} x={20} y={9 + i * 14} width={56} height={11} rx={3} fill={play[name]} />),
    POLL: ([['teal', 58], ['amber', 34], ['violet', 46]] as const).map(([name, w], i) => <Rect key={name} x={16} y={11 + i * 14} width={w} height={9} rx={4.5} fill={play[name]} />),
    TITLE: (
      <>
        <Rect width={96} height={60} fill={play.stage} />
        <Rect x={18} y={22} width={60} height={8} rx={4} fill="#fff" />
        <Rect x={30} y={36} width={36} height={4} rx={2} fill="#fff" opacity={0.6} />
      </>
    ),
    IMAGE: (
      <>
        <Path d="M14 42l20-18 14 12 10-8 24 18H18a4 4 0 0 1-4-4z" fill={play.blue} />
        <Circle cx={66} cy={18} r={5} fill={play.amber} />
      </>
    ),
    VIDEO: (
      <>
        <Rect x={12} y={8} width={72} height={44} rx={5} fill={play.stage} />
        <Path d="M42 21v18l16-9z" fill="#fff" />
      </>
    ),
    LEADERBOARD: (
      <>
        <Path d="M14 52l3-14h16l3 14zM60 52l3-9h16l3 9z" fill={play.teal} />
        <Path d="M35 52l4-26h18l4 26z" fill={play.amber} />
      </>
    ),
  };
  return (
    <Svg viewBox="0 0 96 60" width={width} height={(width * 60) / 96} importantForAccessibility="no-hide-descendants">
      {art[type]}
    </Svg>
  );
}
