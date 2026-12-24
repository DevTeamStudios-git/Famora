import { t } from './i18n';

/** Thrown when the member cancels; nothing to show. */
export class Cancelled extends Error {}

/** Sends a file to a signed address. XMLHttpRequest, because fetch() can't report upload progress. */
export function putFile(
  url: string,
  uri: string,
  type: string,
  signal: AbortSignal,
  onProgress?: (percent: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new Cancelled());
    const failed = () => reject(new Error(t('The file could not be uploaded. Please try again.')));
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', type);
    request.upload.onprogress = event => {
      if (event.total > 0)
        onProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : failed());
    request.onerror = failed;
    request.onabort = () => reject(new Cancelled());
    request.onloadend = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort);
    // React Native reads the file itself, so it never passes through JavaScript.
    request.send({ uri } as unknown as Blob);
  });
}
