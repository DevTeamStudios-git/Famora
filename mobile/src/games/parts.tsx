import React from 'react';
import { Text, TextInput, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Path, Rect, Ellipse } from 'react-native-svg';
import { normalizeGameCode } from '../model';
import { AppText } from '../components';
import { t } from '../i18n';
import { Avatar, Button, Label, radius, usePalette } from '../ui';
import { space } from '../theme';
import { QuizAvatar } from './QuizAvatar';
import { usePlay } from './theme';
import type { PlayerCard, StandingRow } from './types';

export const CODE_LENGTH = 6;
const CODE_CHARS = /[^23456789ABCDEFGHJKMNPQRSTUVWXYZ]/g;

/** The Quizora wordmark, as on the web: a four-colour dial and the name. */
export function QuizoraMark({
  size = 26,
  color,
}: {
  size?: number;
  /** Ink for dark panels; the page's text colour otherwise. */
  color?: string;
}) {
  const c = usePalette();
  const play = usePlay();
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}
      accessible
      accessibilityLabel="Quizora"
    >
      <Svg viewBox="0 0 32 32" width={size} height={size}>
        <Path d="M16 3a13 13 0 0 1 13 13h-6a7 7 0 0 0-7-7z" fill={play.coral} />
        <Path d="M29 16a13 13 0 0 1-13 13v-6a7 7 0 0 0 7-7z" fill={play.teal} />
        <Path d="M16 29A13 13 0 0 1 3 16h6a7 7 0 0 0 7 7z" fill={play.amber} />
        <Path d="M3 16A13 13 0 0 1 16 3v6a7 7 0 0 0-7 7z" fill={play.blue} />
        <Circle cx="16" cy="16" r="3" fill={color ?? c.text} />
      </Svg>
      <Text style={{ color: color ?? c.text, fontSize: size * 0.72, fontWeight: '600' }}>
        Quiz<Text style={{ color: play.coral }}>ora</Text>
      </Text>
    </View>
  );
}

/** A player's character (or initial) in a round badge. */
export function PlayerBadge({
  player,
  size = 40,
}: {
  player: Pick<PlayerCard, 'name' | 'avatar'>;
  size?: number;
}) {
  const play = usePlay();
  if (!player.avatar) return <Avatar name={player.name} size={size} />;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        backgroundColor: play.tealSoft,
        alignItems: 'center',
        justifyContent: 'flex-end',
      }}
    >
      <QuizAvatar avatar={player.avatar} size={size} />
    </View>
  );
}

/** The deep "game table" panel used for lobbies and questions. */
export function Stage({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  const play = usePlay();
  return (
    <View
      style={[
        {
          backgroundColor: play.stage,
          borderRadius: radius.panel,
          padding: space.lg,
          gap: space.sm,
          alignItems: 'center',
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function StageText({
  children,
  size = 15,
  muted,
  bold,
  center = true,
}: {
  children: React.ReactNode;
  size?: number;
  muted?: boolean;
  bold?: boolean;
  center?: boolean;
}) {
  const play = usePlay();
  const c = usePalette();
  return (
    <Text
      style={{
        color: muted ? play.stageMuted : play.stageText,
        fontSize: size * c.fontScale,
        lineHeight: size * 1.3 * c.fontScale,
        fontWeight: bold ? '600' : '400',
        textAlign: center ? 'center' : 'left',
      }}
    >
      {children}
    </Text>
  );
}

/** A small rounded status chip. */
export function Pill({
  children,
  tone = 'stage',
}: {
  children: React.ReactNode;
  tone?: 'stage' | 'amber' | 'plain';
}) {
  const c = usePalette();
  const play = usePlay();
  const colors =
    tone === 'amber'
      ? { bg: play.amberSoft, fg: play.amber }
      : tone === 'plain'
      ? { bg: c.subtle, fg: c.text }
      : { bg: 'rgba(255,255,255,0.1)', fg: play.stageText };
  return (
    <View
      style={{
        backgroundColor: colors.bg,
        borderRadius: 16,
        paddingHorizontal: space.md,
        paddingVertical: 6,
      }}
    >
      <AppText role="secondary" style={{ color: colors.fg, fontWeight: '500' }}>
        {children}
      </AppText>
    </View>
  );
}

/**
 * Six code boxes backed by one hidden field: typing fills them in order,
 * paste works, letters are uppercased and impossible characters dropped.
 */
export function CodeBoxes({
  value,
  onChange,
  onComplete,
  invalid,
}: {
  value: string;
  onChange: (code: string) => void;
  onComplete: (code: string) => void;
  invalid?: boolean;
}) {
  const c = usePalette();
  const play = usePlay();
  return (
    <View>
      <View
        style={{ flexDirection: 'row', gap: 6 }}
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <View
            key={i}
            style={{
              width: 46,
              height: 58,
              marginRight: i === 2 ? 10 : 0,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: invalid
                ? play.coral
                : value[i]
                ? play.teal
                : i === value.length
                ? c.text
                : c.inputLine,
              backgroundColor: c.surface,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AppText role="title" style={{ color: c.text }}>
              {value[i] ?? ''}
            </AppText>
          </View>
        ))}
      </View>
      {/* The real field lies over the boxes, see-through: taps and screen
          readers reach it, and the boxes draw what it holds. */}
      <TextInput
        testID="game-code"
        accessibilityLabel={t('Game code')}
        caretHidden
        selectionColor="transparent"
        underlineColorAndroid="transparent"
        value={value}
        autoFocus
        autoCapitalize="characters"
        autoCorrect={false}
        keyboardType="visible-password"
        maxLength={CODE_LENGTH + 4}
        onChangeText={raw => {
          const next = normalizeGameCode(raw)
            .replace(CODE_CHARS, '')
            .slice(0, CODE_LENGTH);
          onChange(next);
          if (next.length === CODE_LENGTH) onComplete(next);
        }}
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          color: 'transparent',
        }}
      />
    </View>
  );
}

/** A friendly padlock on two game cards: original Quizora art. */
export function LockArt() {
  const play = usePlay();
  return (
    <Svg viewBox="0 0 160 120" width={170} height={128}>
      <Ellipse cx="80" cy="110" rx="52" ry="6" fill="#000" opacity={0.08} />
      <Rect x="22" y="22" width="78" height="62" rx="12" transform="rotate(-8 61 53)" fill={play.amberSoft} stroke={play.amber} strokeWidth={2.5} />
      <Rect x="60" y="18" width="78" height="62" rx="12" transform="rotate(7 99 49)" fill={play.tealSoft} stroke={play.teal} strokeWidth={2.5} />
      <Path d="M64 56v-12a16 16 0 0 1 32 0v12" fill="none" stroke={play.stageMuted} strokeWidth={7} strokeLinecap="round" />
      <Rect x="54" y="54" width="52" height="44" rx="10" fill={play.coral} />
      <Circle cx="80" cy="72" r="6" fill="#fff" />
      <Path d="M80 75v10" stroke="#fff" strokeWidth={5} strokeLinecap="round" />
    </Svg>
  );
}

/** Shown when a game is locked; says nothing about the game itself. */
export function LobbyLocked({
  onTryAgain,
  onBack,
}: {
  onTryAgain: () => void;
  onBack: () => void;
}) {
  const c = usePalette();
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: c.surface,
        borderRadius: radius.panel,
        borderWidth: 1,
        borderColor: c.line,
        padding: space.xl,
        gap: space.md,
        alignItems: 'center',
      }}
    >
      <LockArt />
      <Label large style={{ textAlign: 'center' }}>
        {t('This lobby is locked')}
      </Label>
      <Label style={{ textAlign: 'center' }}>
        {t('Sorry, this game is no longer accepting players.')}
      </Label>
      <AppText role="secondary" tone="muted" style={{ textAlign: 'center' }}>
        {t(
          'The host may open it again in a moment. If you were already playing, you can still rejoin.',
        )}
      </AppText>
      <View style={{ alignSelf: 'stretch', gap: space.sm }}>
        <Button onPress={onTryAgain}>{t('Try again')}</Button>
        <Button secondary onPress={onBack}>
          {t('Back to Playroom')}
        </Button>
      </View>
    </View>
  );
}

/** Ranked players, with the caller highlighted. */
export function Standings({ rows }: { rows: StandingRow[] }) {
  const c = usePalette();
  const play = usePlay();
  return (
    <View style={{ gap: space.sm }}>
      {rows.map(row => (
        <View
          key={row.participantId}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            padding: space.sm,
            borderRadius: radius.card,
            borderWidth: row.isYou ? 2 : 1,
            borderColor: row.isYou ? play.amber : c.line,
            backgroundColor: c.surface,
          }}
        >
          <Text
            style={{
              width: 26,
              textAlign: 'center',
              color: row.rank === 1 ? play.amber : c.muted,
              fontWeight: '700',
            }}
          >
            {row.rank}
          </Text>
          <PlayerBadge player={row} size={36} />
          <AppText role="body"
            numberOfLines={1}
            style={{ flex: 1, color: c.text, fontWeight: '500' }}
          >
            {row.name}
            {row.isYou ? <Text style={{ color: c.muted }}> {t('(you)')}</Text> : null}
          </AppText>
          <AppText role="body" style={{ color: c.text, fontWeight: '700' }}>
            {row.score.toLocaleString()}
          </AppText>
        </View>
      ))}
    </View>
  );
}
