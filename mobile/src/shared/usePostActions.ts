import { useCallback } from 'react';
import { Alert } from 'react-native';
import { useAction, useClient } from '../client';
import { useSnackbar, type MenuItem } from '../components';
import { t } from '../i18n';
import { copyText, download, openFile } from '../native';
import type { Route } from '../types';
import { notifyError } from '../ui';
import { DOCUMENT_MAX_BYTES } from './common/config';
import type { SharedFile, SharedPost } from './types';

export function useFiles() {
  const action = useAction();
  const notify = useSnackbar();
  /** Addresses only last minutes, so each use asks for a new one. */
  const address = useCallback(
    (id: string, mode: 'view' | 'download', versionId?: string) =>
      action<SharedFile>('shared-file', id, undefined, { mode, versionId }),
    [action],
  );
  const save = useCallback(
    async (id: string, versionId?: string) => {
      try {
        const file = await address(id, 'download', versionId);
        await download(file.url, file.name, file.mime);
        notify({ message: t('Downloading {name}', { name: file.name }) });
      } catch (problem) {
        notifyError(problem);
      }
    },
    [address, notify],
  );
  const view = useCallback(
    async (id: string) => {
      try {
        const file = await address(id, 'view');
        await openFile(file.url, file.name, file.mime, DOCUMENT_MAX_BYTES).catch(problem => {
          throw new Error(
            problem?.code === 'NO_APP'
              ? t('No app on this phone can open this file.')
              : t('The file could not be opened. Please try again.'),
          );
        });
      } catch (problem) {
        notifyError(problem);
      }
    },
    [address],
  );
  return { address, save, view };
}

export function useCopy() {
  const notify = useSnackbar();
  return useCallback(
    async (text: string, done: string) => {
      try {
        await copyText(text);
        notify({ message: done });
      } catch {
        notifyError(new Error(t('Could not copy. Please try again.')));
      }
    },
    [notify],
  );
}

/** Only shows what the member may do; the server checks each action again. */
export function usePostMenu({
  navigate,
  onChanged,
  onDeleted,
  onEdit,
}: {
  /** Set in the list, where a post can still be opened. */
  navigate?: (route: Route) => void;
  onChanged: () => void;
  onDeleted: () => void;
  onEdit: (post: SharedPost) => void;
}) {
  const action = useAction();
  const { server } = useClient();
  const notify = useSnackbar();
  const { save } = useFiles();
  const copy = useCopy();

  const pin = async (post: SharedPost) => {
    try {
      await action('shared-pin', post.id, post.pinned ? 'off' : 'on');
      onChanged();
    } catch (problem) {
      notifyError(problem);
    }
  };
  const remove = (post: SharedPost) =>
    Alert.alert(
      t('Delete “{title}”?', { title: post.title }),
      t('Nobody will see it any more. It can be restored for 30 days, then it is deleted for good.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: () => {
            action('shared-delete', post.id)
              .then(() => {
                notify({ message: t('“{title}” was deleted.', { title: post.title }) });
                onDeleted();
              })
              .catch(notifyError);
          },
        },
      ],
    );

  return (post: SharedPost): MenuItem[] => {
    const items: (MenuItem | false)[] = [
      !!navigate && {
        label: t('Open'),
        icon: kindOf(post),
        testID: 'shared-open',
        onPress: () => navigate({ name: 'shared-post', id: post.id }),
      },
      post.can.download && {
        label: t('Download'),
        icon: 'download',
        testID: 'shared-download',
        onPress: () => void save(post.id),
      },
      {
        label: t('Copy link'),
        icon: 'link',
        testID: 'shared-copy',
        onPress: () => void copy(`${server}/shared/${post.id}`, t('Link copied.')),
      },
      post.can.edit && {
        label: t('Edit'),
        icon: 'pencil',
        testID: 'shared-edit',
        onPress: () => onEdit(post),
      },
      post.can.pin && {
        label: post.pinned ? t('Unpin') : t('Pin'),
        icon: 'pin',
        testID: 'shared-pin',
        onPress: () => void pin(post),
      },
      post.can.delete && {
        label: t('Delete'),
        icon: 'trash',
        danger: true,
        testID: 'shared-delete',
        onPress: () => remove(post),
      },
    ];
    return items.filter(item => item !== false);
  };
}
const kindOf = (post: SharedPost) => (post.type === 'LINK' ? 'link' : 'file');
