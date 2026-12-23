import React from 'react';
import { Pressable, View } from 'react-native';
import { AppText, Avatar, OverflowMenu, type MenuItem } from '../components';
import { Icon } from '../icons';
import { t } from '../i18n';
import { shortDay } from '../labels';
import { radius, space, usePalette } from '../theme';
import { kindLabel } from './labels';
import { Preview } from './Preview';
import type { SharedPost } from './types';

export const authorName = (post: SharedPost) => post.author?.name ?? t('Former member');

/** Pinned, and only for chosen people. */
export function Marks({ post }: { post: SharedPost }) {
  const c = usePalette();
  if (!post.pinned && !post.restricted) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      {post.pinned ? <Icon name="pin" color={c.primary} size={16} /> : null}
      {post.restricted ? <Icon name="lock" color={c.muted} size={16} /> : null}
    </View>
  );
}
export const markLabels = (post: SharedPost) => [
  post.pinned && t('Pinned'),
  post.restricted && t('Only for chosen people'),
];

export function PostCard({
  post,
  menu,
  onOpen,
}: {
  post: SharedPost;
  menu: MenuItem[];
  onOpen: () => void;
}) {
  const c = usePalette();
  const by = authorName(post);
  const day = shortDay(post.createdAt);
  return (
    <View
      style={{
        backgroundColor: c.surface,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: c.line,
        overflow: 'hidden',
      }}
    >
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityLabel={[post.title, kindLabel(post), by, day, ...markLabels(post)]
          .filter(Boolean)
          .join(', ')}
        testID={`shared-${post.id}`}
        onPress={onOpen}
        style={({ pressed }) => ({ backgroundColor: pressed ? c.subtle : 'transparent' })}
      >
        <Preview post={post} />
        <View style={{ padding: space.lg, paddingBottom: 0 }}>
          <AppText role="heading" numberOfLines={2}>
            {post.title}
          </AppText>
        </View>
      </Pressable>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          paddingLeft: space.lg,
          paddingRight: space.xs,
        }}
      >
        <Avatar name={by} url={post.author?.avatarUrl ?? undefined} size={24} />
        <AppText
          role="secondary"
          tone="muted"
          numberOfLines={1}
          // The card itself already says it.
          importantForAccessibility="no"
          style={{ flex: 1 }}
        >
          {`${by} · ${day}`}
        </AppText>
        <Marks post={post} />
        <OverflowMenu title={post.title} items={menu} testID={`shared-more-${post.id}`} />
      </View>
    </View>
  );
}
