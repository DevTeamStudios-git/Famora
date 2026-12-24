"use client";

import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { TroubleNote } from "@/components/chat/files/parts";
import { useOnePlayer, useTrouble } from "@/components/chat/files/use-chat-file";
import { clock } from "@/lib/chat/files";
import { useT } from "@/lib/i18n/client";

/** A poster with a play mark. Nothing of the video loads before it is pressed. */
export function VideoPlayer({
  url,
  posterUrl,
  name,
  durationMs,
  width,
  height,
  refresh,
  onDownload,
}: {
  url: string | null;
  posterUrl: string | null;
  name: string;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  refresh?: () => Promise<boolean>;
  onDownload?: () => void;
}) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const from = useRef(0);
  const { trouble, onError, onReady, retry } = useTrouble(refresh);
  useOnePlayer();
  useEffect(() => {
    if (started) video.current?.focus();
  }, [started]);

  // Tall videos stay within the screen.
  const ratio = width && height ? width / height : 16 / 9;
  const frame = { aspectRatio: ratio, width: `min(100%, 24rem, calc(60dvh * ${ratio}))` };
  if (trouble)
    return (
      <div className="w-full max-w-sm rounded-xl border bg-card p-3">
        <p className="mb-1 truncate text-sm font-medium">{name}</p>
        <TroubleNote trouble={trouble} onRetry={() => void retry()} onDownload={onDownload} />
      </div>
    );
  return (
    <div className="overflow-hidden rounded-xl bg-black" style={frame}>
      {started ? (
        <video
          ref={video}
          data-chat-media="video"
          src={url ?? undefined}
          poster={posterUrl ?? undefined}
          aria-label={name}
          controls
          autoPlay
          playsInline
          className="size-full"
          onTimeUpdate={(event) => (from.current = event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => {
            onReady();
            if (from.current) event.currentTarget.currentTime = from.current;
          }}
          onError={onError}
        />
      ) : (
        <button
          type="button"
          disabled={!url && !refresh}
          onClick={() => {
            if (!url) void retry();
            setStarted(true);
          }}
          aria-label={t("Play {name}", { name })}
          className="relative block size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {posterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed, expiring address
            <img src={posterUrl} alt="" className="size-full object-cover" onError={(event) => (event.currentTarget.hidden = true)} />
          ) : null}
          <span className="absolute inset-0 m-auto flex size-12 items-center justify-center rounded-full bg-black/65 text-white">
            <Play className="ml-0.5 size-5 fill-current" aria-hidden />
          </span>
          {durationMs ? (
            <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-1.5 py-0.5 text-xs tabular-nums text-white">
              {clock(durationMs)}
            </span>
          ) : null}
        </button>
      )}
    </div>
  );
}
