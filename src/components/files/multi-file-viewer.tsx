"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

export type ViewerFile = {
  id: string;
  title: string;
  url?: string;
  mediaType?: string;
  detail?: string;
};

function isTextLike(mediaType?: string) {
  return (
    !!mediaType &&
    (/^text\//.test(mediaType) ||
      mediaType === "application/json" ||
      /xml/.test(mediaType))
  );
}

function Preview({ file }: { file: ViewerFile }) {
  const t = useT();
  // Results are keyed by URL so switching files never shows stale text.
  const [loaded, setLoaded] = useState<{
    url: string;
    text: string | null;
    error: boolean;
  } | null>(null);
  const textLike = isTextLike(file.mediaType);
  const current = loaded && loaded.url === file.url ? loaded : null;
  const text = current?.text ?? null;
  const textError = current?.error ?? false;

  useEffect(() => {
    const url = file.url;
    if (!textLike || !url) return;
    let alive = true;
    fetch(url)
      .then((res) => res.text())
      .then((body) => {
        if (alive) setLoaded({ url, text: body.slice(0, 100000), error: false });
      })
      .catch(() => {
        if (alive) setLoaded({ url, text: null, error: true });
      });
    return () => {
      alive = false;
    };
  }, [file.url, textLike]);

  if (!file.url) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
        <AlertTriangle className="h-8 w-8" />
        <p className="text-sm">{t("This file has no stored copy to preview.")}</p>
      </div>
    );
  }

  if (file.mediaType?.startsWith("image/")) {
    return (
      <div className="flex flex-1 items-center justify-center overflow-hidden">
        <Image
          unoptimized
          width={1600}
          height={900}
          src={file.url}
          alt={file.title}
          className="max-h-full max-w-full object-contain"
        />
      </div>
    );
  }

  if (file.mediaType?.startsWith("video/")) {
    return (
      <video
        key={file.url}
        src={file.url}
        controls
        autoPlay
        className="max-h-full max-w-full"
      />
    );
  }

  if (file.mediaType?.startsWith("audio/")) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <audio key={file.url} src={file.url} controls autoPlay />
      </div>
    );
  }

  if (file.mediaType === "application/pdf" || /pdf/.test(file.mediaType ?? "")) {
    return (
      <iframe
        key={file.url}
        src={file.url}
        title={file.title}
        className="h-full w-full flex-1 rounded-lg border bg-background"
      />
    );
  }

  if (textLike) {
    if (textError) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
          <AlertTriangle className="h-8 w-8" />
          <p className="text-sm">{t("Could not load text preview.")}</p>
        </div>
      );
    }
    if (text === null) {
      return (
        <div className="flex flex-1 items-center justify-center text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      );
    }
    return (
      <div className="flex-1 overflow-auto rounded-lg border bg-muted/40 p-4">
        <pre className="whitespace-pre-wrap break-words font-mono text-sm">
          {text}
        </pre>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
      <FileText className="h-10 w-10" />
      <p className="text-sm">{t("No inline preview available for this file type.")}</p>
      <a
        href={file.url}
        download
        className="flex items-center gap-2 text-sm text-primary underline"
      >
        <Download className="h-4 w-4" />
        {t("Download to view")}</a>
    </div>
  );
}

export function MultiFileViewer({
  files,
  index,
  onIndexChange,
  onClose,
}: {
  files: ViewerFile[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const file = files[index];

  useEffect(() => {
    if (!file) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "ArrowRight") onIndexChange(Math.min(index + 1, files.length - 1));
      if (event.key === "ArrowLeft") onIndexChange(Math.max(index - 1, 0));
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [file, index, files.length, onIndexChange]);

  if (!file) return null;
  const atStart = index <= 0;
  const atEnd = index >= files.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("File viewer: {title}", { title: file.title })}
      className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur-sm"
    >
      {/* Header */}
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <span className="famora-mark flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-muted text-xs font-semibold">
          {String(index + 1).padStart(2, "0")}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{file.title}</h2>
          <p className="text-xs text-muted-foreground">
            {t("{current} of {total}", { current: index + 1, total: files.length })}
            {file.mediaType ? ` · ${file.mediaType}` : ""}
            {file.detail ? ` · ${file.detail}` : ""}
          </p>
        </div>
        {file.url && (
          <a
            href={file.url}
            download
            aria-label={t("Download {title}", { title: file.title })}
            className="rounded-md p-2 hover:bg-muted"
          >
            <Download className="h-4 w-4" />
          </a>
        )}
        <button
          type="button"
          aria-label={t("Close viewer")}
          onClick={onClose}
          className="rounded-md p-2 hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="relative flex flex-1 overflow-hidden p-4">
        {!atStart && (
          <button
            type="button"
            aria-label={t("Previous file")}
            onClick={() => onIndexChange(index - 1)}
            className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-full border bg-background/90 p-2 shadow-sm hover:bg-muted"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        <div className="mx-auto flex w-full max-w-4xl flex-col">
          <Preview file={file} />
        </div>
        {!atEnd && (
          <button
            type="button"
            aria-label={t("Next file")}
            onClick={() => onIndexChange(index + 1)}
            className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-full border bg-background/90 p-2 shadow-sm hover:bg-muted"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Filmstrip */}
      <div className="flex items-center gap-2 overflow-x-auto border-t px-4 py-2">
        {files.map((item, i) => (
          <button
            key={item.id}
            type="button"
            aria-label={t("Open {title}", { title: item.title })}
            aria-current={i === index}
            onClick={() => onIndexChange(i)}
            className={cn(
              "h-14 w-20 shrink-0 overflow-hidden rounded-md border p-0 text-[10px]",
              i === index
                ? "ring-2 ring-ring"
                : "opacity-70 hover:opacity-100",
            )}
            title={item.title}
          >
            {item.url && item.mediaType?.startsWith("image/") ? (
              <Image
                width={80}
                height={56}
                unoptimized
                src={item.url}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center px-1 text-center leading-tight text-muted-foreground">
                {item.mediaType?.replace(/^[^/]+\//, "") || t("file")}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
