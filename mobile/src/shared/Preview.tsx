import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { AppText } from '../components';
import { Icon } from '../icons';
import { fileSize } from '../labels';
import { radius, space, usePalette } from '../theme';
import { kindIcon, kindLabel } from './labels';
import type { SharedPost } from './types';

/**
 * The 16:9 picture of a post. A file only ever shows as text, and whatever
 * can't be shown falls back to a plain tile.
 */
export function Preview({ post }: { post: SharedPost }) {
  const c = usePalette();
  const [broken, setBroken] = useState<string | null>(null);
  const box = {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
    backgroundColor: c.subtle,
  } as const;
  const middle = { alignItems: 'center', justifyContent: 'center' } as const;

  if (post.imageUrl && broken !== post.imageUrl)
    return (
      <View style={[box, middle]}>
        <Image
          testID="shared-image"
          source={{ uri: post.imageUrl }}
          resizeMode="cover"
          onError={() => setBroken(post.imageUrl)}
          style={{ position: 'absolute', width: '100%', height: '100%' }}
        />
        {post.preview.youtubeId ? (
          <View
            style={[
              middle,
              { width: 48, height: 48, borderRadius: radius.full, backgroundColor: c.surface },
            ]}
          >
            <Icon name="play" color={c.text} />
          </View>
        ) : null}
      </View>
    );
  if (post.preview.excerpt)
    return (
      <View
        style={[box, { padding: space.md }]}
        // The title already says what it is; a few cut lines only get in the way.
        importantForAccessibility="no-hide-descendants"
      >
        <AppText
          role="caption"
          tone="muted"
          numberOfLines={8}
          style={post.type === 'CODE' ? { fontFamily: 'monospace', fontWeight: '400' } : { fontWeight: '400' }}
        >
          {post.preview.excerpt.split('\n').slice(0, 8).join('\n')}
        </AppText>
        <View
          style={{
            position: 'absolute',
            right: space.sm,
            bottom: space.sm,
            paddingHorizontal: space.sm,
            paddingVertical: space.xs,
            borderRadius: radius.chip,
            backgroundColor: c.surface,
          }}
        >
          <AppText role="caption">{kindLabel(post)}</AppText>
        </View>
      </View>
    );
  return (
    <View style={[box, middle, { gap: space.xs, padding: space.lg }]}>
      <Icon name={kindIcon(post)} color={c.muted} size={32} />
      <AppText numberOfLines={1} style={{ fontWeight: '600' }}>
        {kindLabel(post)}
      </AppText>
      {post.file ? (
        <AppText role="secondary" tone="muted">
          {fileSize(post.file.size)}
        </AppText>
      ) : null}
    </View>
  );
}
