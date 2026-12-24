import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { AppText, EmptyState, Skeleton, usePull } from '../components';
import { useLocale, t } from '../i18n';
import { Icon } from '../icons';
import { dayLabel } from '../labels';
import { threadRows, type ThreadRow } from '../model';
import { CONTENT_WIDTH, elevation, radius, space, TARGET, usePalette } from '../theme';
import type { ChatMessage } from '../types';
import { MessageBubble } from './MessageBubble';
import { useFollowEnd } from './useFollowEnd';

function DaySeparator({ label }: { label: string }) {
  const c = usePalette();
  const line = <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingVertical: space.md,
      }}
    >
      {line}
      <AppText role="caption" tone="muted" accessibilityRole="header">
        {label}
      </AppText>
      {line}
    </View>
  );
}

/** The messages of family chat or of one private conversation. */
export const MessageList = React.memo(function List({
  messages,
  live = true,
  loading,
  onRefresh,
  emptyTitle,
  emptyBody,
  showSenders = true,
  focus,
  onOptions,
  onReact,
}: {
  messages: ChatMessage[];
  /** Off for the pinned and saved lists, which are read from the top. */
  live?: boolean;
  /** Nothing has arrived yet. */
  loading: boolean;
  onRefresh: () => Promise<unknown>;
  emptyTitle: string;
  emptyBody: string;
  showSenders?: boolean;
  /** The message a notification led to: opens there instead of at the end. */
  focus?: string;
  /** Opens a message's actions. Left out where there are none. */
  onOptions?: (message: ChatMessage) => void;
  onReact?: (message: ChatMessage, emoji: string) => void;
}) {
  useLocale();
  const c = usePalette();
  const [unseen, setUnseen] = useState(false);
  const seen = useCallback(() => setUnseen(false), []);
  const { list, following, seeking, follow, toEnd, scrollProps } = useFollowEnd<ThreadRow>(seen);
  const pull = usePull(onRefresh);
  const rows = useMemo(() => threadRows(messages), [messages]);

  const newest = messages[messages.length - 1];
  const previous = useRef(newest);
  useEffect(() => {
    const before = previous.current;
    if (!live || !newest) return;
    previous.current = newest;
    if (!before || newest.id === before.id) return;
    if (newest.pending) {
      // What I just sent is always worth going to, whatever this clock says.
      follow();
      toEnd();
      return;
    }
    // An older message can become the last one when the newest is deleted.
    if (newest.createdAt <= before.createdAt) return;
    if (!newest.isMine && !following.current) setUnseen(true);
  }, [live, newest, follow, following, toEnd]);
  useEffect(() => {
    if (live) follow();
    setUnseen(false);
  }, [live, follow]);

  const [marked, setMarked] = useState<string | null>(null);
  const sought = useRef(focus);
  const tries = useRef({ left: 0, measured: 0 });
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const arrive = useCallback(() => {
    seeking.current = false;
    clearTimeout(later.current);
    later.current = setTimeout(() => setMarked(null), 4000);
  }, [seeking]);
  const goTo = useCallback(
    (index: number) => {
      const jump = () => list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
      clearTimeout(later.current);
      // Rows are measured as they appear, so this can take a few steps. One
      // that fails starts the next, in place of the last look set here.
      later.current = setTimeout(() => {
        if (!seeking.current) return arrive();
        later.current = setTimeout(() => {
          if (seeking.current) jump();
          arrive();
        }, 300);
        jump();
      }, 80);
    },
    [list, seeking, arrive],
  );
  useEffect(() => () => clearTimeout(later.current), []);
  // After the effect above, which starts at the end.
  useEffect(() => {
    if (!sought.current || !live) return;
    following.current = false;
    seeking.current = true;
    if (!rows.length) return;
    const index = rows.findIndex(row => row.message.id === sought.current);
    if (index >= 0) {
      setMarked(sought.current);
      goTo(index);
    } else {
      // Deleted for good, or too far back.
      follow();
      toEnd();
    }
    sought.current = undefined;
  }, [rows, live, following, seeking, follow, toEnd, goTo]);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        // The other lists start at their top, not where this one was left.
        key={live ? 'live' : 'filtered'}
        ref={list}
        data={rows}
        // Opens at the end, so the usual ten from the top would only flash by.
        initialNumToRender={40}
        // A linked message can be far down: get there in a few big steps.
        maxToRenderPerBatch={marked ? 60 : 10}
        keyExtractor={row => row.message.id}
        contentContainerStyle={{
          width: '100%',
          maxWidth: CONTENT_WIDTH,
          alignSelf: 'center',
          paddingHorizontal: space.lg,
          paddingBottom: space.md,
          flexGrow: 1,
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            {...pull}
            colors={[c.primary]}
            progressBackgroundColor={c.surface}
          />
        }
        {...scrollProps}
        onScrollToIndexFailed={({ index, averageItemLength, highestMeasuredFrameIndex }) => {
          // A slow phone may take its time, as long as it gets further.
          if (highestMeasuredFrameIndex > tries.current.measured)
            tries.current = { left: 40, measured: highestMeasuredFrameIndex };
          else if (--tries.current.left < 0) return arrive();
          list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
          goTo(index);
        }}
        onContentSizeChange={live ? toEnd : undefined}
        onLayout={live ? toEnd : undefined}
        ListEmptyComponent={
          loading ? (
            <View style={{ paddingTop: space.lg }}>
              <Skeleton rows={4} />
            </View>
          ) : (
            <EmptyState icon="chat" title={emptyTitle} body={emptyBody} />
          )
        }
        extraData={marked}
        renderItem={({ item: row }) => (
          <>
            {row.opensDay ? <DaySeparator label={dayLabel(row.message.createdAt)} /> : null}
            <MessageBubble
              row={row}
              showSender={showSenders}
              marked={marked === row.message.id}
              onOptions={onOptions}
              onReact={onReact}
            />
          </>
        )}
      />
      {unseen && live ? (
        <View
          pointerEvents="box-none"
          style={{ position: 'absolute', left: 0, right: 0, bottom: space.sm, alignItems: 'center' }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('New messages')}
            accessibilityLiveRegion="polite"
            testID="new-messages"
            onPress={() => {
              setUnseen(false);
              follow();
              toEnd();
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.sm,
              minHeight: TARGET,
              paddingHorizontal: space.lg,
              borderRadius: radius.full,
              backgroundColor: c.primary,
              elevation: elevation.fab,
            }}
          >
            <AppText role="secondary" style={{ color: c.onPrimary, fontWeight: '600' }}>
              {t('New messages')}
            </AppText>
            <Icon name="chevron-down" color={c.onPrimary} size={16} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});
