"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { attempt } from "@/lib/tools/calculator/errors";
import { calculate } from "@/lib/tools/calculator/evaluate";
import { readExpression } from "@/lib/tools/calculator/input";
import { addTo, forget, takeFrom } from "@/lib/tools/calculator/memory";
import { Button, IconButton } from "@/components/tools/ui";
import { useCalculator, useStart } from "@/components/tools/calculator/state";

export function MemoryPanel() {
  const t = useT();
  const { memory, setMemory, show, press, line, preview, setPanel } = useCalculator();
  const now = line.phase === "done" ? line.value : preview;
  if (!memory.length) return <p className="t-muted">{t("Nothing in memory. MS stores what the display shows.")}</p>;
  return (
    <ul className="c-entries">
      {memory.map((value, index) => (
        <li key={index}>
          <button type="button" className="c-entry" onClick={() => { press({ type: "recall", value }); setPanel(null); }}><span className="c-entry-result t-num">{show(value).text}</span></button>
          <div className="c-entry-actions">
            <Button look="ghost" disabled={!now} aria-label={t("Add to memory")} onClick={() => now && setMemory(addTo(memory, now, index))}>M+</Button>
            <Button look="ghost" disabled={!now} aria-label={t("Subtract from memory")} onClick={() => now && setMemory(takeFrom(memory, now, index))}>M−</Button>
            <IconButton look="ghost" label={t("Delete")} onClick={() => setMemory(forget(memory, index))}><Trash2 size={16} /></IconButton>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function NamesPanel() {
  const t = useT();
  const { definitions, define, removeDefinition, press, scope, decimal, show, showText, explain, setPanel, line } = useCalculator();
  const start = useStart<HTMLInputElement>();
  const [text, setText] = React.useState("");
  const [problem, setProblem] = React.useState<string | null>(null);
  const add = (event: React.FormEvent) => {
    event.preventDefault();
    const outcome = attempt(() => calculate(readExpression(text, decimal), { ...scope, ans: line.ans }));
    if (!outcome.ok) return setProblem(explain(outcome.error));
    if (outcome.value.type === "value") return setProblem(t("Start with a name, like a = 5."));
    define(outcome.value);
    setText("");
    setProblem(null);
  };
  return (
    <div className="t-group">
      <p className="t-muted">{t("Give a number or a formula a name and use it in any calculation. “ans” is always the last answer.")}</p>
      <form className="c-with" onSubmit={add}>
        <input className="t-field" ref={start} value={text} placeholder={showText("tva(x) = x*1.2")} aria-label={t("New name")} aria-invalid={problem !== null} autoCapitalize="off" autoComplete="off" spellCheck={false} onChange={(event) => { setText(event.target.value); setProblem(null); }} />
        <Button type="submit" look="primary"><Plus size={18} />{t("Add")}</Button>
      </form>
      <p role="status" className={problem ? "c-error" : "sr-only"}>{problem ?? ""}</p>
      <ul className="c-entries">
        {definitions.map((item) => (
          <li key={item.id}>
            <button type="button" className="c-entry" title={t("Use it")} onClick={() => { press(item.type === "function" ? { type: "wrap", before: `${item.name}(` } : { type: "name", text: item.name }); setPanel(null); }}>
              <b>{item.type === "function" ? `${item.name}(${item.params.join(decimal === "," ? "; " : ", ")})` : item.name}</b>
              <span className="t-muted t-num">= {item.type === "function" ? showText(item.text) : show(item.value).text}</span>
            </button>
            <div className="c-entry-actions">
              <Button look="ghost" onClick={() => setText(item.type === "function" ? showText(`${item.name}(${item.params.join(",")}) = ${item.text}`) : `${item.name} = `)}>{t("Change")}</Button>
              <IconButton look="ghost" label={t("Delete {name}", { name: item.name })} onClick={() => removeDefinition(item.id)}><Trash2 size={16} /></IconButton>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
