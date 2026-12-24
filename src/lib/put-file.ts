/**
 * Sends a file to a signed upload address, with XMLHttpRequest because fetch()
 * can't report upload progress. Aborting rejects with the signal's reason.
 */
export function putFile(url: string, file: Blob, type: string, signal: AbortSignal, onProgress?: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(`Status ${request.status}`)));
    request.onerror = () => reject(new Error("network"));
    request.onabort = () => reject(signal.reason);
    request.onloadend = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort);
    request.send(file.slice(0, file.size, type));
  });
}
