import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { parseAvatar } from '../../avatar';
import { AppText, Avatar, IconButton } from '../../components';
import { t } from '../../i18n';
import { Icon, type IconName } from '../../icons';
import { REACTIONS, REACTION_PAUSE_MS, REACTION_SHOWN_MS, reactionOf, type TableSeat } from '../../table';
import { radius, space, TARGET, usePalette } from '../../theme';
import { PlayerBadge } from '../parts';
import { usePlay } from '../theme';
import type { TableControls } from './useTable';

/** A Quizora character, else the account photo, else an initial. */
export function Face({ name, avatar, imageUrl }: { name: string; avatar: unknown; imageUrl: string | null }) {
  const character = parseAvatar(avatar);
  return character ? (
    <PlayerBadge player={{ name, avatar: character }} size={40} />
  ) : (
    <Avatar name={name} url={imageUrl ?? undefined} size={40} />
  );
}

export function ReactionBubble({ reaction, now }: { reaction: NonNullable<TableSeat['reaction']>; now: () => number }) {
  const c = usePalette();
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const left = Date.parse(reaction.at) + REACTION_SHOWN_MS - now();
    const timer = setTimeout(() => setGone(true), Math.max(0, left));
    return () => clearTimeout(timer);
  }, [reaction.at, now]);
  const shown = reactionOf(reaction.key);
  if (gone || !shown) return null;
  return (
    <View
      accessible
      accessibilityLabel={t(shown.label)}
      style={{ padding: space.sm, borderRadius: radius.full, backgroundColor: c.subtle }}
    >
      <Text style={{ fontSize: 18 }}>{shown.symbol}</Text>
    </View>
  );
}

function seatStatus(seat: TableSeat, table: TableControls): { text: string; icon?: IconName; strong?: boolean } {
  const { view } = table;
  if (view.status === 'FINISHED' && seat.outcome) {
    if (seat.outcome === 'WIN') return { text: t('Winner'), icon: 'check', strong: true };
    return { text: seat.left ? t('Left the game') : seat.outcome === 'DRAW' ? t('Draw') : t('Finished') };
  }
  if (seat.left) return { text: t('Left the game'), icon: 'close' };
  if (!seat.connected) return { text: t('Away'), icon: 'clock' };
  if (view.status === 'ACTIVE')
    return view.turnSeats.includes(seat.seat)
      ? { text: seat.isYou ? t('Your turn') : t('Playing now'), icon: 'play', strong: true }
      : { text: t('Waiting') };
  return seat.ready
    ? { text: t('Ready'), icon: 'check', strong: true }
    : { text: t('Not ready yet'), icon: 'clock' };
}

export function SeatList({ table, onRemove }: { table: TableControls; onRemove?: (seat: TableSeat) => void }) {
  const c = usePalette();
  const play = usePlay();
  const { view } = table;
  const empty = view.status === 'LOBBY' ? view.maxSeats - view.seats.length : 0;
  return (
    <View style={{ gap: space.sm }}>
      {view.seats.map(seat => {
        const status = seatStatus(seat, table);
        const turn = view.turnSeats.includes(seat.seat);
        const name = seat.isYou ? `${seat.name} ${t('(you)')}` : seat.name;
        const host = seat.isHost && view.status === 'LOBBY';
        return (
          <View
            key={seat.id}
            testID={`seat-${seat.seat}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.sm,
              minHeight: 64,
              paddingLeft: space.md,
              paddingRight: space.xs,
              borderRadius: radius.card,
              borderWidth: turn ? 2 : 1,
              borderColor: turn ? play.teal : c.line,
              backgroundColor: c.surface,
            }}
          >
            <View
              accessible
              accessibilityLabel={[name, host ? t('Table host') : '', status.text].filter(Boolean).join(', ')}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md }}
            >
              <Face name={seat.name} avatar={seat.avatar} imageUrl={seat.imageUrl} />
              <View style={{ flex: 1 }}>
                <AppText numberOfLines={1}>{host ? `${name} · ${t('Table host')}` : name}</AppText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  {status.icon ? (
                    <Icon name={status.icon} size={14} color={status.strong ? play.teal : c.muted} />
                  ) : null}
                  <AppText role="secondary" tone="muted" style={status.strong ? { color: play.teal } : undefined}>
                    {status.text}
                  </AppText>
                </View>
              </View>
            </View>
            {seat.reaction ? (
              <ReactionBubble key={seat.reaction.at} reaction={seat.reaction} now={table.now} />
            ) : null}
            {onRemove && !seat.isYou ? (
              <IconButton
                icon="close"
                label={t('Take {name} off the table', { name: seat.name })}
                disabled={table.busy}
                onPress={() => onRemove(seat)}
              />
            ) : null}
          </View>
        );
      })}
      {empty > 0 ? (
        <View
          style={{
            minHeight: TARGET,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: radius.card,
            borderWidth: 1,
            borderStyle: 'dashed',
            borderColor: c.line,
          }}
        >
          <AppText role="secondary" tone="muted">
            {empty === 1 ? t('1 free seat') : t('{count} free seats', { count: empty })}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

export function ReactionBar({ table }: { table: TableControls }) {
  const c = usePalette();
  const [resting, setResting] = useState(false);
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setResting(false), REACTION_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [resting]);
  return (
    <View
      accessibilityLabel={t('Quick reactions')}
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}
    >
      {REACTIONS.map(reaction => (
        <Pressable
          key={reaction.key}
          testID={`react-${reaction.key}`}
          accessibilityRole="button"
          accessibilityLabel={t(reaction.label)}
          accessibilityState={{ disabled: resting }}
          disabled={resting}
          onPress={() => {
            setResting(true);
            void table.act('react', { reaction: reaction.key });
          }}
          style={({ pressed }) => ({
            width: TARGET,
            height: TARGET,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: radius.control,
            backgroundColor: pressed ? c.subtle : 'transparent',
            opacity: resting ? 0.45 : 1,
          })}
        >
          <Text allowFontScaling={false} style={{ fontSize: 24 }}>
            {reaction.symbol}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
