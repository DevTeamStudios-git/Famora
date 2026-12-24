import { useEffect, useRef, useState } from 'react';
import { PanResponder, type GestureResponderEvent } from 'react-native';

const MAX = 5;
const SWIPE = 60;
const DOUBLE_TAP_MS = 280;
export type Zoom = { scale: number; x: number; y: number };
export const WHOLE: Zoom = { scale: 1, x: 0, y: 0 };

/** Keeps a picture between its own size and five times that, and in sight. */
export function limitZoom(next: Zoom, width: number, height: number): Zoom {
  const scale = Math.min(MAX, Math.max(1, next.scale));
  const within = (value: number, size: number) => {
    const room = (size * (scale - 1)) / 2;
    return Math.min(room, Math.max(-room, value)) + 0; // never -0
  };
  return { scale, x: within(next.x, width), y: within(next.y, height) };
}

const spread = ({ nativeEvent: { touches } }: GestureResponderEvent) =>
  touches.length > 1
    ? Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY)
    : 0;

/** Pinch or double-tap to zoom, drag to look around, and swipe for the next picture. */
export function useZoom(onSwipe?: (step: 1 | -1) => void) {
  const [zoom, setZoom] = useState(WHOLE);
  const size = useRef({ width: 0, height: 0 });
  const now = useRef(WHOLE);
  const start = useRef({ zoom: WHOLE, apart: 0, dx: 0, dy: 0 });
  const tapped = useRef(0);
  const swipe = useRef(onSwipe);
  useEffect(() => {
    swipe.current = onSwipe;
  });
  const set = (next: Zoom) => {
    now.current = limitZoom(next, size.current.width, size.current.height);
    setZoom(now.current);
  };
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: event => {
        start.current = { zoom: now.current, apart: spread(event), dx: 0, dy: 0 };
      },
      onPanResponderMove: (event, { dx, dy }) => {
        const apart = spread(event);
        // A finger was added or lifted: go on from here.
        if (Boolean(apart) !== Boolean(start.current.apart))
          start.current = { zoom: now.current, apart, dx, dy };
        const { zoom: from, apart: before, dx: fromX, dy: fromY } = start.current;
        const factor = apart && before ? apart / before : 1;
        if (from.scale * factor === 1) return;
        set({
          scale: from.scale * factor,
          x: from.x * factor + dx - fromX,
          y: from.y * factor + dy - fromY,
        });
      },
      onPanResponderRelease: (_event, { dx, dy }) => {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
          const second = Date.now() - tapped.current < DOUBLE_TAP_MS;
          tapped.current = second ? 0 : Date.now();
          if (second) set(now.current.scale > 1 ? WHOLE : { scale: 2.5, x: 0, y: 0 });
        } else if (now.current.scale === 1 && !start.current.apart && Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy))
          swipe.current?.(dx < 0 ? 1 : -1);
      },
    }),
  );
  return {
    handlers: responder.panHandlers,
    onLayout: ({ nativeEvent: { layout } }: { nativeEvent: { layout: { width: number; height: number } } }) => {
      size.current = layout;
    },
    transform: [{ translateX: zoom.x }, { translateY: zoom.y }, { scale: zoom.scale }],
  };
}
