import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { usePalette } from '../theme';
import type { StatusState } from './common/status';

/**
 * Each state has its own shape, so it never depends on colour. It is a
 * drawing: the row or button around it says the status in words.
 */
export function StatusDot({ state, size = 14 }: { state: StatusState; size?: number }) {
  const c = usePalette();
  const color = {
    ONLINE: c.success,
    AVAILABLE: c.success,
    BUSY: c.danger,
    DND: c.danger,
    AWAY: c.warning,
    OFFLINE: c.muted,
  }[state];
  const mark = {
    fill: 'none',
    stroke: c.surface,
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16" testID={`status-${state}`}>
      {state === 'OFFLINE' ? (
        <Circle cx={8} cy={8} r={6} fill={c.surface} stroke={color} strokeWidth={3} />
      ) : (
        <Circle cx={8} cy={8} r={8} fill={color} />
      )}
      {state === 'AVAILABLE' ? <Path d="M4.5 8.3 7 10.7l4.5-5" {...mark} /> : null}
      {state === 'BUSY' ? <Circle cx={8} cy={8} r={2.5} fill={c.surface} /> : null}
      {state === 'DND' ? <Path d="M4.5 8h7" {...mark} strokeWidth={2.5} /> : null}
      {state === 'AWAY' ? <Path d="M8 4v4.2l2.8 1.8" {...mark} /> : null}
    </Svg>
  );
}
