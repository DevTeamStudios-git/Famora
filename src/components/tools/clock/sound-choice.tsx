"use client";

import * as React from "react";
import { FileMusic, Square, Trash2, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { cleanLabel, dropOwnSound, isOwnSound, OWN_SOUNDS, readOwnSound, SOUND_NAMES, type OwnSound, type Sound } from "@/lib/tools/clock";
import { useToolRecords, useToolStore } from "@/components/tools/provider";
import { Button, IconButton, ToolDialog } from "@/components/tools/ui";
import { useKeeper } from "./keeper";
import { addOwnSound, SoundError } from "./own-sound";

/** The member's own sounds, oldest first. */
function useOwnSounds() {
  const rows = useToolRecords("clock", "sound");
  return React.useMemo(() => (rows ?? []).flatMap(({ id, data }) => {
    const info = readOwnSound(data);
    return info ? [{ ...info, id, sound: `own:${id}` as OwnSound }] : [];
  }).sort((a, b) => a.added - b.added), [rows]);
}
/** Plays a sound for a moment, as loud as an alarm. */
function useListen() {
  const { ringer, volume } = useKeeper();
  const [playing, setPlaying] = React.useState<Sound | null>(null);
  const stop = React.useCallback(() => { ringer.stop(); setPlaying(null); }, [ringer]);
  React.useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(stop, isOwnSound(playing) ? 8000 : 3000);
    return () => window.clearTimeout(timer);
  }, [playing, stop]);
  React.useEffect(() => () => ringer.stop(), [ringer]);
  return { playing, stop, play: (sound: Sound) => { setPlaying(sound); void ringer.start(sound, { vibrate: false, volume }); } };
}

function AddSound({ count, onAdd }: { count: number; onAdd?: (sound: OwnSound) => void }) {
  const t = useT();
  const store = useToolStore();
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const add = async (file: File) => {
    setBusy(true);
    try {
      const { sound, cut } = await addOwnSound(store, file);
      toast.success(cut ? t("Sound added. Only its first 30 seconds are used.") : t("Sound added."));
      onAdd?.(sound);
    } catch (error) {
      toast.error(t(error instanceof SoundError ? error.message : "Your change could not be saved on this device."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button disabled={busy || count >= OWN_SOUNDS} onClick={() => input.current?.click()}><FileMusic size={18} aria-hidden />{busy ? t("Adding…") : t("Add your own sound")}</Button>
      <input ref={input} type="file" accept="audio/*" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void add(file); }} />
    </>
  );
}

/** Built-in sounds and own ones in one list, each heard when it is chosen. */
export function SoundSelect({ value, onChange, adding = false, ...aria }: { value: Sound; onChange: (sound: Sound) => void; adding?: boolean; "aria-labelledby"?: string }) {
  const t = useT();
  const own = useOwnSounds();
  const { playing, play, stop } = useListen();
  // One that was deleted rings as the first of the list.
  const shown = isOwnSound(value) && !own.some((item) => item.sound === value) ? "digital" : value;
  const choose = (sound: Sound) => { onChange(sound); play(sound); };
  return (
    <div className="t-actions c-sound">
      <select className="t-field" value={shown} onChange={(event) => choose(event.target.value as Sound)} {...aria}>
        <optgroup label={t("Built-in sounds")}>{SOUND_NAMES.map(([sound, name]) => <option key={sound} value={sound}>{t(name)}</option>)}</optgroup>
        {own.length > 0 && <optgroup label={t("Your sounds")}>{own.map((item) => <option key={item.id} value={item.sound}>{item.name || t("Your sound")}</option>)}</optgroup>}
      </select>
      <IconButton label={playing ? t("Stop") : t("Listen")} onClick={() => (playing ? stop() : play(shown))}>{playing ? <Square size={18} /> : <Volume2 size={18} />}</IconButton>
      {adding && <AddSound count={own.length} onAdd={choose} />}
    </div>
  );
}
export function SoundChoice({ value, onChange }: { value: Sound; onChange: (sound: Sound) => void }) {
  const t = useT();
  const id = React.useId();
  return <div className="c-field"><span id={id}>{t("Sound")}</span><SoundSelect value={value} onChange={onChange} adding aria-labelledby={id} /></div>;
}

/** Adding, naming and deleting own sounds, under the sound settings. */
export function OwnSounds() {
  const t = useT();
  const store = useToolStore();
  const own = useOwnSounds();
  const { playing, play, stop } = useListen();
  const [leaving, setLeaving] = React.useState<(typeof own)[number] | null>(null);
  const failed = () => toast.error(t("Your change could not be saved on this device."));
  const rename = (id: string, name: string) => {
    if (name) void store.edit([{ id, tool: "clock", kind: "sound", change: (data) => data && { ...data, name } }]).catch(failed);
  };
  return (
    <div className="t-group">
      <div className="t-row">
        <div>
          <div className="t-row-label">{t("Your sounds")}</div>
          <p className="t-muted">{t("Up to {count} sounds of 30 seconds. They are saved to your account and also ring without a connection.", { count: OWN_SOUNDS })}</p>
        </div>
        <AddSound count={own.length} />
      </div>
      {own.length > 0 && (
        <ul className="c-sounds">
          {own.map((item) => (
            <li key={item.id}>
              <input className="t-field" key={item.name} defaultValue={item.name} maxLength={60} aria-label={t("Name")} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                onBlur={(event) => { const name = cleanLabel(event.target.value); if (!name) event.target.value = item.name; else if (name !== item.name) rename(item.id, name); }} />
              <span className="t-muted">{t("{count} s", { count: Math.max(1, Math.round(item.ms / 1000)) })}</span>
              <IconButton label={`${playing === item.sound ? t("Stop") : t("Listen")}: ${item.name}`} onClick={() => (playing === item.sound ? stop() : play(item.sound))}>{playing === item.sound ? <Square size={18} /> : <Volume2 size={18} />}</IconButton>
              <IconButton label={`${t("Delete")}: ${item.name}`} onClick={() => setLeaving(item)}><Trash2 size={18} /></IconButton>
            </li>
          ))}
        </ul>
      )}
      <ToolDialog title={t("Delete this sound?")} description={t("Alarms and timers that use it will ring with “Digital”.")} open={leaving !== null} onClose={() => setLeaving(null)}>
        <div className="t-actions">
          <Button onClick={() => setLeaving(null)}>{t("Cancel")}</Button>
          <Button look="danger" onClick={() => { if (leaving) { stop(); void store.edit(dropOwnSound(leaving.id, leaving.parts)).catch(failed); } setLeaving(null); }}>{t("Delete")}</Button>
        </div>
      </ToolDialog>
    </div>
  );
}
