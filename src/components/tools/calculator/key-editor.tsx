"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { KEY_OPTIONS, PAD_KEYS, SCIENTIFIC_PAD, STANDARD_PADS } from "@/lib/tools/calculator/keys";
import { ListChoice } from "@/components/tools/list-choice";
import { Button, Range } from "@/components/tools/ui";
import { useCalculator } from "@/components/tools/calculator/state";

/** Changes the keypad that is open. The first change copies it, so the ready-made ones stay as they are. */
export function KeyEditor() {
  const t = useT();
  const { settings, set, setAll, mode } = useCalculator();
  const id = React.useId();
  const scientific = mode === "scientific";
  const own = scientific ? settings["calculator.sciLayout"] === "custom" : settings["calculator.layout"] === "custom";
  const layout = settings["calculator.layout"];
  const ready = scientific || layout === "custom" ? SCIENTIFIC_PAD : STANDARD_PADS[layout];
  const keys = own ? settings[scientific ? "calculator.sciKeys" : "calculator.keys"] : ready.keys.join(",");
  const columns = own ? settings[scientific ? "calculator.sciColumns" : "calculator.columns"] : ready.columns;
  const save = (nextKeys: string, nextColumns: number) => setAll(scientific
    ? { "calculator.sciKeys": nextKeys, "calculator.sciColumns": nextColumns, "calculator.sciLayout": "custom" }
    : { "calculator.keys": nextKeys, "calculator.columns": nextColumns, "calculator.layout": "custom" });
  return (
    <div className="t-group">
      <ListChoice label={t("Keypad")} value={keys} options={KEY_OPTIONS} min={1} columns={columns} face={(key) => PAD_KEYS[key]?.face} onChange={(next) => save(next, columns)} />
      <div className="t-row"><span id={id} className="t-row-label">{t("Keys in a row")}</span><Range value={columns} min={3} max={8} step={1} onChange={(next) => save(keys, next)} aria-labelledby={id} /></div>
      {own && <Button onClick={() => (scientific ? set("calculator.sciLayout", "full") : set("calculator.layout", "classic"))}><RotateCcw size={18} />{t("Back to the original keypad")}</Button>}
    </div>
  );
}
