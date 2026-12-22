"use client";

// Title, image and video slides: shown by the host, seen by everyone.

import { useState } from "react";

import { useCountdown, type GameClock } from "@/components/games/live/use-countdown";
import { TitleArt } from "@/components/games/live/slides/title-art";
import { VideoPlayer } from "@/components/games/live/slides/video-player";
import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import { QuizoraMark } from "@/components/games/visuals";
import { readContent, type SlideBackground } from "@/lib/games/builder/slides";
import type { ParticipantView, SessionView } from "@/lib/games/projections";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export type StageMedia = { url: string | null; videoUrl: string | null; optionUrls: Record<string, string>; loading?: boolean };

/** A slide's coloured surface: the navy stage, or one of the six accents. */
export function SlideSurface({
  background,
  imageUrl,
  className,
  children,
}: {
  background: SlideBackground;
  /** Shown behind the content, under a shade that keeps text readable. */
  imageUrl?: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  const accent = background !== "stage" && !imageUrl;
  return (
    <section
      data-accent={accent ? background : undefined}
      className={cn(
        "relative isolate flex flex-1 flex-col overflow-hidden rounded-3xl",
        accent ? "play-slide-accent" : "play-stage text-[var(--play-stage-foreground)]",
        className,
      )}
    >
      {imageUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL */}
          <img src={imageUrl} alt="" className="absolute inset-0 -z-10 size-full object-cover" />
          <div className="absolute inset-0 -z-10 bg-[#0f1622]/70" aria-hidden />
        </>
      ) : null}
      {children}
    </section>
  );
}

type SlideProps = { view: SessionView; media: StageMedia; clock: GameClock; big?: boolean };

export function TitleSlide({ view, media, clock, big }: SlideProps) {
  const t = useT();
  const q = view.question!;
  const c = readContent("TITLE", q.content);
  const player = view.role === "PARTICIPANT" ? (view as ParticipantView).me : null;
  const countdown = useCountdown(c.countdownSeconds ? view.timing.phaseEndsAt : null, clock);
  return (
    <SlideSurface background={c.background} imageUrl={media.url} className={cn("items-center justify-center text-center", big ? "gap-[min(1rem,2vh)] px-6 py-[min(2.5rem,3vh)]" : "gap-4 px-6 py-10")}>
      {countdown && countdown.seconds > 0 ? (
        <p key={countdown.seconds} className="play-count text-[112px] font-bold leading-none tabular-nums sm:text-[160px]" role="timer" aria-live="assertive">
          {countdown.seconds}
        </p>
      ) : (
        <>
          {!player ? <QuizoraMark className={c.background === "stage" || media.url ? undefined : "[&_span_span]:text-current [&_svg]:rounded-full [&_svg]:bg-white [&_svg]:p-0.5 [&_svg]:text-[#1f2b3d]"} /> : null}
          {player?.avatar ? (
            <div className="quizora-avatar-idle w-28">
              <QuizAvatar avatar={player.avatar} variant="full" className="h-auto w-full" />
            </div>
          ) : media.url ? null : (
            <TitleArt template={c.template} className={cn("w-auto", big ? "h-[min(24vh,15rem)]" : "h-32")} />
          )}
          <h2 className={cn("max-w-4xl text-balance font-bold leading-[1.1]", big ? "text-[clamp(30px,8vh,64px)]" : "text-[28px]")}>{q.prompt}</h2>
          {c.subtitle ? <p className={cn("max-w-2xl text-balance font-medium opacity-90", big ? "text-[clamp(17px,3.4vh,28px)]" : "text-[17px]")}>{c.subtitle}</p> : null}
          {q.description ? <p className={cn("max-w-2xl whitespace-pre-line opacity-80", big ? "text-[16px] sm:text-[19px]" : "text-[15px]")}>{q.description}</p> : null}
          <p className="text-[14px] opacity-80 sm:text-[15px]">
            {[
              c.showHost ? t("Hosted by {name}", { name: view.hostName }) : null,
              player ? null : view.playerCount === 1 ? t("1 player") : t("{count} players", { count: view.playerCount }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {player ? (
            <p className="mt-2 rounded-full bg-black/20 px-4 py-2 text-[15px] font-medium">{c.message || t("Get ready! The host starts soon.")}</p>
          ) : null}
        </>
      )}
    </SlideSurface>
  );
}

export function ImageSlide({ view, media, big }: SlideProps) {
  const t = useT();
  const q = view.question!;
  const c = readContent("IMAGE", q.content);
  const showCaption = view.slideState.captionShown !== false && c.caption;
  const text = q.prompt || q.description || showCaption || c.attribution;
  const words = (
    <div className={cn("relative space-y-1.5", c.fit === "background" ? "mt-auto bg-gradient-to-t from-black/75 to-transparent px-6 pt-16 pb-6 text-white sm:px-10" : "px-5 pt-4 pb-5 sm:px-8")}>
      {q.prompt ? <h2 className={cn("font-semibold leading-tight", big ? "text-[24px] sm:text-[38px]" : "text-[21px]")}>{q.prompt}</h2> : null}
      {q.description ? <p className="max-w-3xl whitespace-pre-line text-[15px] opacity-90 sm:text-[17px]">{q.description}</p> : null}
      {showCaption ? <p className="max-w-3xl text-[16px] font-medium sm:text-[19px]">{c.caption}</p> : null}
      {c.attribution ? <p className="text-[12.5px] opacity-70">{t("Image: {credit}", { credit: c.attribution })}</p> : null}
    </div>
  );
  const alt = q.prompt || c.caption || t("Picture shown by the host");
  if (c.fit === "background")
    return (
      <SlideSurface background="stage" className={big ? "min-h-[max(300px,calc(100dvh-18rem))]" : "min-h-[52vh]"}>
        {media.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
          <img src={media.url} alt={alt} className="absolute inset-0 size-full object-cover" />
        ) : null}
        {text ? words : null}
      </SlideSurface>
    );
  return (
    <SlideSurface background={c.background}>
      <div className={cn("flex flex-1 items-center justify-center", c.fit === "contain" && "p-4 sm:p-6")}>
        {media.url ? (
          // The whole picture is always shown: tall and wide ones just scale down.
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
          <img
            src={media.url}
            alt={alt}
            className={cn("max-w-full object-contain", c.fit === "cover" ? "w-full" : "rounded-2xl", big ? "max-h-[max(220px,calc(100dvh-26rem))]" : "max-h-[56vh]")}
          />
        ) : (
          <div className="h-[36vh] w-full" role="status" aria-label={t("Loading…")} />
        )}
      </div>
      {text ? words : null}
    </SlideSurface>
  );
}

export function VideoSlide({ view, media, clock, big, onEnded }: SlideProps & { onEnded?: () => void }) {
  const t = useT();
  const q = view.question!;
  const c = readContent("VIDEO", q.content);
  const player = view.role === "PARTICIPANT";
  const status = view.slideState.video?.status ?? "idle";
  const follow = !player || c.hostControlled;
  const [failed, setFailed] = useState("");
  return (
    <SlideSurface background="stage" className={cn("gap-3 p-4 sm:p-6", player && "flex-none")}>
      <VideoPlayer
        key={q.sessionQuestionId}
        source={c.source}
        uploadUrl={media.videoUrl ?? (media.loading === false ? "" : null)}
        poster={media.url}
        title={q.prompt}
        video={view.slideState.video}
        clock={clock}
        role={player ? "player" : "host"}
        follow={follow}
        controls={player && !c.hostControlled ? true : player && c.playerControls}
        onEnded={onEnded}
        onFailed={() => setFailed(q.sessionQuestionId)}
        className={cn("mx-auto", big && "max-w-[max(300px,calc((100dvh-24rem)*16/9))]")}
      />
      {q.prompt ? <h2 className={cn("font-semibold", big ? "text-[22px] sm:text-[30px]" : "text-[20px]")}>{q.prompt}</h2> : null}
      {q.description ? <p className="whitespace-pre-line text-[15px] opacity-85">{q.description}</p> : null}
      {follow && failed !== q.sessionQuestionId && status !== "playing" ? (
        <p className="text-[14px] opacity-80" aria-live="polite">
          {status === "ended"
            ? t("The video is over.")
            : status === "paused"
              ? t("The host paused the video.")
              : player
                ? t("The host starts the video.")
                : t("Press Play to start the video for everyone.")}
        </p>
      ) : null}
    </SlideSurface>
  );
}
