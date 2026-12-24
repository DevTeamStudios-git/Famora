"use client";

import * as React from "react";
import { AlertCircle, Pause, Play, RotateCcw, Upload, X } from "lucide-react";
import { TypeTile } from "@/components/chat/files/parts";
import { useOnePlayer } from "@/components/chat/files/use-chat-file";
import type { StagedAttachment } from "@/components/chat/use-attachment-upload";
import { clock } from "@/lib/chat/files";
import { formatSize } from "@/lib/shared/text";
import { useLocale, useT } from "@/lib/i18n/client";

function Thumb({ attachment: a }: { attachment: StagedAttachment }) {
  const src = a.view === "image" ? a.localUrl : a.posterUrl;
  if (src)
    // eslint-disable-next-line @next/next/no-img-element -- local object URL, not a remote/optimizable src
    return <img src={src} alt="" className={`size-full object-cover ${a.view === "pdf" ? "object-top" : ""}`} />;
  if (a.description?.excerpt)
    return (
      <p className="size-full overflow-hidden whitespace-pre-wrap break-words p-2 text-[11px] leading-snug text-muted-foreground">
        {a.description.excerpt}
      </p>
    );
  return (
    <div className="flex size-full items-center justify-center bg-muted">
      <TypeTile name={a.file.name} />
    </div>
  );
}

/** Listens to a sound or video before it is sent. */
function Listen({ attachment: a }: { attachment: StagedAttachment }) {
  const t = useT();
  const media = React.useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = React.useState(false);
  useOnePlayer();
  const video = a.view === "video";
  return (
    <>
      {/* A <video> plays sound files as well. */}
      <video
        ref={media}
        data-chat-media="tray"
        src={a.localUrl}
        preload="none"
        playsInline
        hidden={!video || !playing}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        className="absolute inset-0 size-full bg-black object-contain"
      />
      <button
        type="button"
        onClick={() => (playing ? media.current?.pause() : void media.current?.play().catch(() => {}))}
        aria-label={playing ? t("Pause {name}", { name: a.file.name }) : t("Play {name}", { name: a.file.name })}
        className="absolute bottom-1.5 left-1.5 flex size-7 items-center justify-center rounded-full bg-black/65 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {playing ? <Pause className="size-3.5" aria-hidden /> : <Play className="ml-0.5 size-3.5" aria-hidden />}
      </button>
    </>
  );
}

/** The chosen files, before the message is sent. */
export function AttachmentTray({
  attachments,
  onRemove,
  onRetry,
  onCaptionChange,
}: {
  attachments: StagedAttachment[];
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onCaptionChange: (id: string, caption: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  if (attachments.length === 0) return null;

  return (
    <ul className="mb-2 flex max-h-[45dvh] flex-wrap gap-2 overflow-y-auto" aria-label={t("Files to send")}>
      {attachments.map((a) => {
        const { durationMs, pages } = a.description ?? {};
        const detail = [
          durationMs ? clock(durationMs) : pages ? (pages === 1 ? t("1 page") : t("{count} pages", { count: pages })) : null,
          formatSize(a.file.size, locale),
        ];
        return (
          <li key={a.id} className="flex w-40 flex-col overflow-hidden rounded-xl border bg-card">
            <div className="relative h-24 w-full shrink-0">
              <Thumb attachment={a} />
              {a.localUrl && (a.view === "audio" || a.view === "video") ? <Listen attachment={a} /> : null}
              <button
                type="button"
                onClick={() => onRemove(a.id)}
                className="absolute right-1.5 top-1.5 flex size-7 items-center justify-center rounded-full border bg-background text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={
                  a.status === "uploading"
                    ? t("Cancel the upload of {name}", { name: a.file.name })
                    : t("Remove {name}", { name: a.file.name })
                }
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
            <div className="space-y-1 p-2">
              <p className="truncate text-xs font-medium" title={a.file.name}>
                {a.file.name}
              </p>
              {a.status === "uploading" ? (
                <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
                  <div
                    role="progressbar"
                    aria-label={t("Uploading {name}", { name: a.file.name })}
                    aria-valuenow={a.progress}
                    className="h-1 flex-1 overflow-hidden rounded-full bg-muted"
                  >
                    <div className="h-full bg-primary transition-[width]" style={{ width: `${a.progress}%` }} />
                  </div>
                  {a.progress}%
                </div>
              ) : a.status === "uploaded" ? (
                <p className="truncate text-xs text-muted-foreground">{detail.filter(Boolean).join(" · ")}</p>
              ) : a.status === "held" ? (
                <p className="text-xs text-muted-foreground">
                  {t("You're on mobile data and this video is {size}.", { size: formatSize(a.file.size, locale) })}
                </p>
              ) : (
                <p role="alert" className="flex gap-1 text-xs text-destructive">
                  <AlertCircle className="mt-0.5 size-3 shrink-0" aria-hidden /> <span className="min-w-0 break-words">{a.error}</span>
                </p>
              )}
              {a.status === "error" || a.status === "held" ? (
                <button
                  type="button"
                  onClick={() => onRetry(a.id)}
                  className="flex items-center gap-1 rounded-md py-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {a.status === "error" ? <RotateCcw className="size-3" aria-hidden /> : <Upload className="size-3" aria-hidden />}
                  {a.status === "error" ? t("Try again") : t("Upload anyway")}
                </button>
              ) : null}
              {a.status === "uploading" || a.status === "uploaded" ? (
                <input
                  value={a.caption}
                  onChange={(e) => onCaptionChange(a.id, e.target.value)}
                  placeholder={t("Add a caption…")}
                  aria-label={t("Caption for {name}", { name: a.file.name })}
                  maxLength={500}
                  className="w-full rounded-md bg-transparent py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
