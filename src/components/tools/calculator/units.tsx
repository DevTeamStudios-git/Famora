"use client";

import * as React from "react";
import { ArrowDownUp, Copy } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { attempt } from "@/lib/tools/calculator/errors";
import { evaluate } from "@/lib/tools/calculator/evaluate";
import { formatNumber } from "@/lib/tools/calculator/format";
import { cleanPaste } from "@/lib/tools/calculator/input";
import { isZero } from "@/lib/tools/calculator/number";
import { conversionFormula, convert, UNIT_CATEGORIES } from "@/lib/tools/calculator/units";
import { Button } from "@/components/tools/ui";
import { useCalculator, useKept } from "@/components/tools/calculator/state";

export function Units() {
  const t = useT();
  const { decimal, show, explain, scope, copy, settings } = useCalculator();
  const [categoryId, setCategory] = useKept("units.category", () => "length");
  const category = UNIT_CATEGORIES.find(({ id }) => id === categoryId)!;
  const [pair, setPair] = useKept<[string, string]>("units.pair", () => ["cm", "in"]);
  // What was typed and on which side; the other side follows.
  const [typed, setTyped] = useKept<{ side: 0 | 1; text: string }>("units.typed", () => ({ side: 0, text: "1" }));
  const units = pair.map((id, index) => category.units.find((unit) => unit.id === id) ?? category.units[index]);
  const input = attempt(() => evaluate(cleanPaste(typed.text, decimal), scope));
  const other = input.ok ? attempt(() => convert(input.value, units[typed.side], units[1 - typed.side])) : input;
  const problem = typed.text.trim() && !other.ok ? explain(other.error) : null;
  const plain = other.ok ? formatNumber(other.value, { decimal, decimals: settings["calculator.decimals"] === 15 ? undefined : settings["calculator.decimals"], rounding: settings["calculator.rounding"] }).text : "";
  const texts = typed.side === 0 ? [typed.text, plain] : [plain, typed.text];

  const { factor, offset } = conversionFormula(units[0], units[1]);
  const [from, to] = units.map((unit) => unit.symbol);
  const shift = show(offset).text;
  const formula = isZero(offset)
    ? `1 ${from} = ${show(factor).text} ${to}`
    : `${to} = ${from} × ${show(factor).text} ${shift.startsWith("−") ? `− ${shift.slice(1)}` : `+ ${shift}`}`;

  const side = (index: 0 | 1) => (
    <div className="c-unit">
      <div className="c-field">
        <select className="t-field" aria-label={index ? t("To") : t("From")} value={units[index].id} onChange={(event) => setPair(index ? [units[0].id, event.target.value] : [event.target.value, units[1].id])}>
          {category.units.map((unit) => <option key={unit.id} value={unit.id}>{t(unit.name)} ({unit.symbol})</option>)}
        </select>
      </div>
      <input className="t-field c-amount t-num" type="text" inputMode="decimal" autoComplete="off" value={texts[index]} aria-label={`${index ? t("To") : t("From")}: ${t(units[index].name)}`} aria-invalid={index === typed.side && problem ? true : undefined}
        onChange={(event) => setTyped({ side: index, text: event.target.value })} onFocus={(event) => event.target.select()} />
    </div>
  );
  return (
    <div className="c-stack">
      <div className="c-chips" role="group" aria-label={t("What to convert")}>
        {UNIT_CATEGORIES.map(({ id, name, units: list }) => (
          <Button key={id} look={id === category.id ? "primary" : "plain"} aria-pressed={id === category.id} onClick={() => { setCategory(id); setPair([list[0].id, list[1].id]); setTyped({ side: 0, text: "1" }); }}>{t(name)}</Button>
        ))}
      </div>
      <div className="t-card t-group">
        {side(0)}
        <div className="t-actions" style={{ justifyContent: "center" }}>
          <Button onClick={() => { setPair([units[1].id, units[0].id]); setTyped({ side: typed.side, text: typed.text }); }}><ArrowDownUp size={18} />{t("Swap")}</Button>
          <Button disabled={!other.ok} onClick={() => copy(plain)}><Copy size={18} />{t("Copy result")}</Button>
        </div>
        {side(1)}
      </div>
      <div className="t-card" role="status">{problem ? <p className="c-error">{problem}</p> : <p className="t-num t-swap" key={formula}>{formula}</p>}</div>
    </div>
  );
}
