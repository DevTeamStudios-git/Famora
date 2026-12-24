import { useCallback, useEffect, useRef } from 'react';
import type { FlatList, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** How close to the newest message still counts as reading it, in dp. */
const NEAR_END = 80;
/** How long the list may still be settling after it was moved, in ms. */
const SETTLING = 600;
/**
 * Keeps a message list on its newest message, but only while the reader is
 * there: once they scroll up, new messages no longer move the list.
 *
 * The offset also drops by itself while the list measures its messages, so
 * moving up counts only during a drag, or (for TalkBack and keyboards, which
 * do not drag) when the list has not just been moved from here.
 */
export function useFollowEnd<T>(onEnd: () => void) {
  const list = useRef<FlatList<T>>(null);
  const following = useRef(true);
  /** On while the list looks for one message: passing the end is not reading it. */
  const seeking = useRef(false);
  const dragging = useRef(false);
  const lastOffset = useRef(0);
  const movedAt = useRef(0);
  const again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const toEnd = useCallback(() => {
    const move = () => {
      if (!following.current || seeking.current || dragging.current) return;
      movedAt.current = Date.now();
      // The scroll view knows its real end; the list only estimates it.
      list.current?.getScrollResponder()?.scrollToEnd({ animated: false });
    };
    move();
    // A new size is reported just before the view on screen has grown to it.
    clearTimeout(again.current);
    again.current = setTimeout(move, 80);
  }, []);
  useEffect(() => () => clearTimeout(again.current), []);
  const onScroll = useCallback(
    ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
      const left =
        contentSize.height - layoutMeasurement.height - contentOffset.y;
      if (seeking.current) following.current = false;
      else if (left < NEAR_END) {
        following.current = true;
        onEnd();
      } else if (
        contentOffset.y < lastOffset.current &&
        (dragging.current || Date.now() - movedAt.current > SETTLING)
      )
        following.current = false;
      lastOffset.current = contentOffset.y;
    },
    [onEnd],
  );
  const onScrollBeginDrag = useCallback(() => {
    dragging.current = true;
    // The reader's own finger always wins.
    seeking.current = false;
  }, []);
  const onScrollEndDrag = useCallback(() => {
    dragging.current = false;
  }, []);
  /** Return to the newest message, for example after sending one. */
  const follow = useCallback(() => {
    following.current = true;
    seeking.current = false;
  }, []);
  return {
    list,
    following,
    seeking,
    follow,
    toEnd,
    scrollProps: {
      onScroll,
      onScrollBeginDrag,
      onScrollEndDrag,
      scrollEventThrottle: 16,
    },
  };
}
