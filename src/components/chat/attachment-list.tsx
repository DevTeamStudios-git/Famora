"use client";

import * as React from "react";
import { Download } from "lucide-react";
import { AudioPlayer } from "@/components/chat/files/audio-player";
import { DocumentViewer } from "@/components/chat/files/document-viewer";
import { ImageViewer } from "@/components/chat/files/image-viewer";
import { TroubleNote, TypeTile } from "@/components/chat/files/parts";
import { useChatFile, useDownloadFile, useTrouble } from "@/components/chat/files/use-chat-file";
import { VideoPlayer } from "@/components/chat/files/video-player";
import { Button } from "@/components/ui/button";
import { viewOf } from "@/lib/chat/files";
import { formatSize } from "@/lib/shared/text";
import { useLocale, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { ChatAttachment } from "@/server/queries/chat";

/** The files of a message, each shown the way its type deserves. */
export function AttachmentList({ attachments = [] }: { attachments?: ChatAttachment[] }) {
  const [viewing, setViewing] = React.useState<number | null>(null);
  if (attachments.length === 0) return null;
  const images = attachments.filter((a) => viewOf(a.mimeType) === "image");
  const others = attachments.filter((a) => viewOf(a.mimeType) !== "image");

  return (
    <div className="mt-1.5 space-y-2">
      {images.length === 1 ? (
        <Thumbnail image={images[0]} onOpen={() => setViewing(0)} />
      ) : images.length ? (
        <div className={cn("grid max-w-sm gap-1.5", images.length === 2 || images.length === 4 ? "grid-cols-2" : "grid-cols-3")}>
          {images.map((image, index) => (
            <Thumbnail key={image.id} image={image} square onOpen={() => setViewing(index)} />
          ))}
        </div>
      ) : null}
      {images.map((image) => (image.caption ? <Caption key={image.id}>{image.caption}</Caption> : null))}
      {others.map((file) => (
        <div key={file.id} className="space-y-1">
          <FileView file={file} />
          {file.caption ? <Caption>{file.caption}</Caption> : null}
        </div>
      ))}
      {viewing !== null ? <ImageViewer images={images} start={viewing} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}

const Caption = ({ children }: { children: React.ReactNode }) => <p className="max-w-[72ch] break-words text-sm">{children}</p>;

function Thumbnail({ image, square = false, onOpen }: { image: ChatAttachment; square?: boolean; onOpen: () => void }) {
  const t = useT();
  const { url, refresh, download } = useChatFile(image);
  const { trouble, onError, onReady, retry } = useTrouble(refresh);
  if (trouble || !url)
    return (
      <div className="rounded-xl border bg-card p-3">
        <TroubleNote trouble={trouble ?? "link"} onRetry={() => void retry()} onDownload={() => void download()} />
      </div>
    );
  // The room is kept before the picture arrives, so the chat doesn't jump.
  const ratio = image.width && image.height ? Math.min(2.5, Math.max(0.5, image.width / image.height)) : 4 / 3;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("Open {name}", { name: image.caption ?? image.fileName })}
      className="block overflow-hidden rounded-xl bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      style={square ? { aspectRatio: 1 } : { aspectRatio: ratio, width: `min(100%, 20rem, calc(20rem * ${ratio}))` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- signed, expiring Supabase Storage URL, not a static asset */}
      <img src={url} alt="" loading="lazy" onError={onError} onLoad={onReady} className="size-full object-cover" />
    </button>
  );
}

function FileView({ file }: { file: ChatAttachment }) {
  const locale = useLocale();
  const { url, posterUrl, refresh, download } = useChatFile(file);
  const view = viewOf(file.mimeType);
  const size = formatSize(file.size, locale);
  const common = { url, durationMs: file.durationMs, refresh, onDownload: () => void download() };
  if (view === "audio")
    return (
      <AudioPlayer {...common} label={file.fileName} name={file.fileName} detail={size} actions={<Save file={file} />} />
    );
  if (view === "video")
    return <VideoPlayer {...common} posterUrl={posterUrl} name={file.fileName} width={file.width} height={file.height} />;
  return <DocumentCard file={file} size={size} posterUrl={posterUrl} readable={view === "pdf" || view === "text"} />;
}

function Save({ file }: { file: ChatAttachment }) {
  const t = useT();
  const download = useDownloadFile(file.id);
  return (
    <Button
      type="button"
      variant="ghost"
      size="iconSm"
      onClick={() => void download()}
      aria-label={t("Download {title}", { title: file.fileName })}
    >
      <Download aria-hidden />
    </Button>
  );
}

/** A PDF's first page, a text's first lines, or a tile for the rest. */
function DocumentCard({
  file,
  size,
  posterUrl,
  readable,
}: {
  file: ChatAttachment;
  size: string;
  posterUrl: string | null;
  readable: boolean;
}) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const download = useDownloadFile(file.id);
  const pages = file.pages ? (file.pages === 1 ? t("1 page") : t("{count} pages", { count: file.pages })) : null;
  const detail = [pages, size].filter(Boolean).join(" · ");
  return (
    <div className="w-full max-w-sm overflow-hidden rounded-xl border bg-card">
      <button
        type="button"
        onClick={() => (readable ? setOpen(true) : void download())}
        aria-label={
          readable ? t("Open {name}", { name: file.fileName }) : t("Download {title}", { title: file.fileName })
        }
        className="block w-full text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {posterUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed, expiring address
          <img
            src={posterUrl}
            alt=""
            loading="lazy"
            onError={(event) => (event.currentTarget.hidden = true)}
            className="h-44 w-full border-b bg-white object-cover object-top"
          />
        ) : file.excerpt ? (
          <span className="block max-h-36 overflow-hidden whitespace-pre-wrap break-words border-b px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            {file.excerpt}
          </span>
        ) : null}
        <span className="flex items-center gap-3 p-2.5">
          <TypeTile name={file.fileName} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{file.fileName}</span>
            <span className="block text-xs text-muted-foreground">{detail}</span>
          </span>
          {readable ? null : <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        </span>
      </button>
      {open ? <DocumentViewer file={file} detail={detail} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}
