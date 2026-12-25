"use client";

import * as React from "react";
import { useT } from "@/lib/i18n/client";
import type { Key } from "@/lib/tools/calculator/keypad";
import { activeKey, MEMORY_KEYS, mirrored, PAD_KEYS, SCIENTIFIC_PAD, STANDARD_PADS, type KeyTone, type Pad } from "@/lib/tools/calculator/keys";
import { accentOf, readList } from "@/lib/tools/settings";
import { useLook, useTap } from "@/components/tools/provider";
import { useCalculator } from "@/components/tools/calculator/state";

/**
 * One key. A click never takes the focus, so Enter keeps meaning "equals";
 * someone who moves with Tab presses a key with the space bar.
 */
export function PadButton({ face, label, tone, strong, onPress, children, ...props }: Omit<React.ComponentProps<"button">, "onClick"> & {
  face?: string; label: string; tone: KeyTone; strong?: boolean; onPress: () => void;
}) {
  const tap = useTap();
  const { settings } = useCalculator();
  const effect = settings["calculator.press"];
  return (
    <button
      type="button"
      data-key={label}
      className="c-key"
      data-tone={tone}
      aria-label={label}
      title={face && face.length > 1 && face !== label ? label : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (effect !== "ripple" && effect !== "glow") return;
        const box = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty("--x", `${event.clientX - box.left}px`);
        event.currentTarget.style.setProperty("--y", `${event.clientY - box.top}px`);
        // Starts the effect again when a key is pressed twice in a row.
        delete event.currentTarget.dataset.hit;
        void event.currentTarget.offsetWidth;
        event.currentTarget.dataset.hit = "";
      }}
      onClick={() => { tap(strong ? "strong" : "light"); onPress(); }}
      {...props}
    >
      <span>{children ?? face}</span>
    </button>
  );
}

/** Shape, size and colours of the keys as the member set them. */
export function usePadStyle(): { "data-shape": string; "data-press": string; "data-colors": string; style: React.CSSProperties } {
  const { settings } = useCalculator();
  const { look } = useLook();
  const own = settings["calculator.colors"] === "custom" && look !== "contrast";
  const colors = own
    ? Object.fromEntries((["digit", "operator", "function", "equals"] as const).flatMap((tone) => {
        const { fill, ink } = accentOf(settings[`calculator.${tone}Color`], look);
        return [[`--k-${tone}`, fill], [`--k-${tone}-ink`, ink]];
      }))
    : {};
  return {
    "data-shape": settings["calculator.shape"], "data-press": settings["calculator.press"], "data-colors": own ? "custom" : "theme",
    style: { ...colors, "--k-gap": `${settings["calculator.gap"]}px`, "--k-height": `${settings["calculator.height"]}px` } as React.CSSProperties,
  };
}

export function usePad(kind: "standard" | "scientific"): Pad {
  const { settings } = useCalculator();
  const layout = settings["calculator.layout"];
  const own = kind === "standard" ? layout === "custom" : settings["calculator.sciLayout"] === "custom";
  const pad: Pad = own
    ? kind === "standard"
      ? { columns: settings["calculator.columns"], keys: readList(settings["calculator.keys"]) }
      : { columns: settings["calculator.sciColumns"], keys: readList(settings["calculator.sciKeys"]) }
    : kind === "scientific" || layout === "custom" ? SCIENTIFIC_PAD : STANDARD_PADS[layout];
  return settings["calculator.mirror"] ? mirrored(pad) : pad;
}

export function Keypad({ pad, memory = true }: { pad: Pad; memory?: boolean }) {
  const t = useT();
  const look = usePadStyle();
  const { press, run, second, hyp, angle, fixedNotation, decimal, memory: kept, settings, canUndo, canRedo } = useCalculator();
  const button = (id: string, index: number) => {
    const key = PAD_KEYS[activeKey(id, second, hyp)];
    if (!key) return null;
    const { command } = key;
    const pressed = command === "second" ? second : command === "hyp" ? hyp : command === "notation" ? fixedNotation : undefined;
    const empty = (command === "memoryClear" || command === "memoryRecall" || command === "memoryList") && kept.length === 0;
    const nothing = (command === "undo" && !canUndo) || (command === "redo" && !canRedo);
    const label = command === "angle" ? `${t(key.label)}: ${t(angle === "deg" ? "Degrees" : angle === "rad" ? "Radians" : "Gradians")}` : t(key.label);
    return (
      <PadButton
        key={`${id}-${index}`}
        label={label}
        tone={key.tone}
        face={command === "angle" ? angle.toUpperCase() : id === "dot" ? decimal : key.face}
        strong={key.tone === "equals"}
        aria-pressed={pressed}
        disabled={empty || nothing}
        onPress={() => (command ? run(command) : press(key.press as Key))}
      />
    );
  };
  return (
    <div className="c-pads" {...look}>
      {memory && settings["calculator.memoryKeys"] && <div className="c-memory" role="group" aria-label={t("Memory keys")}>{MEMORY_KEYS.map(button)}</div>}
      <div className="c-pad" role="group" aria-label={t("Keypad")} style={{ gridTemplateColumns: `repeat(${pad.columns}, minmax(0, 1fr))` }} data-dense={pad.columns > 5 ? "" : undefined}>
        {pad.keys.map(button)}
      </div>
    </div>
  );
}
