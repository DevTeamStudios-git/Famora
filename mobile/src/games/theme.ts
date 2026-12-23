// Quizora accents for the app: a mirror of the web's play.css tokens
// (src/components/games/play.css). Keep the two in step.
import { useEffect, useState } from 'react';
import { AccessibilityInfo, useWindowDimensions } from 'react-native';
import { usePalette } from '../ui';

const light = {
  coral: '#c4553c',
  coralSoft: '#fbe7e0',
  teal: '#1c7a73',
  tealSoft: '#d9efec',
  amber: '#9a6a0c',
  amberSoft: '#f7ebcf',
  blue: '#2f5fbd',
  blueSoft: '#e0e8f8',
  violet: '#6a4fb3',
  violetSoft: '#ebe5f7',
  green: '#3f6b2f',
  greenSoft: '#e3eedb',
  stage: '#1f2b3d',
  stageRaised: '#2a3a52',
  stageText: '#f4f1ea',
  stageMuted: '#b9c2d0',
  onAccent: '#ffffff',
};
const dark: typeof light = {
  coral: '#f0947d',
  coralSoft: '#3a231d',
  teal: '#6fcfc5',
  tealSoft: '#17312e',
  amber: '#e7b65a',
  amberSoft: '#352a14',
  blue: '#8fb0f0',
  blueSoft: '#1c2840',
  violet: '#b7a3ec',
  violetSoft: '#2a2340',
  green: '#9fcb8a',
  greenSoft: '#1f2d1a',
  stage: '#141c29',
  stageRaised: '#1d2838',
  stageText: '#eeeae2',
  stageMuted: '#9aa5b6',
  onAccent: '#141c29',
};
export type PlayPalette = typeof light;

export function usePlay(): PlayPalette {
  return usePalette().dark ? dark : light;
}

/** Answer accents in order (A, B, C…), as on the web. */
export const ANSWER_ACCENTS = [
  'coral',
  'teal',
  'amber',
  'blue',
  'violet',
  'green',
] as const;

/**
 * Layout for the current window: phones get one column; tablets and
 * landscape phones get two.
 */
export function useLayout() {
  const { width, height } = useWindowDimensions();
  const wide = width >= 700 || (width > height && width >= 560);
  return { width, height, wide, gutter: wide ? 24 : 16 };
}

/** Famora's own setting or the phone's; null until the phone has answered. */
export function useReducedMotion(): boolean | null {
  const [phone, setPhone] = useState<boolean | null>(null);
  useEffect(() => {
    let disposed = false;
    const known = (enabled: boolean) => {
      if (!disposed) setPhone(enabled);
    };
    AccessibilityInfo.isReduceMotionEnabled().then(known, () => known(false));
    return () => {
      disposed = true;
    };
  }, []);
  return usePalette().reducedMotion || phone;
}
