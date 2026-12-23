import React from 'react';
import { Image, Text, View } from 'react-native';
import { radius, usePalette } from '../theme';

export function Avatar({
  name,
  url,
  size = 42,
}: {
  name: string;
  url?: string;
  size?: number;
}) {
  const c = usePalette();
  const box = { width: size, height: size, borderRadius: radius.full };
  return url ? (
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
}
