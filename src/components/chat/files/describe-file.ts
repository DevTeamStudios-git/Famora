import { POSTER_MAX_BYTES, POSTER_MAX_SIDE, viewOf, type FileDetails } from "@/lib/chat/files";
import { decodeSharedText } from "@/lib/shared/text";

export type Description = FileDetails & {
  /** A picture of the video or of the first page. */
  poster?: Blob;
};

const LIMIT_MS = 15_000;

/**
 * Looks into a file on this device: how long, how big, what it looks like.
 * It never fails: a file the browser can't read is still sent, without these.
 */
export async function describeFile(file: File, mime: string): Promise<Description> {
  const view = viewOf(mime);
  const work =
    view === "image"
      ? describeImage(file)
      : view === "video"
        ? describeVideo(file)
        : view === "audio"
          ? describeAudio(file)
          : view === "pdf"
            ? describePdf(file)
            : view === "text"
              ? describeText(file)
              : Promise.resolve({});
  const late = new Promise<Description>((resolve) => setTimeout(resolve, LIMIT_MS, {}));
  return Promise.race([work.catch(() => ({})), late]);
}

/** Resolves on one event of an element, and rejects on its error. */
const once = (element: HTMLElement, event: string) =>
  new Promise<void>((resolve, reject) => {
    element.addEventListener(event, () => resolve(), { once: true });
    element.addEventListener("error", () => reject(new Error("unreadable")), { once: true });
  });

const length = (element: HTMLMediaElement) =>
  Number.isFinite(element.duration) && element.duration > 0 ? { durationMs: Math.max(1, Math.round(element.duration * 1000)) } : {};

async function withUrl<T>(file: Blob, work: (url: string) => Promise<T>): Promise<T> {
  const url = URL.createObjectURL(file);
  try {
    return await work(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const describeImage = (file: File): Promise<Description> =>
  withUrl(file, async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  });

const describeAudio = (file: File): Promise<Description> =>
  withUrl(file, async (url) => {
    const audio = new Audio();
    const loaded = once(audio, "loadedmetadata");
    audio.preload = "metadata";
    audio.src = url;
    await loaded;
    return length(audio);
  });

const describeVideo = (file: File): Promise<Description> =>
  withUrl(file, async (url) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const loaded = once(video, "loadeddata");
    video.src = url;
    await loaded;
    const { videoWidth: width, videoHeight: height } = video;
    if (!width || !height) return length(video);
    const details = { ...length(video), width, height };
    try {
      // The very first frame is often black.
      const shown = once(video, "seeked");
      video.currentTime = Math.min(1, (details.durationMs ?? 0) / 10_000);
      await shown;
      return { ...details, poster: await picture(width, height, (context, w, h) => context.drawImage(video, 0, 0, w, h)) };
    } catch {
      return details;
    } finally {
      video.removeAttribute("src");
      video.load();
    }
  });

async function describePdf(file: File): Promise<Description> {
  // Loaded only when a PDF is chosen.
  const pdfjs = await import("pdfjs-dist");
  const worker = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    worker: pdfjs.PDFWorker.create({ port: worker }),
  });
  try {
    const document = await task.promise;
    const details = { pages: document.numPages };
    try {
      const page = await document.getPage(1);
      const { width, height } = page.getViewport({ scale: 1 });
      const poster = await picture(width, height, async (context, w) => {
        await page.render({ canvas: context.canvas, canvasContext: context, viewport: page.getViewport({ scale: w / width }) }).promise;
      });
      return { ...details, poster };
    } catch {
      return details;
    }
  } finally {
    await task.destroy();
    worker.terminate();
  }
}

/** A small JPEG of something drawn on a white canvas. */
async function picture(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D, width: number, height: number) => void | Promise<void>,
): Promise<Blob | undefined> {
  const scale = Math.min(2, POSTER_MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await draw(context, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  return blob && blob.size <= POSTER_MAX_BYTES ? blob : undefined;
}

async function describeText(file: File): Promise<Description> {
  const start = decodeSharedText(new Uint8Array(await file.slice(0, 4096).arrayBuffer()));
  return { excerpt: start.split(/\r\n|\r|\n/).slice(0, 8).join("\n").trimEnd() };
}
