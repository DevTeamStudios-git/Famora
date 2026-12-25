"use client";

import * as React from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { clockText, finishPomodoro, freshPomodoro, leftOf, pausePomodoro, startPomodoro } from "@/lib/notes/pomodoro";
import { IconButton } from "@/components/tools/ui";

export function PomodoroTimer() {
  const t = useT();
  const [timer, setTimer] = React.useState(freshPomodoro);
  const [now, setNow] = React.useState(() => Date.now());
  const running = timer.endsAt !== null;
  React.useEffect(() => {
    if (!running) return;
    const tick = () => {
      setNow(Date.now());
      if (leftOf(timer, Date.now()) > 0) return;
      setTimer(finishPomodoro(timer));
      const text = timer.phase === "focus" ? t("Time for a break.") : t("Back to writing.");
      toast(text, { duration: 15_000 });
      if (document.hidden && "Notification" in window && Notification.permission === "granted") try { new Notification("Famora", { body: text }); } catch { /* Some phones only allow it from a service worker. */ }
    };
    const every = window.setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(every); document.removeEventListener("visibilitychange", tick); };
  }, [timer, running, t]);
  const left = leftOf(timer, running ? now : 0);
  return (
    <span className="n-timer" role="group" aria-label={t("Focus timer")}>
      <IconButton look="ghost" label={running ? t("Pause the timer") : t("Start the timer")} onClick={() => { const at = Date.now(); setNow(at); setTimer(running ? pausePomodoro(timer, at) : startPomodoro(timer, at)); }}>{running ? <Pause size={16} /> : <Play size={16} />}</IconButton>
      <span className="t-num" role="timer" title={timer.phase === "focus" ? t("Focus") : t("Break")}>{clockText(left)}</span>
      <IconButton look="ghost" label={t("Start over")} onClick={() => setTimer(freshPomodoro())}><RotateCcw size={16} /></IconButton>
    </span>
  );
}
