import { useCallback } from 'react';
import { tKey } from '../avatar';
import { useAction } from '../client';
import { t } from '../i18n';
import type { ChosenFile } from '../native';
import { maxBytes, sharedFileType } from './common/config';
import type { SharedDraft } from './types';

export type UploadStage = { stage: 'uploading'; percent: number } | { stage: 'checking' };
/** Thrown when the member cancels; nothing to show. */
export class Cancelled extends Error {}

/** An answer without waiting for the server, which checks the real file later. */
export function fileProblem(file: ChosenFile): string | null {
  const type = sharedFileType(file.name);
  if (!type) return t('Use a PDF, Word, ODT, RTF, TXT, MD, HTML, CSS or JS file.');
  if (!file.uri || file.size > maxBytes(type.type))
    return type.type === 'CODE'
      ? t('Code files must be 2 MB or smaller.')
      : t('Documents must be 10 MB or smaller.');
  return file.size ? null : t('This file is empty.');
}

const FAILED = tKey('The file could not be uploaded. Please try again.');

/** XMLHttpRequest, because fetch() can't report upload progress. */
function put(
  url: string,
  uri: string,
  type: string,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', type);
    request.upload.onprogress = event => {
      if (event.total > 0)
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    request.onload = () =>
      request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(t(FAILED)));
    request.onerror = () => reject(new Error(t(FAILED)));
    request.onabort = () => reject(new Cancelled());
    request.onloadend = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort);
    // React Native reads the file itself, so it never passes through JavaScript.
    request.send({ uri } as unknown as Blob);
  });
}

/**
 * Sends files straight to private storage, then has the server check them.
 * Aborting stops the transfer and removes whatever had arrived.
 */
export function useUploads() {
  const action = useAction();
  /** Best effort: the server also clears abandoned uploads after a day. */
  const discard = useCallback(
    (draftId: string) => {
      action('shared-cancel', draftId).catch(() => {});
    },
    [action],
  );
  const guard = useCallback(
    async (draftId: string, signal: AbortSignal, work: () => Promise<SharedDraft>) => {
      const stopped = () => {
        if (signal.aborted) throw new Cancelled();
      };
      try {
        stopped();
        const draft = await work();
        stopped();
        return draft;
      } catch (problem) {
        discard(draftId);
        throw signal.aborted ? new Cancelled() : problem;
      }
    },
    [discard],
  );
  const uploadFile = useCallback(
    async (file: ChosenFile, signal: AbortSignal, onStage: (stage: UploadStage) => void) => {
      onStage({ stage: 'uploading', percent: 0 });
      const ticket = await action<{ draftId: string; signedUrl: string; contentType: string }>(
        'shared-upload',
        undefined,
        undefined,
        { fileName: file.name, size: file.size },
      );
      return guard(ticket.draftId, signal, async () => {
        await put(ticket.signedUrl, file.uri!, ticket.contentType, signal, percent =>
          onStage({ stage: 'uploading', percent }),
        );
        onStage({ stage: 'checking' });
        return action<SharedDraft>('shared-check', ticket.draftId);
      });
    },
    [action, guard],
  );
  const readLink = useCallback(
    async (url: string, signal: AbortSignal) => {
      const draft = await action<SharedDraft>('shared-link', undefined, url);
      return guard(draft.draftId, signal, async () => draft);
    },
    [action, guard],
  );
  return { uploadFile, readLink, discard };
}
