"use client";

import * as React from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { shownHour, step, typedHour, typedNumber, withHalf } from "@/lib/tools/clock";
import { useTap } from "@/components/tools/provider";
import { Segmented } from "@/components/tools/ui";
import type { ClockFormat } from "./format";

const two = (value: number) => String(value).padStart(2, "0");

/** One part of a time: type it, use the arrow keys, the wheel or the buttons. */
function Part({ label, value, max, shown = two(value), read, disabled, onChange, start }: {
  label: string; value: number; max: number; shown?: string; read: (text: string) => number | null;
  disabled?: boolean; onChange: (value: number) => void; start?: boolean;
}) {
  const t = useT();
  const tap = useTap();
  const input = React.useRef<HTMLInputElement>(null);
  const [draft, setDraft] = React.useState<string | null>(null);
  const move = (by: number) => { if (disabled) return; setDraft(null); tap(); onChange(step(value, by, max)); };
  const latest = React.useRef(move);
  React.useEffect(() => { latest.current = move; });
  React.useEffect(() => {
    const field = input.current;
    // Only while it has the focus, so scrolling past does not change a time.
    const wheel = (event: WheelEvent) => {
      if (document.activeElement !== field) return;
      event.preventDefault();
      latest.current(event.deltaY < 0 ? 1 : -1);
    };
    field?.addEventListener("wheel", wheel, { passive: false });
    return () => field?.removeEventListener("wheel", wheel);
  }, []);
  const type = (text: string) => {
    const clean = text.replace(/\D/g, "").slice(-2);
    setDraft(clean);
    const number = read(clean);
    if (number !== null) onChange(number);
  };
  return (
    <div className="c-part">
      <button type="button" tabIndex={-1} disabled={disabled} aria-label={t("{name}: more", { name: label })} onClick={() => move(1)}><ChevronUp size={22} aria-hidden /></button>
      <input
        ref={input} className="t-num" inputMode="numeric" autoComplete="off" role="spinbutton" disabled={disabled}
        aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-valuetext={shown}
        {...(start ? { "data-autofocus": "" } : {})}
        value={draft ?? shown} onChange={(event) => type(event.target.value)} onFocus={(event) => event.target.select()} onBlur={() => setDraft(null)}
        onKeyDown={(event) => {
          const by = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[event.key];
          if (!by) return;
          event.preventDefault();
          move(by);
        }}
      />
      <button type="button" tabIndex={-1} disabled={disabled} aria-label={t("{name}: less", { name: label })} onClick={() => move(-1)}><ChevronDown size={22} aria-hidden /></button>
      <span className="t-muted" aria-hidden>{label}</span>
    </div>
  );
}

/** An alarm's time. `hour` is always 0 to 23, whatever the clock shows. */
export function WallTimeEntry({ hour, minute, format, onChange }: { hour: number; minute: number; format: ClockFormat; onChange: (hour: number, minute: number) => void }) {
  const t = useT();
  return (
    <div className="c-entry" role="group" aria-label={t("Alarm time")}>
      <Part label={t("Hours")} value={hour} max={23} start shown={two(shownHour(hour, format.twelve))} read={(text) => typedHour(text, format.twelve, hour)} onChange={(next) => onChange(next, minute)} />
      <b aria-hidden>:</b>
      <Part label={t("Minutes")} value={minute} max={59} read={(text) => typedNumber(text, 59)} onChange={(next) => onChange(hour, next)} />
      {format.twelve && (
        <Segmented label={t("Morning or afternoon")} value={hour >= 12 ? "pm" : "am"} options={[["am", format.half(false)], ["pm", format.half(true)]] as const} onChange={(half) => onChange(withHalf(hour, half === "pm"), minute)} />
      )}
    </div>
  );
}

export function DurationEntry({ hours, minutes, seconds, disabled, onChange }: { hours: number; minutes: number; seconds: number; disabled: boolean; onChange: (parts: { hours: number; minutes: number; seconds: number }) => void }) {
  const t = useT();
  const parts = { hours, minutes, seconds };
  const part = (key: keyof typeof parts, label: string, max: number) => (
    <Part label={label} value={parts[key]} max={max} disabled={disabled} read={(text) => typedNumber(text, max)} onChange={(value) => onChange({ ...parts, [key]: value })} />
  );
  return (
    <div className="c-entry" role="group" aria-label={t("Duration")}>
      {part("hours", t("Hours"), 99)}<b aria-hidden>:</b>{part("minutes", t("Minutes"), 59)}<b aria-hidden>:</b>{part("seconds", t("Seconds"), 59)}
    </div>
  );
}
