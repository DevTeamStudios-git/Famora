import { useCallback, useState } from 'react';
import { useAction } from '../client';
import { t } from '../i18n';
import { download } from '../native';
import type { ChatAttachment } from '../types';
import { notifyError } from '../ui';

type Links = { url: string; posterUrl: string | null };

/**
 * The addresses of one attachment. Every refresh of the messages brings new
 * ones, but these stay, so pictures don't load again. They last an hour:
 * `renew` gets a new one, or null.
 */
export function useChatFile(file: ChatAttachment) {
  const action = useAction();
  const { id, fileName, mimeType } = file;
  const [links, setLinks] = useState({ url: file.url ?? null, posterUrl: file.posterUrl ?? null });
  const renew = useCallback(async () => {
    const fresh = await action<Links>('file-open', id).catch(() => null);
    if (fresh) setLinks(fresh);
    return fresh?.url ?? null;
  }, [action, id]);
  const save = useCallback(async () => {
    try {
      const { url } = await action<Links>('file-open', id, 'download');
      await download(url, fileName, mimeType);
    } catch (problem) {
      notifyError(problem instanceof Error ? problem : new Error(t('The file could not be opened. Please try again.')));
    }
  }, [action, id, fileName, mimeType]);
  return { ...links, renew, save };
}
