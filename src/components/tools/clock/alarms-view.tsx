"use client";

import * as React from "react";
import { AlarmClockPlus, BellOff, Plus, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import {
  LABEL_LIMIT, REPEATS, SNOOZES, alarmProblem, deviceZone, isActive, nextRing, readAlarm, saveAlarm, switchAlarm,
  type Alarm, type Repeat, type SavedAlarm,
} from "@/lib/tools/clock";
import { CLOCK_SETTINGS } from "@/lib/tools/clock-settings";
import { useToolSettings, useToolStore } from "@/components/tools/provider";
import { Button, Segmented, Switch, ToolDialog } from "@/components/tools/ui";
import { pressedAt, useClockFormat, useNow, type ClockFormat } from "./format";
import { useKeeper } from "./keeper";
import { ReachNote } from "./notices";
import { SoundChoice } from "./sound-choice";
import { WallTimeEntry } from "./time-entry";

type T = ReturnType<typeof useT>;
export const repeatNames = (t: T): Record<Repeat, string> => ({ once: t("Once"), daily: t("Every day"), weekdays: t("Weekdays"), weekends: t("Weekends"), custom: t("Custom") });
const repeatText = (alarm: Alarm, t: T, format: ClockFormat) =>
  alarm.repeat === "custom" ? format.week.filter((day) => alarm.days.includes(day)).map((day) => format.dayName(day, "short")).join(", ") || t("No days chosen") : repeatNames(t)[alarm.repeat];

export function AlarmsView() {
  const t = useT();
  const store = useToolStore();
  const format = useClockFormat();
  const { alarms, desk, ringer } = useKeeper();
  const now = useNow(10_000);
  const zone = deviceZone();
  const { values } = useToolSettings(CLOCK_SETTINGS);
  const [editing, setEditing] = React.useState<{ id: string; before: Alarm | null; draft: Alarm } | null>(null);
  const failed = () => toast.error(t("Your change could not be saved on this device."));

  const add = () => {
    const at = pressedAt();
    const draft = readAlarm({
      hour: (new Date(at).getHours() + 1) % 24, minute: 0, repeat: "once", on: true, sound: values["clock.sound"],
      snooze: Number(values["clock.snooze"]), vibrate: values["clock.vibrate"], challenge: values["clock.challenge"] ? "maths" : "none",
    })!;
    setEditing({ id: crypto.randomUUID(), before: null, draft });
  };
  const rings = (alarm: Alarm, at: number) => {
    const next = nextRing(alarm, at, zone);
    if (next) toast.success(t("Rings in {time}", { time: format.left(next - at) }));
  };
  const save = async (draft: Alarm) => {
    if (!editing) return;
    void ringer.unlock();
    const at = pressedAt();
    let saved!: Alarm;
    try {
      await store.edit([{ id: editing.id, tool: "clock", kind: "alarm", change: (data) => ({ ...data, ...(saved = saveAlarm(readAlarm(data) ?? editing.before, draft, at, zone)) }) }]);
      setEditing(null);
      rings(saved, at);
    } catch { failed(); }
  };
  const turn = (alarm: SavedAlarm, on: boolean) => {
    const { id, ...draft } = alarm;
    if (on && alarmProblem(alarm)) return setEditing({ id, before: draft, draft });
    void ringer.unlock();
    const at = pressedAt();
    store.edit([{ id, tool: "clock", kind: "alarm", change: (data) => { const read = readAlarm(data); return read ? { ...data, ...switchAlarm(read, on, at, zone) } : data; } }]).catch(failed);
    if (on) rings(switchAlarm(alarm, true, at, zone), at);
  };
  const remove = ({ id, ...data }: SavedAlarm) => {
    setEditing(null);
    store.edit([{ id, tool: "clock", kind: "alarm", change: () => null }]).then(() => {
      toast(t("Alarm deleted"), { action: { label: t("Undo"), onClick: () => void store.edit([{ id, tool: "clock", kind: "alarm", change: () => data }]).catch(failed) } });
    }, failed);
  };

  const sorted = [...(alarms ?? [])].sort((a, b) => a.hour - b.hour || a.minute - b.minute || a.id.localeCompare(b.id));
  return (
    <>
      <div className="t-head"><h2>{t("Alarms")}</h2><Button look="primary" onClick={add}><Plus size={18} aria-hidden />{t("Add alarm")}</Button></div>
      <ReachNote />
      {alarms && !sorted.length && (
        <div className="t-card c-empty t-in"><AlarmClockPlus size={36} aria-hidden /><p><b>{t("No alarms yet")}</b></p><p className="t-muted">{t("Alarms you set here also ring on your phone in the Famora app.")}</p></div>
      )}
      <ul className="c-list">
        {sorted.map((alarm, index) => {
          const active = isActive(alarm, now, zone);
          const next = nextRing(alarm, now, zone);
          const snoozed = active || alarm.on ? desk?.snoozed[alarm.id]?.until : undefined;
          const { digits, half } = format.wallParts(alarm.hour, alarm.minute);
          const name = `${format.wallTime(alarm.hour, alarm.minute)}${alarm.label ? `, ${alarm.label}` : ""}`;
          return (
            <li key={alarm.id} className={`t-card c-alarm t-in${active ? "" : " off"}`} style={{ "--i": index } as React.CSSProperties}>
              <button type="button" className="c-open" onClick={() => { const { id, ...draft } = alarm; setEditing({ id, before: draft, draft }); }}>
                <span className="sr-only">{t("Edit")}: </span>
                <span className="c-time t-num">{digits}{half && <small> {half}</small>}</span>
                {alarm.label && <span className="c-break"><b>{alarm.label}</b></span>}
                <span className="t-muted">
                  {[repeatText(alarm, t, format), alarm.challenge === "maths" && t("Sum"), snoozed ? t("Snoozed until {time}", { time: format.time(snoozed, zone) }) : next && t("in {time}", { time: format.left(next - now) })].filter(Boolean).join(" · ")}
                </span>
              </button>
              <Switch checked={active} onChange={(on) => turn(alarm, on)} aria-label={name} />
            </li>
          );
        })}
      </ul>
      <ToolDialog title={editing?.before ? t("Edit alarm") : t("New alarm")} open={editing !== null} onClose={() => { ringer.stop(); setEditing(null); }}>
        {editing && <AlarmEditor key={editing.id} first={editing.draft} format={format} onSave={(draft) => { ringer.stop(); void save(draft); }} onDelete={editing.before ? () => { ringer.stop(); remove({ id: editing.id, ...editing.before! }); } : undefined} />}
      </ToolDialog>
    </>
  );
}

function AlarmEditor({ first, format, onSave, onDelete }: { first: Alarm; format: ClockFormat; onSave: (alarm: Alarm) => void; onDelete?: () => void }) {
  const t = useT();
  const id = React.useId();
  const [draft, setDraft] = React.useState(first);
  const [problem, setProblem] = React.useState(false);
  const set = (next: Partial<Alarm>) => { setProblem(false); setDraft((current) => ({ ...current, ...next })); };
  const names = repeatNames(t);
  return (
    <form className="t-group" onSubmit={(event) => { event.preventDefault(); if (alarmProblem(draft)) setProblem(true); else onSave(draft); }}>
      <WallTimeEntry hour={draft.hour} minute={draft.minute} format={format} onChange={(hour, minute) => set({ hour, minute })} />
      <label className="c-field"><span>{t("Name")}</span><input className="t-field" value={draft.label} maxLength={LABEL_LIMIT} placeholder={t("Wake up, gym, school…")} onChange={(event) => set({ label: event.target.value })} /></label>
      <div className="c-field"><span>{t("Repeat")}</span><Segmented label={t("Repeat")} value={draft.repeat} options={REPEATS.map((value) => [value, names[value]] as const)} onChange={(repeat) => set({ repeat })} /></div>
      {draft.repeat === "custom" && (
        <div className="c-days" role="group" aria-label={t("Days")} aria-describedby={problem ? `${id}p` : undefined}>
          {format.week.map((day) => (
            <button key={day} type="button" aria-pressed={draft.days.includes(day)} aria-label={format.dayName(day, "long")} onClick={() => set({ days: draft.days.includes(day) ? draft.days.filter((other) => other !== day) : [...draft.days, day] })}>
              {format.dayName(day, "short")}
            </button>
          ))}
        </div>
      )}
      {problem && <p id={`${id}p`} role="alert" className="t-note"><TriangleAlert size={18} aria-hidden />{t("Choose at least one day.")}</p>}
      <SoundChoice value={draft.sound} onChange={(sound) => set({ sound })} />
      <div className="c-field"><span>{t("Snooze")}</span><Segmented label={t("Snooze")} value={String(draft.snooze)} options={snoozeOptions(t, draft.snooze)} onChange={(snooze) => set({ snooze: Number(snooze) })} /></div>
      <div className="t-row"><span id={`${id}v`} className="t-row-label">{t("Vibrate")}</span><Switch checked={draft.vibrate} onChange={(vibrate) => set({ vibrate })} aria-labelledby={`${id}v`} /></div>
      <div className="t-row"><span id={`${id}c`} className="t-row-label">{t("Solve a sum to stop")}</span><Switch checked={draft.challenge === "maths"} onChange={(on) => set({ challenge: on ? "maths" : "none" })} aria-labelledby={`${id}c`} /></div>
      {onDelete && !first.on && <p className="t-muted c-inline"><BellOff size={16} aria-hidden />{t("This alarm is off. Saving does not turn it on.")}</p>}
      <div className="t-actions">
        {onDelete && <Button look="danger" onClick={onDelete} className="c-first"><Trash2 size={18} aria-hidden />{t("Delete")}</Button>}
        <Button type="submit" look="primary" strong>{t("Save")}</Button>
      </div>
    </form>
  );
}
/** The usual choices, and the one it has when that came from elsewhere. */
export const snoozeOptions = (t: T, current: number) =>
  [...new Set<number>([...SNOOZES, current])].sort((a, b) => a - b).map((minutes) => [String(minutes), minutes ? t("{minutes} min", { minutes }) : t("Off")] as const);
