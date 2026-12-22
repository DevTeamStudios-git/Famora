// What a host may do on the slide that is on screen: play or pause its video,
// show a caption, start the countdown, reveal the podium. Pure, like the
// state machine: the server stores the result; clients only ask for actions.

import {
  PODIUM_DONE,
  readContent,
  videoPositionMs,
  type SlideAction,
  type SlideState,
  type SlideType,
} from "@/lib/games/builder/slides";

export type LiveSlide = { type: SlideType; content?: unknown };

/** The state a slide starts in. */
export function initialSlideState(slide: LiveSlide | undefined, now: Date): SlideState {
  if (slide?.type === "VIDEO") {
    const { autoplay } = readContent("VIDEO", slide.content);
    return { video: { status: autoplay ? "playing" : "idle", positionMs: 0, at: now.toISOString() } };
  }
  if (slide?.type === "IMAGE") return { captionShown: !readContent("IMAGE", slide.content).captionHidden };
  if (slide?.type === "LEADERBOARD")
    return { podiumStep: readContent("LEADERBOARD", slide.content).stepByStep ? 0 : PODIUM_DONE };
  return {};
}

export type SlideActionResult =
  | { ok: true; state: SlideState; /** Move on at this time (the intro countdown). */ phaseEndsAt?: Date; /** Move on now. */ advance?: boolean }
  | { ok: false; error: string };

export function applySlideAction(
  slide: LiveSlide | undefined,
  state: SlideState,
  action: SlideAction,
  now: Date,
  /** Everyone's rank, so the podium skips places nobody holds. */
  ranks: readonly number[] = [1, 2, 3],
): SlideActionResult {
  const refuse: SlideActionResult = { ok: false, error: "This slide can't do that." };
  if (!slide) return refuse;
  const at = now.toISOString();

  if (action.startsWith("VIDEO_")) {
    if (slide.type !== "VIDEO") return refuse;
    const video = state.video ?? { status: "idle" as const, positionMs: 0, at };
    const positionMs = videoPositionMs(video, now.getTime());
    if (action === "VIDEO_PLAY")
      return { ok: true, state: { video: { status: "playing", positionMs: video.status === "ended" ? 0 : positionMs, at } } };
    if (action === "VIDEO_PAUSE")
      return video.status === "playing" ? { ok: true, state: { video: { status: "paused", positionMs, at } } } : { ok: true, state };
    if (action === "VIDEO_RESTART") return { ok: true, state: { video: { status: "playing", positionMs: 0, at } } };
    // Reported by the host's player. A late report after a pause is ignored.
    if (video.status !== "playing") return { ok: true, state };
    return {
      ok: true,
      state: { video: { status: "ended", positionMs, at } },
      advance: readContent("VIDEO", slide.content).advanceOnEnd,
    };
  }
  if (action === "CAPTION_SHOW" || action === "CAPTION_HIDE")
    return slide.type === "IMAGE" ? { ok: true, state: { captionShown: action === "CAPTION_SHOW" } } : refuse;
  if (action === "COUNTDOWN") {
    const seconds = slide.type === "TITLE" ? readContent("TITLE", slide.content).countdownSeconds : 0;
    return seconds ? { ok: true, state, phaseEndsAt: new Date(now.getTime() + seconds * 1000) } : refuse;
  }
  if (slide.type !== "LEADERBOARD") return refuse;
  const step = state.podiumStep ?? PODIUM_DONE;
  if (action === "PODIUM_ALL") return { ok: true, state: { podiumStep: PODIUM_DONE } };
  // Step 1 shows third place, 2 second, 3 first, 4 the whole list.
  let next = step + 1;
  while (next < 3 && !ranks.includes(4 - next)) next++;
  return { ok: true, state: { podiumStep: Math.min(PODIUM_DONE, next) } };
}
