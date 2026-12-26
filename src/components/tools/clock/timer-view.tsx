"use client";

import * as React from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import {
  LABEL_LIMIT, MAIN_TIMER, TIMER_PRESETS, countdown, draftLength, fromParts, nextDraft, pauseTimer, readTimer, resetTimer, setDuration, snoozeTimer,
  startTimer, timeLeft, timerFraction, timerPhase, toParts, type LengthDraft, type Timer,
} from "@/lib/tools/clock";
import { CLOCK_SETTINGS } from "@/lib/tools/clock-settings";
import { useToolSettings, useToolStore } from "@/components/tools/provider";
import { Button, Segmented, Switch } from "@/components/tools/ui";
import { snoozeOptions } from "./alarms-view";
import { Digits } from "./clock-view";
import { pressedAt, useClockFormat, useNow } from "./format";
import { useKeeper } from "./keeper";
import { ReachNote } from "./notices";
import { SoundChoice } from "./sound-choice";
import { DurationEntry } from "./time-entry";

const ROUND = 2 * Math.PI * 92;

export function TimerView() {
  const t = useT();
  const id = React.useId();
  const store = useToolStore();
  const format = useClockFormat();
  const { timers, device, ringer } = useKeeper();
  const { values } = useToolSettings(CLOCK_SETTINGS);
  const fresh = React.useMemo(() => readTimer({ duration: 25 * 60_000, snooze: 10, sound: values["clock.sound"], vibrate: values["clock.vibrate"] })!, [values]);
  const timer: Timer = timers?.find((item) => item.id === MAIN_TIMER) ?? fresh;
  const now = useNow(200);
  const phase = timerPhase(timer, now);
  const ready = phase === "ready";
  // Kept here while typing: 0:00:00 on the way to another time cannot be saved.
  const [draft, setDraft] = React.useState<LengthDraft | null>(null);
  const length = draftLength(draft, timer.duration);

  const edit = (change: (timer: Timer) => Timer) =>
    void store.edit([{ id: MAIN_TIMER, tool: "clock", kind: "timer", change: (data) => ({ ...data, ...change(readTimer(data) ?? fresh) }) }])
      .catch(() => toast.error(t("Your change could not be saved on this device.")));
  const setLength = (ms: number) => { setDraft((current) => nextDraft(current, timer.duration, ms)); if (ms > 0) edit((current) => setDuration(current, ms, pressedAt())); };
  const start = () => { void ringer.unlock(); const at = pressedAt(); edit((current) => startTimer(current, at, device)); };
  const pause = () => { const at = pressedAt(); edit((current) => pauseTimer(current, at)); };

  const left = ready ? length : timeLeft(timer, now);
  const states = {
    ready: t("Ready"), paused: t("Paused"), done: t("Time is up"),
    running: timer.endsAt === null ? "" : t("Ends at {time}", { time: format.time(timer.endsAt) }),
  };
  if (!timers) return null;
  return (
    <div className="c-two">
      <div className="c-dial t-in">
        <svg viewBox="0 0 200 200" aria-hidden className={phase}>
          <circle className="track" cx="100" cy="100" r="92" />
          <circle className="bar" cx="100" cy="100" r="92" strokeDasharray={ROUND} strokeDashoffset={ROUND * (1 - (ready ? 1 : timerFraction(timer, now)))} transform="rotate(-90 100 100)" />
        </svg>
        <div className="c-dial-text">
          {timer.name && <p className="c-break">{timer.name}</p>}
          <p className={`c-left${left >= 3_600_000 ? " long" : ""}`} role="timer" aria-label={countdown(left)}><Digits text={countdown(left)} /></p>
          <p className="t-muted" role="status">{states[phase]}</p>
        </div>
        <div className="t-actions c-center">
          <Button onClick={() => edit(resetTimer)} disabled={ready}><RotateCcw size={18} aria-hidden />{phase === "done" ? t("Stop") : t("Reset")}</Button>
          {phase === "running" ? <Button look="primary" strong onClick={pause}><Pause size={18} aria-hidden />{t("Pause")}</Button>
            : phase === "done" ? timer.snooze > 0 && <Button look="primary" strong onClick={() => { const at = pressedAt(); edit((current) => snoozeTimer(current, at)); }}>{t("Snooze {minutes} min", { minutes: timer.snooze })}</Button>
            : <Button look="primary" strong onClick={start} disabled={!device || length === 0}><Play size={18} aria-hidden />{phase === "paused" ? t("Continue") : t("Start")}</Button>}
        </div>
        {phase === "running" && timer.device !== device && <p className="t-muted c-note">{t("Started on another device. It rings there.")}</p>}
      </div>
      <div className="t-group">
        <section className="t-card t-group t-in" style={{ "--i": 1 } as React.CSSProperties} aria-labelledby={`${id}d`}>
          <h2 id={`${id}d`}>{t("Duration")}</h2>
          <DurationEntry {...toParts(length)} disabled={!ready} onChange={(parts) => setLength(fromParts(parts))} />
          <div className="t-actions" role="group" aria-label={t("Presets")}>
            {TIMER_PRESETS.map((minutes) => <Button key={minutes} disabled={!ready} aria-pressed={length === minutes * 60_000} className="c-chip" onClick={() => setLength(minutes * 60_000)}>{t("{minutes} min", { minutes })}</Button>)}
          </div>
          {!ready && <p className="t-muted">{t("Reset the timer to change its duration.")}</p>}
        </section>
        <section className="t-card t-group t-in" style={{ "--i": 2 } as React.CSSProperties} aria-labelledby={`${id}o`}>
          <h2 id={`${id}o`}>{t("When it is done")}</h2>
          <TimerName key={timer.name} name={timer.name} onSave={(name) => edit((current) => ({ ...current, name }))} />
          <SoundChoice value={timer.sound} onChange={(sound) => edit((current) => ({ ...current, sound }))} />
          <div className="c-field"><span>{t("Snooze")}</span><Segmented label={t("Snooze")} value={String(timer.snooze)} options={snoozeOptions(t, timer.snooze)} onChange={(snooze) => edit((current) => ({ ...current, snooze: Number(snooze) }))} /></div>
          <div className="t-row"><span id={`${id}v`} className="t-row-label">{t("Vibrate")}</span><Switch checked={timer.vibrate} onChange={(vibrate) => edit((current) => ({ ...current, vibrate }))} aria-labelledby={`${id}v`} /></div>
        </section>
        <ReachNote />
      </div>
    </div>
  );
}

function TimerName({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const t = useT();
  const [text, setText] = React.useState(name);
  return (
    <label className="c-field"><span>{t("Name")}</span>
      <input className="t-field" value={text} maxLength={LABEL_LIMIT} placeholder={t("Focus, pasta, workout…")} onChange={(event) => setText(event.target.value)} onBlur={() => { if (text.trim() !== name) onSave(text); }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
    </label>
  );
}
