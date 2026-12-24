import React from 'react';
import { Image, Text, View } from 'react-native';
import type { StatusState } from '../status/common/status';
import { useStatusOf } from '../status/context';
import { StatusDot } from '../status/StatusDot';
import { radius, usePalette } from '../theme';

export function Avatar({
  name,
  url,
  size = 42,
  member,
  status,
}: {
  name: string;
  url?: string;
  size?: number;
  /** Shows this member's status in the corner. */
  member?: string | null;
  /** Shows this status instead, for my own avatar. */
  status?: StatusState;
}) {
  const c = usePalette();
  const statusOf = useStatusOf();
  const state = status ?? statusOf(member)?.state;
  const box = { width: size, height: size, borderRadius: radius.full };
  const picture = url ? (
    <Image source={{ uri: url }} style={box} />
  ) : (
    <View
      style={{
        ...box,
        backgroundColor: c.tint,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* The letter is a drawing sized to its circle, not reading text. */}
      <Text
        allowFontScaling={false}
        style={{ fontSize: size * 0.4, color: c.primary, fontWeight: '600' }}
      >
        {name.trim().slice(0, 1).toUpperCase() || 'F'}
      </Text>
    </View>
  );
  if (!state) return picture;
  const dot = Math.max(12, Math.round(size * 0.34));
  return (
    <View style={{ width: size, height: size }}>
      {picture}
      <View
        style={{
          position: 'absolute',
          right: -3,
          bottom: -3,
          padding: 2,
          borderRadius: radius.full,
          backgroundColor: c.surface,
        }}
      >
        <StatusDot state={state} size={dot} />
      </View>
    </View>
  );
}
