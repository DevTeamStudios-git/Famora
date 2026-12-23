import React, { useState } from 'react';
import { useAction, useResource } from '../client';
import {
  AppText,
  Button,
  EmptyState,
  ErrorState,
  ListGroup,
  ListRow,
  Page,
  Skeleton,
  useSnackbar,
} from '../components';
import { t } from '../i18n';
import { shortDay } from '../labels';
import { ErrorBanner, notifyError } from '../ui';
import { KEEP_DAYS } from './common/config';
import type { DeletedPost } from './types';

export function DeletedScreen() {
  const { data, error, refresh } = useResource<{ items: DeletedPost[] }>('shared/deleted');
  const action = useAction();
  const notify = useSnackbar();
  const [busy, setBusy] = useState<string | null>(null);
  const restore = async (post: DeletedPost) => {
    setBusy(post.id);
    try {
      await action('shared-restore', post.id);
      notify({ message: t('“{title}” is back.', { title: post.title }) });
      await refresh();
    } catch (problem) {
      notifyError(problem);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Page onRefresh={refresh}>
      <AppText role="secondary" tone="muted">
        {t('Deleted posts can be restored for {count} days.', { count: KEEP_DAYS })}
      </AppText>
      {error && data ? <ErrorBanner message={error} /> : null}
      {error && !data ? (
        <ErrorState message={error} onRetry={() => void refresh()} />
      ) : !data ? (
        <Skeleton />
      ) : data.items.length ? (
        <ListGroup>
          {data.items.map(post => (
            <ListRow
              key={post.id}
              title={post.title}
              detail={`${
                // Never who: that could name someone whose role is private.
                post.byAdministrator
                  ? t('Removed by a family administrator')
                  : t('Deleted by its author')
              } · ${shortDay(post.deletedAt)}`}
              action={
                post.canRestore ? (
                  <Button
                    variant="text"
                    testID={`restore-${post.id}`}
                    accessibilityLabel={t('Restore {title}', { title: post.title })}
                    disabled={busy !== null}
                    onPress={() => void restore(post)}
                  >
                    {t('Restore')}
                  </Button>
                ) : undefined
              }
            />
          ))}
        </ListGroup>
      ) : (
        <EmptyState
          icon="trash"
          title={t('Nothing here')}
          body={t('Posts you delete will wait here before they are gone for good.')}
        />
      )}
    </Page>
  );
}
