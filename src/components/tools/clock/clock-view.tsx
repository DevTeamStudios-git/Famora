"use client";

import * as React from "react";
import { AlarmClock, ChevronRight, Hourglass } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { countdown, deviceZone, greetingAt, offsetLabel, timeLeft, timerPhase, wallAt } from "@/lib/tools/clock";
import { CLOCK_SETTINGS } from "@/lib/tools/clock-settings";
import { useToolSettings } from "@/components/tools/provider";
import { useClockFormat, useNow } from "./format";
import { useKeeper } from "./keeper";
import { openTab } from "./tabs";

export function ClockView() {
  const t = useT();
  const format = useClockFormat();
  const now = useNow();
  const zone = deviceZone();
  const { values } = useToolSettings(CLOCK_SETTINGS);
  const { next, timers } = useKeeper();
  const wall = wallAt(now, zone);
  const greeting = { morning: t("Good morning"), afternoon: t("Good afternoon"), evening: t("Good evening"), night: t("Good night") }[greetingAt(wall.hour)];
  const { digits, half } = format.parts(now, zone, true);
  const face = values["clock.face"];
  const running = timers?.find((timer) => timerPhase(timer, now) === "running");
  return (
    <>
      <header className="c-hello t-in">
        <div><h2>{greeting}</h2><p className="t-muted">{format.date(now, zone)}</p></div>
        <p className="c-zone"><b>{zone.replace(/_/g, " ")}</b><span className="t-muted t-num">{offsetLabel(now, zone)}</span></p>
      </header>
      <div className={`t-card c-face t-in${face === "both" ? " both" : ""}`} style={{ "--i": 1 } as React.CSSProperties}>
        {face !== "analog" && <p className="c-digital"><span className="sr-only">{format.time(now, zone)}</span><Digits text={digits} />{half && <small aria-hidden>{half}</small>}</p>}
        {face !== "digital" && <Analog wall={wall} label={format.time(now, zone)} />}
      </div>
      <div className="c-next">
        <button type="button" className="t-card c-link t-in" style={{ "--i": 2 } as React.CSSProperties} onClick={() => openTab("alarms")}>
          <AlarmClock size={22} aria-hidden />
          <span><b>{next ? format.time(next.at, zone) : t("No alarm set")}</b><span className="t-muted c-break">{next ? [next.alarm.label, t("in {time}", { time: format.left(next.at - now) })].filter(Boolean).join(" · ") : t("Set an alarm")}</span></span>
          <ChevronRight size={18} aria-hidden />
        </button>
        <button type="button" className="t-card c-link t-in" style={{ "--i": 3 } as React.CSSProperties} onClick={() => openTab("timer")}>
          <Hourglass size={22} aria-hidden />
          <span><b className="t-num">{running ? countdown(timeLeft(running, now)) : t("No timer running")}</b><span className="t-muted c-break">{running ? running.name || t("Timer") : t("Start a timer")}</span></span>
          <ChevronRight size={18} aria-hidden />
        </button>
      </div>
    </>
  );
}

/** Only the digits that change move. */
export function Digits({ text }: { text: string }) {
  return <span className="c-digits t-num" aria-hidden>{[...text].map((char, index) => <span key={`${text.length - index}/${char}`} className={/\d/.test(char) ? "d" : "s"}>{char}</span>)}</span>;
}

function Analog({ wall, label }: { wall: { hour: number; minute: number; second: number }; label: string }) {
  const seconds = wall.hour * 3600 + wall.minute * 60 + wall.second;
  // Goes on counting past midnight, or the hands would spin back once a day.
  const [turn, setTurn] = React.useState({ seconds, total: seconds });
  if (turn.seconds !== seconds) {
    const moved = (seconds - turn.seconds + 86_400) % 86_400;
    setTurn({ seconds, total: turn.total + moved });
  }
  const hand = (degrees: number) => ({ transform: `rotate(${degrees}deg)` });
  return (
    <svg className="c-analog" viewBox="0 0 200 200" role="img" aria-label={label}>
      <circle className="rim" cx="100" cy="100" r="97" />
      {Array.from({ length: 60 }, (_, i) => <line key={i} className={i % 5 ? "tick" : "tick hour"} x1="100" x2="100" y1="9" y2={i % 5 ? 13 : 18} transform={`rotate(${i * 6} 100 100)`} />)}
      {[12, 3, 6, 9].map((n) => <text key={n} x={100 + 69 * Math.sin((n * Math.PI) / 6)} y={100 - 69 * Math.cos((n * Math.PI) / 6)}>{n}</text>)}
      <line className="hand h" x1="100" y1="108" x2="100" y2="54" style={hand(turn.total / 120)} />
      <line className="hand m" x1="100" y1="110" x2="100" y2="30" style={hand(turn.total / 10)} />
      <line className="hand s" x1="100" y1="116" x2="100" y2="22" style={hand(turn.total * 6)} />
      <circle className="pin" cx="100" cy="100" r="4.5" />
    </svg>
  );
}
