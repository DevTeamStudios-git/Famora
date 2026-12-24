import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useResource } from '../client';
import {
  AppText,
  Avatar,
  CardSkeleton,
  ErrorState,
  IconButton,
  ListGroup,
  ListRow,
  MenuSheet,
  Page,
  SectionHeader,
  type BarAction,
} from '../components';
import { Icon } from '../icons';
import { t } from '../i18n';
import { fileSize, fullWhen } from '../labels';
import { space, usePalette } from '../theme';
import { ErrorBanner } from '../ui';
import { KEEP_DAYS } from './common/config';
import { EditForm } from './EditForm';
import { categoryLabel } from './labels';
import { authorName, markLabels } from './PostCard';
import type { SharedDetail } from './types';
import { useFiles, usePostMenu } from './usePostActions';
import { Viewer } from './Viewer';

export function PostScreen({
  id,
  editing = false,
  back,
  onTitle,
  onActions,
}: {
  id: string;
  /** Opened from "Edit" in the list. */
  editing?: boolean;
  back: () => void;
  onTitle?: (title: string) => void;
  onActions?: (actions: BarAction[]) => void;
}) {
  const c = usePalette();
  const { data: post, error, refresh } = useResource<SharedDetail>(`shared/post/${id}`);
  const { save } = useFiles();
  const [edit, setEdit] = useState(editing);
  const [menu, setMenu] = useState(false);
  const menuFor = usePostMenu({
    onChanged: () => void refresh(),
    onDeleted: back,
    onEdit: () => setEdit(true),
  });
  const title = post?.title;
  useEffect(() => {
    if (title) onTitle?.(title);
  }, [title, onTitle]);
  useEffect(() => {
    if (title)
      onActions?.([
        {
          icon: 'more-vertical',
          label: t('More actions for {name}', { name: title }),
          testID: 'shared-more',
          onPress: () => setMenu(true),
        },
      ]);
  }, [title, onActions]);

  if (!post)
    return (
      <Page onRefresh={refresh}>
        {error ? <ErrorState message={error} onRetry={() => void refresh()} /> : <CardSkeleton />}
      </Page>
    );
  const marks = markLabels(post).filter(Boolean).join(' · ');
  const by = authorName(post);
  return (
    <>
      <Page onRefresh={refresh}>
        {error ? <ErrorBanner message={error} /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Avatar name={by} url={post.author?.avatarUrl ?? undefined} />
          <View style={{ flex: 1 }}>
            <AppText>{by}</AppText>
            <AppText role="secondary" tone="muted">
              {[fullWhen(post.createdAt), marks].filter(Boolean).join(' · ')}
            </AppText>
          </View>
        </View>
        <Viewer post={post} />
        {post.description ? <AppText selectable>{post.description}</AppText> : null}
        <ListGroup>
          <ListRow title={categoryLabel(post.category)} detail={t('Category')} />
          {post.tags.length ? <ListRow title={post.tags.join(', ')} detail={t('Tags')} /> : null}
          {post.file ? (
            <ListRow title={post.file.name} detail={`${t('File')} · ${fileSize(post.file.size)}`} />
          ) : null}
          {post.audience ? (
            <ListRow
              title={post.audience.map(person => person.name).join(', ')}
              detail={t('Who can see it')}
              leading={<Icon name="lock" color={c.muted} />}
            />
          ) : null}
        </ListGroup>
        {post.versions.length ? (
          <View style={{ gap: space.sm }}>
            <SectionHeader title={t('Earlier versions')} />
            <AppText role="secondary" tone="muted">
              {t('Replaced files are kept for {count} days.', { count: KEEP_DAYS })}
            </AppText>
            <ListGroup>
              {post.versions.map(version => (
                <ListRow
                  key={version.id}
                  title={version.canOpen ? version.name : t('File')}
                  detail={`${t('Replaced on')} ${fullWhen(version.replacedAt)}`}
                  action={
                    version.canOpen ? (
                      <IconButton
                        icon="download"
                        label={t('Download {name}', { name: version.name })}
                        testID={`version-${version.id}`}
                        onPress={() => void save(post.id, version.id)}
                      />
                    ) : undefined
                  }
                />
              ))}
            </ListGroup>
          </View>
        ) : null}
      </Page>
      {menu ? (
        <MenuSheet title={post.title} items={menuFor(post)} onClose={() => setMenu(false)} />
      ) : null}
      {edit && post.can.edit ? (
        <EditForm post={post} onChanged={() => void refresh()} onClose={() => setEdit(false)} />
      ) : null}
    </>
  );
}
