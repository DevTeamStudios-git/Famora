"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { TroubleNote } from "@/components/chat/files/parts";
import { useOnePlayer, useTrouble } from "@/components/chat/files/use-chat-file";
import { clock } from "@/lib/chat/files";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const SPEEDS = [1, 1.5, 2];

/** Plays a sound file or a voice message, and keeps playing while the chat scrolls. */
export function AudioPlayer({
  url,
  label,
  name,
  detail,
  durationMs,
  refresh,
  onDownload,
  actions,
  className,
}: {
  url: string | null;
  /** What the controls act on, for screen readers. */
  label: string;
  /** Shown above the controls. */
  name?: string;
  detail?: string;
  durationMs: number | null;
  refresh?: () => Promise<boolean>;
  onDownload?: () => void;
  actions?: React.ReactNode;
  className?: string;
}) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  // Recordings made in a browser often don't say how long they are.
  const [measured, setMeasured] = useState<number | null>(null);
  const [speed, setSpeed] = useState(1);
  /** Where to go on after the address was renewed. */
  const resume = useRef<{ at: number; play: boolean } | null>(null);
  const { trouble, onError, onReady, retry } = useTrouble(refresh);
  useOnePlayer();
  // A renewed address: nothing loads by itself, so go on playing. The position
  // comes back once the file is there.
  useEffect(() => {
    if (resume.current?.play) void audio.current?.play().catch(() => {});
  }, [url]);

  const total = (measured ?? durationMs ?? 0) / 1000;
  const toggle = () => {
    const element = audio.current;
    if (!element) return;
    if (!element.paused) return element.pause();
    resume.current = { at: element.currentTime, play: true };
    // A failure also fires "error", which is handled there.
    element.play().then(() => (resume.current = null), () => {});
  };
  const seek = (seconds: number) => {
    if (audio.current) audio.current.currentTime = seconds;
    setAt(seconds);
  };

  return (
    <div className={cn("w-full max-w-sm rounded-xl border bg-card px-3 py-2.5", className)}>
      {name ? (
        <div className="mb-1.5 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" title={name}>
              {name}
            </p>
            {detail ? <p className="text-xs text-muted-foreground">{detail}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {trouble ? (
        <TroubleNote trouble={trouble} onRetry={() => void retry()} onDownload={onDownload} />
      ) : (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggle}
            disabled={!url}
            aria-label={playing ? t("Pause {name}", { name: label }) : t("Play {name}", { name: label })}
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
          >
            {playing ? <Pause className="size-4" aria-hidden /> : <Play className="ml-0.5 size-4" aria-hidden />}
          </button>
          <input
            type="range"
            min={0}
            max={total || 1}
            step={0.1}
            value={Math.min(at, total || 1)}
            disabled={!url || !total}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label={t("Position in {name}", { name: label })}
            aria-valuetext={t("{at} of {total}", { at: clock(at * 1000), total: clock(total * 1000) })}
            className="h-4 min-w-0 flex-1 cursor-pointer accent-primary"
          />
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {clock((playing || at ? at : total) * 1000)}
          </span>
          <button
            type="button"
            onClick={() => {
              const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
              setSpeed(next);
              if (audio.current) audio.current.playbackRate = next;
            }}
            aria-label={t("Playback speed: {speed}×", { speed })}
            className="min-w-9 shrink-0 rounded-md px-1.5 py-1 text-xs font-medium tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {speed}×
          </button>
        </div>
      )}
      <audio
        ref={audio}
        data-chat-media="audio"
        src={url ?? undefined}
        preload={durationMs ? "none" : "metadata"}
        onError={() => {
          const element = audio.current;
          if (!element?.getAttribute("src")) return;
          resume.current ??= { at, play: false };
          setPlaying(false);
          onError();
        }}
        onLoadedMetadata={(event) => {
          const element = event.currentTarget;
          onReady();
          element.playbackRate = speed;
          if (Number.isFinite(element.duration)) setMeasured(element.duration * 1000);
          if (!resume.current) return;
          const { at: from, play } = resume.current;
          resume.current = null;
          if (from) element.currentTime = from;
          if (play) void element.play().catch(() => {});
        }}
        onDurationChange={(event) => {
          if (Number.isFinite(event.currentTarget.duration)) setMeasured(event.currentTarget.duration * 1000);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          seek(0);
        }}
      />
    </div>
  );
}
