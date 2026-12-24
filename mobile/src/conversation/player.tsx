import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import Video, { type VideoRef } from 'react-native-video';

// One player for every sound in a conversation. It lives beside the list, so a
// sound goes on when its message scrolls away, and only one plays at a time.

export type Track = {
  /** Of the attachment, or of a file still to be sent. */
  id: string;
  uri: string;
  /** Gets a new address when this one has expired. */
  renew?: () => Promise<string | null>;
};
export type Trouble = 'link' | 'format';
type Player = {
  track: Track | null;
  playing: boolean;
  /** Seconds. */
  at: number;
  length: number;
  rate: number;
  trouble: Trouble | null;
};
export const SPEEDS = [1, 1.5, 2];

const EMPTY: Player = { track: null, playing: false, at: 0, length: 0, rate: 1, trouble: null };
let state = EMPTY;
let video: VideoRef | null = null;
/** Whether the address was already renewed since it last worked. */
let renewed = false;
const listeners = new Set<() => void>();
const set = (change: Partial<Player>) => {
  state = { ...state, ...change };
  listeners.forEach(listener => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const usePlayer = () => useSyncExternalStore(subscribe, () => state);

export function toggle(track: Track) {
  if (state.track?.id === track.id && !state.trouble) return set({ playing: !state.playing });
  renewed = false;
  set({ track, playing: true, at: 0, length: 0, trouble: null });
}
export const pause = () => {
  if (state.playing) set({ playing: false });
};
export const stop = () => {
  if (state.track) set({ ...EMPTY, rate: state.rate });
};
export function seek(seconds: number) {
  const at = Math.max(0, Math.min(state.length || seconds, seconds));
  video?.seek(at);
  set({ at });
}
export const nextSpeed = () =>
  set({ rate: SPEEDS[(SPEEDS.indexOf(state.rate) + 1) % SPEEDS.length] });

async function failed() {
  const { track } = state;
  if (!track) return;
  if (renewed || !track.renew) return set({ playing: false, trouble: 'format' });
  renewed = true;
  const uri = await track.renew();
  // Something else may have started in the meantime.
  if (state.track?.id !== track.id) return;
  if (uri) set({ track: { ...track, uri } });
  else set({ playing: false, trouble: 'link' });
}

/** Goes once on each screen with messages; leaving the screen stops the sound. */
export function PlayerHost() {
  const { track, playing, rate } = usePlayer();
  const ref = useRef<VideoRef>(null);
  useEffect(() => stop, []);
  useEffect(() => {
    video = ref.current;
  });
  if (!track) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
    >
      <Video
        ref={ref}
        key={track.id}
        testID="player"
        source={{ uri: track.uri }}
        paused={!playing}
        rate={rate}
        progressUpdateInterval={250}
        style={{ width: 1, height: 1 }}
        onLoad={({ duration }) => {
          renewed = false;
          // After a new address, go on where it stopped.
          if (state.at) video?.seek(state.at);
          set({ length: duration > 0 ? duration : 0 });
        }}
        onProgress={({ currentTime }) => {
          if (state.playing) set({ at: currentTime });
        }}
        onEnd={() => {
          set({ playing: false, at: 0 });
          video?.seek(0);
        }}
        onError={() => {
          void failed();
        }}
      />
    </View>
  );
}
