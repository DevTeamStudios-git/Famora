"use client";

// Plays a slide's video and keeps it close to the host's playback.
//
// YouTube and Vimeo are driven through their embeds' postMessage APIs (no
// provider script runs in our page); uploads use a <video>. Followers seek
// only when they drift noticeably: this is "together", not frame-exact.

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Play, Volume2, VolumeX, VideoOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { embedUrl, videoPositionMs, watchUrl, type SlideState, type VideoSource } from "@/lib/games/builder/slides";
import type { GameClock } from "@/components/games/live/use-countdown";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const DRIFT_SECONDS = 1.5;
const LOAD_TIMEOUT_MS = 12_000;
const START_TIMEOUT_MS = 3_000;

type Commands = { play: () => void; pause: () => void; seek: (seconds: number) => void; mute: (muted: boolean) => void };
type Phase = "loading" | "ready" | "error";

const ORIGINS = { youtube: "https://www.youtube-nocookie.com", vimeo: "https://player.vimeo.com" } as const;

export function VideoPlayer({
  source,
  uploadUrl,
  poster,
  title,
  video,
  clock,
  role,
  follow,
  controls,
  onEnded,
  onFailed,
  className,
}: {
  source: VideoSource | null;
  uploadUrl: string | null;
  poster?: string | null;
  title: string;
  /** The host's playback; ignored when `follow` is off. */
  video: SlideState["video"];
  clock: GameClock;
  /** "viewer": watching alone, outside a game. */
  role: "host" | "player" | "viewer";
  follow: boolean;
  /** Show the video's own controls. */
  controls: boolean;
  onEnded?: () => void;
  /** Whether the "can't play here" message is showing. */
  onFailed?: (failed: boolean) => void;
  className?: string;
}) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const element = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  // Taking long. The message shows, but a player that still arrives wins.
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // One room, many phones: only the host's screen makes sound at first.
  const [muted, setMuted] = useState(role === "player");
  const position = useRef(0);
  const ended = useRef(onEnded);
  const failed = useRef(onFailed);
  useEffect(() => {
    ended.current = onEnded;
    failed.current = onFailed;
  });
  const isFailed = !source || phase === "error" || (slow && phase === "loading");
  useEffect(() => failed.current?.(isFailed), [isFailed]);

  const kind = source?.kind;
  const origin = kind === "youtube" || kind === "vimeo" ? ORIGINS[kind] : null;
  const src =
    source && origin ? embedUrl(source, { controls, origin: typeof window === "undefined" ? "" : window.location.origin }) : null;

  const post = useCallback(
    (message: unknown) => origin && frame.current?.contentWindow?.postMessage(JSON.stringify(message), origin),
    [origin],
  );
  const commands = useCallback((): Commands => {
    if (kind === "youtube") {
      const run = (func: string, ...args: unknown[]) => post({ event: "command", func, args });
      return {
        play: () => run("playVideo"),
        pause: () => run("pauseVideo"),
        seek: (s) => run("seekTo", s, true),
        mute: (m) => run(m ? "mute" : "unMute"),
      };
    }
    if (kind === "vimeo") {
      const run = (method: string, value?: unknown) => post({ method, value });
      return { play: () => run("play"), pause: () => run("pause"), seek: (s) => run("setCurrentTime", s), mute: (m) => run("setMuted", m) };
    }
    const el = element.current;
    return {
      play: () => void el?.play().catch(() => setBlocked(true)),
      pause: () => el?.pause(),
      seek: (s) => {
        if (el) el.currentTime = s;
      },
      mute: (m) => {
        if (el) el.muted = m;
      },
    };
  }, [kind, post]);

  // What the embed tells us. Only messages from its own frame and origin count.
  useEffect(() => {
    if (!origin) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      let data: { event?: string; info?: unknown; data?: { seconds?: number }; method?: string };
      try {
        data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (kind === "youtube") {
        const info = data.info as { currentTime?: number; playerState?: number } | number | null;
        if (data.event === "onReady" || data.event === "initialDelivery") setPhase((p) => (p === "error" ? p : "ready"));
        if (data.event === "onError") setPhase("error");
        const state = data.event === "onStateChange" ? (info as number) : typeof info === "object" ? info?.playerState : undefined;
        if (typeof info === "object" && typeof info?.currentTime === "number") position.current = info.currentTime;
        if (state !== undefined) setPlaying(state === 1);
        if (state === 0) ended.current?.();
      } else {
        if (data.event === "ready") {
          setPhase("ready");
          for (const name of ["play", "pause", "finish", "timeupdate", "error"]) post({ method: "addEventListener", value: name });
        } else if (data.event === "play") setPlaying(true);
        else if (data.event === "pause") setPlaying(false);
        else if (data.event === "timeupdate" || data.event === "playProgress") position.current = data.data?.seconds ?? position.current;
        else if (data.event === "finish") {
          setPlaying(false);
          ended.current?.();
        } else if (data.event === "error") setPhase("error");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [origin, kind, post]);

  // YouTube only talks once it has been told somebody is listening.
  const listen = () => {
    if (kind !== "youtube") return;
    post({ event: "listening", id: 1, channel: "widget" });
    for (const name of ["onReady", "onStateChange", "onError"]) post({ event: "command", func: "addEventListener", args: [name] });
  };

  useEffect(() => {
    if (phase !== "loading" || !source) return;
    const timer = window.setTimeout(() => setSlow(true), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [phase, source]);

  useEffect(() => {
    if (phase === "ready") commands().mute(muted);
  }, [phase, muted, commands]);

  // Follow the host.
  const status = video?.status;
  const stamp = video ? `${video.status}:${video.at}` : "";
  useEffect(() => {
    if (phase !== "ready" || !follow || !video) return;
    const player = commands();
    const sync = () => {
      const target = videoPositionMs(video, clock.now()) / 1000;
      if (Math.abs(position.current - target) > DRIFT_SECONDS) {
        player.seek(target);
        position.current = target;
      }
    };
    if (video.status === "playing") {
      sync();
      player.play();
      const drift = window.setInterval(sync, 5_000);
      return () => window.clearInterval(drift);
    }
    player.pause();
    if (video.status !== "ended") sync();
    // `stamp` identifies the host's last action; `video` itself is a new object on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, follow, stamp, commands, clock]);

  // Told to play but nothing moves: the browser wants a tap first.
  useEffect(() => {
    if (phase !== "ready" || !follow || status !== "playing" || playing) return;
    const timer = window.setTimeout(() => setBlocked(true), START_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [phase, follow, status, playing]);
  const needsTap = blocked && !playing && follow && status === "playing";

  const link = source ? watchUrl(source) : null;
  const fallback = (extra?: string) => (
    <Frame className={cn(className, extra)}>
      <VideoOff className="size-8" aria-hidden />
      <p className="text-[17px] font-semibold">{t("This video can't play here")}</p>
      <p className="max-w-sm text-[14px] opacity-80">
        {role === "host"
          ? t("It may be private, removed or blocked from other sites. You can move on to the next slide.")
          : role === "viewer"
            ? t("It may be private, removed or blocked from other sites.")
            : t("Watch it on the host's screen. The game goes on from there.")}
      </p>
      {link ? (
        <a href={link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-[14px] font-medium underline underline-offset-4">
          <ExternalLink className="size-4" aria-hidden /> {t("Open the video")}
        </a>
      ) : null}
    </Frame>
  );

  if (!source || phase === "error" || (kind === "upload" && !uploadUrl)) {
    if (kind === "upload" && uploadUrl === null && phase !== "error")
      return <Frame className={className}>{t("Loading the video…")}</Frame>;
    return fallback();
  }

  return (
    <div className={cn("relative aspect-video w-full overflow-hidden rounded-2xl bg-black", className)}>
      {src ? (
        <iframe
          ref={frame}
          src={src}
          title={title || t("Video")}
          onLoad={listen}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          className={cn("absolute inset-0 size-full border-0", !controls && !needsTap && "pointer-events-none")}
        />
      ) : (
        <video
          ref={element}
          src={uploadUrl!}
          poster={poster ?? undefined}
          controls={controls}
          muted={muted}
          playsInline
          preload="auto"
          onLoadedMetadata={() => setPhase("ready")}
          onError={() => setPhase("error")}
          onPlaying={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(event) => {
            position.current = event.currentTarget.currentTime;
          }}
          onEnded={() => {
            setPlaying(false);
            ended.current?.();
          }}
          className="absolute inset-0 size-full object-contain"
          aria-label={title || t("Video")}
        />
      )}
      {slow && phase === "loading" ? fallback("absolute inset-0 z-10 size-full max-w-none bg-black") : null}
      {needsTap ? (
        <div className="absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/80 to-transparent p-4">
          <Button
            type="button"
            onClick={() => {
              setBlocked(false);
              const player = commands();
              if (video) player.seek(videoPositionMs(video, clock.now()) / 1000);
              player.play();
            }}
          >
            <Play aria-hidden /> {t("Tap to join the video")}
          </Button>
        </div>
      ) : null}
      {!controls && phase === "ready" ? (
        <button
          type="button"
          onClick={() => setMuted(!muted)}
          aria-pressed={!muted}
          className="absolute top-3 right-3 inline-flex h-11 items-center gap-1.5 rounded-full bg-black/60 px-3.5 text-[13px] font-medium text-white hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {muted ? <VolumeX className="size-4" aria-hidden /> : <Volume2 className="size-4" aria-hidden />}
          {muted ? t("Sound off") : t("Sound on")}
        </button>
      ) : null}
    </div>
  );
}

function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      role="status"
      className={cn("flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-2xl bg-black/80 p-5 text-center text-white", className)}
    >
      {children}
    </div>
  );
}
