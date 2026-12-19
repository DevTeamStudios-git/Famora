"use client";

import { useEffect, useState } from "react";

import type { SessionView } from "@/lib/games/projections";
import { signCurrentQuestionImage } from "@/server/actions/game-session";

/** Signed URL for the live question's image (null while loading or without one). */
export function useQuestionImage(view: Pick<SessionView, "sessionId" | "question">) {
  const [image, setImage] = useState<{ key: string; url: string | null } | null>(null);
  const key = view.question?.imagePath ? view.question.sessionQuestionId : null;
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void signCurrentQuestionImage({ sessionId: view.sessionId }).then((result) => {
      if (!cancelled) setImage({ key, url: result.ok ? result.data.url : null });
    });
    return () => {
      cancelled = true;
    };
  }, [key, view.sessionId]);
  return key && image?.key === key ? image.url : null;
}
