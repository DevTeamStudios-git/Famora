"use client";

import * as React from "react";
import { AlarmClock, Clock3, Ellipsis, Globe2, Hourglass, Timer as TimerIcon, X } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { ToolSurface } from "@/components/tools/surface";
import { IconButton } from "@/components/tools/ui";
import { useTap } from "@/components/tools/provider";
import { AlarmsView } from "./alarms-view";
import { ClockView } from "./clock-view";
import { useClockFormat } from "./format";
import { useKeeper } from "./keeper";
import { MoreView } from "./more-view";
import { StopwatchView } from "./stopwatch-view";
import { TABS, openTab, tabOf, watchHash, type Tab } from "./tabs";
import { TimerView } from "./timer-view";
import { WorldView } from "./world-view";
import "./clock.css";

const ICONS = { clock: Clock3, alarms: AlarmClock, timer: Hourglass, stopwatch: TimerIcon, world: Globe2, more: Ellipsis };
const VIEWS = { clock: ClockView, alarms: AlarmsView, timer: TimerView, stopwatch: StopwatchView, world: WorldView, more: MoreView };

export function ClockApp() {
  const t = useT();
  const tap = useTap();
  const tab = React.useSyncExternalStore(watchHash, () => tabOf(window.location.hash), () => "clock" as const);
  const View = VIEWS[tab];
  const names: Record<Tab, string> = { clock: t("Clock"), alarms: t("Alarms"), timer: t("Timer"), stopwatch: t("Stopwatch"), world: t("World"), more: t("More") };
  return (
    <ToolSurface title={t("Clock")}>
      <div className="t-body c-body">
        <nav className="c-tabs" aria-label={t("Clock")}>
          {TABS.map((name) => {
            const Icon = ICONS[name];
            return (
              <button key={name} type="button" aria-current={name === tab ? "page" : undefined} onClick={() => { tap(); openTab(name); }}>
                <Icon size={20} aria-hidden /><span>{names[name]}</span>
              </button>
            );
          })}
        </nav>
        <Missed />
        <section key={tab} className="c-view" aria-label={names[tab]}><View /></section>
      </div>
    </ToolSurface>
  );
}

/** Alarms this browser was too late for: closed, asleep, or nobody answered. */
function Missed() {
  const t = useT();
  const format = useClockFormat();
  const { desk, alarms, forgetMissed } = useKeeper();
  if (!desk?.missed.length) return null;
  const names = desk.missed.slice(-3).map((item) => {
    const label = alarms?.find((alarm) => alarm.id === item.id)?.label;
    return label ? `${format.time(item.first)} (${label})` : format.time(item.first);
  });
  return (
    <div className="t-note c-missed" role="status">
      <AlarmClock size={18} aria-hidden />
      <div><b>{t("Missed in this browser")}</b><div className="c-break">{names.join(", ")}</div></div>
      <IconButton look="ghost" label={t("Close")} onClick={forgetMissed}><X size={18} /></IconButton>
    </div>
  );
}
