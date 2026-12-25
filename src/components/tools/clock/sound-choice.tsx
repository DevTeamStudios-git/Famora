"use client";

import * as React from "react";
import { Square, Volume2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { SOUNDS, type Sound } from "@/lib/tools/clock";
import { IconButton, Segmented } from "@/components/tools/ui";
import { useKeeper } from "./keeper";

export function SoundChoice({ value, onChange }: { value: Sound; onChange: (sound: Sound) => void }) {
  const t = useT();
  const { ringer } = useKeeper();
  const [playing, setPlaying] = React.useState(false);
  const names: Record<Sound, string> = { digital: t("Digital"), classic: t("Classic"), gentle: t("Gentle"), loud: t("Loud") };
  const play = (sound: Sound) => { setPlaying(true); void ringer.start(sound, { vibrate: false, volume: 0.6 }); };
  React.useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => { ringer.stop(); setPlaying(false); }, 3000);
    return () => window.clearTimeout(timer);
  }, [playing, value, ringer]);
  React.useEffect(() => () => ringer.stop(), [ringer]);
  return (
    <div className="c-field">
      <span>{t("Sound")}</span>
      <div className="t-actions">
        <Segmented label={t("Sound")} value={value} options={SOUNDS.map((sound) => [sound, names[sound]] as const)} onChange={(sound) => { onChange(sound); play(sound); }} />
        <IconButton label={playing ? t("Stop") : t("Listen")} onClick={() => { if (playing) { ringer.stop(); setPlaying(false); } else play(value); }}>{playing ? <Square size={18} /> : <Volume2 size={18} />}</IconButton>
      </div>
    </div>
  );
}
