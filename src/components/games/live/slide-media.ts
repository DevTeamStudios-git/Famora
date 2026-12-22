"use client";

import { useEffect, useState } from "react";

import type { SessionView } from "@/lib/games/projections";
import { signCurrentSlideMedia, type SlideMedia } from "@/server/actions/game-session";

const NONE: SlideMedia = { url: null, videoUrl: null, optionUrls: {} };

/** Short-lived links for the live slide's image, puzzle pictures or uploaded video. */
export function useSlideMedia(view: Pick<SessionView, "sessionId" | "question">): SlideMedia & { loading: boolean } {
  const [media, setMedia] = useState<{ key: string; value: SlideMedia } | null>(null);
  const slide = view.question;
  const uploaded = !!slide && "source" in slide.content && slide.content.source?.kind === "upload";
  const key = slide && (slide.imagePath || uploaded || slide.options.some((o) => o.hasImage)) ? slide.sessionQuestionId : null;
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void signCurrentSlideMedia({ sessionId: view.sessionId }).then((result) => {
      if (!cancelled) setMedia({ key, value: result.ok ? result.data : NONE });
    });
    return () => {
      cancelled = true;
    };
  }, [key, view.sessionId]);
  const ready = key !== null && media?.key === key;
  return { ...(ready ? media.value : NONE), loading: key !== null && !ready };
}
