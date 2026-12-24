import { useCallback, useEffect, useRef, useState } from 'react';
import { useAction } from '../client';
import { t } from '../i18n';
import { describeFile, onMobileData, pickFiles, type ChosenFile, type DescribedFile } from '../native';
import { putFile } from '../putFile';
import type { PickedFile } from '../types';
import { notifyError } from '../ui';
import { chatFileType, LARGE_ON_MOBILE_DATA, MAX_BYTES, MAX_FILES, viewOf, type FileView } from './common/files';

export type OutgoingFile = {
  id: string;
  uri: string;
  name: string;
  size: number;
  mime: string;
  view: FileView;
  /** "held": a large video on mobile data, waiting for a yes. */
  status: 'held' | 'uploading' | 'uploaded' | 'error';
  percent: number;
  error?: string;
  details?: DescribedFile;
  /** Where it is in storage, once uploaded. */
  path?: string;
  hasPoster?: boolean;
};

type Ticket = { path: string; uploadUrl: string; contentType: string; posterUrl: string | null };
type Action = ReturnType<typeof useAction>;

/** Sends one file straight to storage. The server checks it when the message is sent. */
async function upload(
  action: Action,
  file: { uri: string; name: string; size: number; mime: string },
  signal: AbortSignal,
  options: { voice?: boolean; poster?: Promise<string | undefined>; onProgress?: (percent: number) => void } = {},
) {
  const ticket = await action<Ticket>('file-upload', undefined, undefined, {
    fileName: file.name,
    mimeType: file.mime,
    size: file.size,
    purpose: options.voice ? 'VOICE' : 'ATTACHMENT',
  });
  try {
    const poster = async () => {
      const uri = ticket.posterUrl ? await options.poster : undefined;
      // The message is fine without its preview picture.
      return uri
        ? putFile(ticket.posterUrl!, uri, 'image/jpeg', signal).then(() => true, () => false)
        : false;
    };
    const [, hasPoster] = await Promise.all([
      putFile(ticket.uploadUrl, file.uri, ticket.contentType, signal, options.onProgress),
      poster(),
    ]);
    return { path: ticket.path, hasPoster };
  } catch (problem) {
    action('file-cancel', undefined, ticket.path).catch(() => {});
    throw problem;
  }
}

/** Why a file can't be sent, without waiting for the server. */
export function refusal(file: ChosenFile): string | null {
  const type = chatFileType(file.name, file.type);
  if (!type) return t("{name}: this type of file can't be sent.", { name: file.name });
  if (!file.uri || file.size > MAX_BYTES[type.kind])
    return t('{name}: the limit for this type is {size} MB.', {
      name: file.name,
      size: MAX_BYTES[type.kind] / (1024 * 1024),
    });
  return file.size ? null : t('{name}: this file is empty.', { name: file.name });
}

let count = 0;

/** The files chosen for the next message. They upload at once. */
export function useOutgoingFiles() {
  const action = useAction();
  const [files, setFiles] = useState<OutgoingFile[]>([]);
  const running = useRef(new Map<string, AbortController>());
  const change = useCallback(
    (id: string, patch: Partial<OutgoingFile>) =>
      setFiles(current => current.map(file => (file.id === id ? { ...file, ...patch } : file))),
    [],
  );
  useEffect(() => {
    const uploads = running.current;
    // The server removes unsent files after a day.
    return () => uploads.forEach(controller => controller.abort());
  }, []);

  const start = useCallback(
    async (file: OutgoingFile, details: Promise<DescribedFile>) => {
      const controller = new AbortController();
      running.current.set(file.id, controller);
      change(file.id, { status: 'uploading', percent: 0, error: undefined });
      try {
        const sent = await upload(action, file, controller.signal, {
          poster: details.then(found => found.posterUri),
          onProgress: percent => change(file.id, { percent }),
        });
        const found = await details;
        if (controller.signal.aborted) return;
        change(file.id, { ...sent, details: found, status: 'uploaded' });
      } catch (problem) {
        if (!controller.signal.aborted)
          change(file.id, {
            status: 'error',
            error: problem instanceof Error ? problem.message : String(problem),
          });
      } finally {
        running.current.delete(file.id);
      }
    },
    [action, change],
  );

  const choose = async () => {
    try {
      const chosen = await pickFiles(true, MAX_BYTES.VIDEO);
      const problems = chosen.map(refusal).filter(problem => problem !== null);
      const fine = chosen.filter(file => !refusal(file)).slice(0, MAX_FILES - files.length);
      const metered = fine.some(file => file.size > LARGE_ON_MOBILE_DATA) && (await onMobileData());
      for (const { uri, name, size, type } of fine) {
        const { mime } = chatFileType(name, type)!;
        const view = viewOf(mime);
        const held = metered && view === 'video' && size > LARGE_ON_MOBILE_DATA;
        const file: OutgoingFile = {
          id: `file-${++count}`,
          uri: uri!,
          name,
          size,
          mime,
          view,
          status: held ? 'held' : 'uploading',
          percent: 0,
        };
        setFiles(current => [...current, file]);
        const details = describeFile(file.uri, mime);
        details.then(found => change(file.id, { details: found }));
        if (!held) void start(file, details);
      }
      if (problems.length) notifyError(new Error(problems.join('\n')));
    } catch (problem) {
      notifyError(problem);
    }
  };
  /** Tries a failed file again, or sends one that was held back. */
  const retry = (file: OutgoingFile) => {
    if (!running.current.has(file.id))
      void start(file, file.details ? Promise.resolve(file.details) : describeFile(file.uri, file.mime));
  };
  const remove = (file: OutgoingFile) => {
    running.current.get(file.id)?.abort();
    if (file.path) action('file-cancel', undefined, file.path).catch(() => {});
    setFiles(current => current.filter(({ id }) => id !== file.id));
  };
  /** A recording goes on its own, in one go. */
  const sendVoice = async (clip: PickedFile) => {
    const { path } = await upload(
      action,
      { uri: clip.uri, name: clip.name, size: clip.size ?? 0, mime: clip.type },
      new AbortController().signal,
      { voice: true },
    );
    return { path, fileName: clip.name, durationMs: Math.max(1, Math.round(clip.durationMs || 1000)) };
  };
  return {
    files,
    setFiles,
    choose,
    retry,
    remove,
    sendVoice,
    full: files.length >= MAX_FILES,
    /** All of them can go with the message. */
    ready: files.every(file => file.status === 'uploaded'),
  };
}
export type OutgoingFiles = ReturnType<typeof useOutgoingFiles>;

/** How the server takes the files of a message. */
export const asAttachments = (files: OutgoingFile[]) =>
  files.map(({ path, name, details, hasPoster }) => ({
    path,
    fileName: name,
    durationMs: details?.durationMs,
    width: details?.width,
    height: details?.height,
    pages: details?.pages,
    poster: hasPoster,
  }));
