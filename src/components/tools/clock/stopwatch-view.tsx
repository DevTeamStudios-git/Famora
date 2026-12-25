"use client";

import * as React from "react";
import { Flag, Pause, Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { MAIN_STOPWATCH, NEW_STOPWATCH, addLap, elapsed, lapList, readStopwatch, startWatch, stopWatch, stopwatchTime, type Stopwatch } from "@/lib/tools/clock";
import { useToolRecords, useToolStore } from "@/components/tools/provider";
import { Button } from "@/components/tools/ui";
import { pressedAt } from "./format";

export function StopwatchView() {
  const t = useT();
  const store = useToolStore();
  const rows = useToolRecords("clock", "stopwatch");
  const watch = React.useMemo(() => readStopwatch(rows?.find((row) => row.id === MAIN_STOPWATCH)?.data), [rows]);
  const running = watch.startedAt !== null;
  const now = useFrames(running);
  const laps = React.useMemo(() => lapList(watch), [watch]);
  const total = elapsed(watch, now);
  const edit = (change: (watch: Stopwatch) => Stopwatch) =>
    void store.edit([{ id: MAIN_STOPWATCH, tool: "clock", kind: "stopwatch", change: (data) => ({ ...data, ...change(readStopwatch(data)) }) }])
      .catch(() => toast.error(t("Your change could not be saved on this device.")));
  const reset = () => {
    edit(() => NEW_STOPWATCH);
    if (watch.laps.length) toast(t("Stopwatch reset"), { action: { label: t("Undo"), onClick: () => edit(() => watch) } });
  };
  if (!rows) return null;
  return (
    <div className="c-two">
      <div className="c-watch t-in">
        <p className={`c-left t-num${total >= 3_600_000 ? " long" : ""}`} role="timer">{stopwatchTime(total)}</p>
        {running && laps.length > 0 && <p className="t-muted t-num">{t("Lap {number}", { number: laps.length + 1 })} · {stopwatchTime(total - watch.laps[watch.laps.length - 1])}</p>}
        <div className="t-actions c-center">
          {running
            ? <Button onClick={() => { const at = pressedAt(); edit((current) => addLap(current, at)); }}><Flag size={18} aria-hidden />{t("Lap")}</Button>
            : <Button onClick={reset} disabled={total === 0}><RotateCcw size={18} aria-hidden />{t("Reset")}</Button>}
          {running
            ? <Button look="primary" strong onClick={() => { const at = pressedAt(); edit((current) => stopWatch(current, at)); }}><Pause size={18} aria-hidden />{t("Stop")}</Button>
            : <Button look="primary" strong onClick={() => { const at = pressedAt(); edit((current) => startWatch(current, at)); }}><Play size={18} aria-hidden />{total ? t("Continue") : t("Start")}</Button>}
        </div>
      </div>
      <div className="t-card t-in" style={{ "--i": 1 } as React.CSSProperties}>
        {laps.length ? (
          <div className="c-laps" tabIndex={0} role="region" aria-label={t("Laps")}>
            <table>
              <thead><tr><th scope="col">{t("Lap")}</th><th scope="col">{t("Split")}</th><th scope="col">{t("Total")}</th></tr></thead>
              <tbody>
                {laps.map((lap) => (
                  <tr key={lap.number} className={lap.mark ?? undefined}>
                    <th scope="row">{lap.number}{lap.mark && <span className="c-mark">{lap.mark === "best" ? t("Fastest") : t("Slowest")}</span>}</th>
                    <td className="t-num">{stopwatchTime(lap.split)}</td><td className="t-num">{stopwatchTime(lap.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="t-muted c-empty">{t("Laps show here. The fastest and the slowest are marked.")}</p>}
      </div>
    </div>
  );
}

/** The time at every frame while something runs. */
function useFrames(on: boolean) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!on) return;
    let frame = requestAnimationFrame(function tick() {
      setNow(Date.now());
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [on]);
  return now;
}
