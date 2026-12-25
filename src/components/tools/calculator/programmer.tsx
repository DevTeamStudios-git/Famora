"use client";

import * as React from "react";
import { useT } from "@/lib/i18n/client";
import { newKeypad, press as pressKey, programmerEngine, type Key } from "@/lib/tools/calculator/keypad";
import { PROGRAMMER_ROWS, type KeyTone } from "@/lib/tools/calculator/keys";
import { newLine, redo, rewriteLine, step, undo } from "@/lib/tools/calculator/line";
import { evaluateWord, groupDigits, rewrite, toBase, WORD_SIZES, wrap, type WordSize } from "@/lib/tools/calculator/programmer";
import { attempt } from "@/lib/tools/calculator/errors";
import type { Base } from "@/lib/tools/calculator/syntax";
import { typedWordKey } from "@/lib/tools/calculator/typing";
import { Segmented, Switch } from "@/components/tools/ui";
import type { KeyTaker } from "@/components/tools/calculator/calculator";
import { PadButton, usePadStyle } from "@/components/tools/calculator/keypad";
import { useCalculator, useKept } from "@/components/tools/calculator/state";

const BASES = [[16, "HEX", "Hexadecimal"], [10, "DEC", "Decimal"], [8, "OCT", "Octal"], [2, "BIN", "Binary"]] as const;
const SIZES = WORD_SIZES.map(([name, size]) => [String(size), name] as const);
type Pad = { face: string; label: string; tone: KeyTone; key: Key<bigint> | "undo" };
const wide = (op: "AND" | "OR" | "XOR" | "LSH" | "RSH" | "mod", label: string): Pad => ({ face: op === "mod" ? "MOD" : op, label, tone: "function", key: { type: "operator", op } });
const sign = (op: "+" | "-" | "*" | "/", face: string, label: string): Pad => ({ face, label, tone: "operator", key: { type: "operator", op } });
const PAD: Record<string, Pad> = {
  AND: wide("AND", "Bitwise and"), OR: wide("OR", "Bitwise or"), XOR: wide("XOR", "Bitwise exclusive or"),
  NOT: { face: "NOT", label: "Bitwise not", tone: "function", key: { type: "wrap", before: "NOT(" } },
  LSH: wide("LSH", "Shift left"), RSH: wide("RSH", "Shift right"), mod: wide("mod", "Remainder"),
  "/": sign("/", "÷", "Divided by"), "*": sign("*", "×", "Times"), "-": sign("-", "−", "Minus"), "+": sign("+", "+", "Plus"),
  clear: { face: "C", label: "Clear all", tone: "function", key: { type: "clear" } },
  clearEntry: { face: "CE", label: "Clear entry", tone: "function", key: { type: "clearEntry" } },
  backspace: { face: "⌫", label: "Backspace", tone: "function", key: { type: "backspace" } },
  open: { face: "(", label: "Opening parenthesis", tone: "function", key: { type: "open" } },
  close: { face: ")", label: "Closing parenthesis", tone: "function", key: { type: "close" } },
  undo: { face: "↶", label: "Undo", tone: "function", key: "undo" },
  sign: { face: "±", label: "Change sign", tone: "digit", key: { type: "sign" } },
  equals: { face: "=", label: "Equals", tone: "equals", key: { type: "equals" } },
};
for (const digit of "0123456789ABCDEF") PAD[digit] = { face: digit, label: digit, tone: "digit", key: { type: "digit", digit } };

export function Programmer({ takerRef }: { takerRef: React.RefObject<KeyTaker | null> }) {
  const t = useT();
  const look = usePadStyle();
  const { explain, record, copy, settings } = useCalculator();
  const [base, setBase] = useKept<Base>("programmer.base", () => 10);
  const [size, setSize] = useKept<WordSize>("programmer.size", () => 32);
  const [signed, setSigned] = useKept("programmer.signed", () => true);
  const word = { size, signed };
  const engine = programmerEngine(base, word);
  const [line, setLine] = useKept("programmer.line", () => newLine(newKeypad(engine)));
  const latest = React.useRef(line);
  const put = (next: typeof line) => { latest.current = next; setLine(next); };
  const input = React.useRef<HTMLInputElement>(null);
  const { now } = line;

  const press = (key: Key<bigint>) => {
    const before = latest.current;
    const next = pressKey(engine, before.now, key);
    put(step(before, next));
    if (key.type === "equals" && next.phase === "done" && before.now.phase === "edit" && next.value !== null)
      record(`${next.text}${base === 10 ? "" : ` (${BASES.find(([value]) => value === base)![1]})`}`, String(next.value), String(next.value), "programmer");
  };
  // The calculation keeps its value when the base or the size changes.
  const change = (next: { base?: Base; size?: WordSize; signed?: boolean }) => {
    const to = next.base ?? base;
    const target = { size: next.size ?? size, signed: next.signed ?? signed };
    const kept = latest.current;
    const text = attempt(() => rewrite(kept.now.text, base, to, target));
    const line = text.ok ? text.value : "";
    put(newLine({ ...kept.now, text: line, start: line.length, end: line.length, value: kept.now.value === null ? null : wrap(kept.now.value, target), ans: wrap(kept.now.ans, target) }));
    setBase(to);
    setSize(target.size);
    setSigned(target.signed);
  };

  const live = now.text.trim() ? attempt(() => evaluateWord(now.text, base, word)) : null;
  const value = now.phase === "done" && now.value !== null ? now.value : live?.ok ? live.value : BigInt(0);
  React.useEffect(() => {
    takerRef.current = (event, command) => {
      const act = command === "undo" ? () => put(undo(latest.current)) : command === "redo" ? () => put(redo(latest.current))
        : command === "copy" ? () => copy(toBase(value, base, word))
        : command === "clear" || command === "clearEntry" || command === "sign" ? () => press({ type: command }) : null;
      if (act) { event.preventDefault(); act(); return; }
      const target = event.target as HTMLElement;
      if (event.key === "Enter" && target.closest("a, button:not(.c-key)")) return;
      const key = typedWordKey(event.key);
      if (!key) {
        // Letters that mean nothing here must not land in the line.
        if (event.key.length === 1 && target === input.current) event.preventDefault();
        return;
      }
      event.preventDefault();
      press(key);
    };
    return () => { takerRef.current = null; };
  });
  React.useEffect(() => { if (window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true }); }, []);
  React.useLayoutEffect(() => {
    if (document.activeElement === input.current) input.current?.setSelectionRange(now.start, now.end);
  }, [now]);

  const show = (to: Base) => (settings["calculator.grouping"] ? groupDigits(toBase(value, to, word), to, "\u202F") : toBase(value, to, word)).replace("-", "−");
  return (
    <div className="c-stack">
      <div className="c-display" data-phase={now.phase} style={{ textAlign: settings["calculator.align"] }}>
        <input
          ref={input} className="c-line t-num" type="text" inputMode="none" autoComplete="off" spellCheck={false} aria-label={t("Calculation")} aria-invalid={now.phase === "error"}
          placeholder="0" value={now.text}
          onChange={(event) => put(rewriteLine(latest.current, event.target.value.toUpperCase().replace(/\bMOD\b/g, "mod"), event.target.selectionStart ?? 0, event.target.selectionEnd ?? 0))}
          onFocus={(event) => event.currentTarget.setSelectionRange(now.start, now.end)}
          onSelect={(event) => { const field = event.currentTarget; if (field.value === now.text) put(rewriteLine(latest.current, now.text, field.selectionStart ?? 0, field.selectionEnd ?? 0)); }}
        />
        <div role="status">{now.phase === "error" && now.error && <p className="c-error">{explain(now.error)}</p>}</div>
        <div className="c-bases" role="radiogroup" aria-label={t("Number base")}>
          {BASES.map(([to, short, name]) => (
            <label key={to} className="c-base">
              <input type="radio" name="base" checked={base === to} onChange={() => change({ base: to })} aria-label={`${t(name)}: ${show(to)}`} />
              <b>{short}</b>
              <span className="t-num" data-base={to}>{show(to)}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="t-actions">
        <Segmented label={t("Word size")} value={String(size)} options={SIZES} onChange={(next) => change({ size: Number(next) as WordSize })} />
        <label className="t-actions"><Switch checked={signed} onChange={(next) => change({ signed: next })} aria-label={t("Negative numbers")} /><span aria-hidden>{t("Negative numbers")}</span></label>
      </div>
      <div className="c-pads" {...look}>
        <div className="c-pad" role="group" aria-label={t("Keypad")} style={{ gridTemplateColumns: `repeat(${PROGRAMMER_ROWS.columns}, minmax(0, 1fr))` }}>
          {PROGRAMMER_ROWS.keys.map((id) => {
            const { face, label, tone, key } = PAD[id];
            const missing = typeof key === "object" && key.type === "digit" && !engine.isDigit(key.digit);
            return <PadButton key={id} face={face} label={t(label)} tone={tone} strong={id === "equals"} disabled={missing || (key === "undo" && !line.past.length)} onPress={() => (key === "undo" ? put(undo(latest.current)) : press(key))} />;
          })}
        </div>
      </div>
    </div>
  );
}
