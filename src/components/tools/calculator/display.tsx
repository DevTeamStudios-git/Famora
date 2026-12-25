"use client";

import * as React from "react";
import { Command as CommandIcon, Copy, Keyboard, Redo2, Undo2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { cleanPaste, readExpression } from "@/lib/tools/calculator/input";
import { IconButton } from "@/components/tools/ui";
import { SevenSegment } from "@/components/tools/calculator/segment";
import { useCalculator } from "@/components/tools/calculator/state";

export const ENTRY_DRAG = "application/x-famora-calculation";

/** The big number. It shrinks to fit before it scrolls. */
export function Result({ text, muted, rounded, label }: { text: string; muted?: boolean; rounded?: boolean; label?: string }) {
  const t = useT();
  const { settings } = useCalculator();
  const segments = settings["calculator.displayFont"] === "segment";
  return (
    <div className="c-result t-num" data-muted={muted ? "" : undefined} style={{ "--len": Math.max(6, text.length + (rounded ? 1.6 : 0)) } as React.CSSProperties} tabIndex={text.length > 40 ? 0 : undefined} role="group" aria-label={label}>
      {rounded && <span className="c-about" title={t("Rounded to fit")} aria-label={t("Rounded")}>≈</span>}
      {segments && text ? <><SevenSegment text={text} /><span className="sr-only">{text}</span></> : <span>{text || "\u00A0"}</span>}
    </div>
  );
}

/** The expression line and, below it, what it comes to. */
export function Display({ inputRef, small }: { inputRef?: React.RefObject<HTMLInputElement | null>; small?: boolean }) {
  const t = useT();
  const { setPanel, line, press, rewrite, run, canUndo, canRedo, preview, show, showText, explain, decimal, settings, entries, takeEntry } = useCalculator();
  const own = React.useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;
  const [keyboard, setKeyboard] = React.useState(false);
  const [over, setOver] = React.useState(false);

  React.useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    if (field.ownerDocument.activeElement === field && (field.selectionStart !== line.start || field.selectionEnd !== line.end)) field.setSelectionRange(line.start, line.end);
    if (line.end === line.text.length) field.scrollLeft = field.scrollWidth;
  }, [input, line]);

  const done = line.phase === "done" && line.value;
  const shown = done ? show(line.value!) : preview && settings["calculator.preview"] ? show(preview) : null;
  const drop = (event: React.DragEvent) => {
    const id = event.dataTransfer.getData(ENTRY_DRAG);
    const entry = entries?.find((item) => item.id === id);
    const text = event.dataTransfer.getData("text/plain");
    if (!entry && !text) return;
    event.preventDefault();
    setOver(false);
    if (entry) takeEntry(entry, "result");
    else press({ type: "paste", text: cleanPaste(text, decimal) });
  };

  return (
    <div
      className="c-display" data-phase={line.phase} data-font={settings["calculator.displayFont"]} data-over={over ? "" : undefined}
      style={{ "--c-size": settings["calculator.displaySize"] / 100, textAlign: settings["calculator.align"] } as React.CSSProperties}
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <input
        ref={input}
        className="c-line t-num"
        type="text"
        // Phones keep their keyboard away; the button beside the line brings it.
        inputMode={keyboard ? "text" : "none"}
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
        aria-label={t("Calculation")}
        aria-invalid={line.phase === "error"}
        value={showText(line.text)}
        placeholder="0"
        onChange={(event) => {
          const { value, selectionStart, selectionEnd } = event.target;
          rewrite(readExpression(value, decimal), selectionStart ?? value.length, selectionEnd ?? value.length);
        }}
        // The browser would start at the front; the line remembers where the cursor was.
        onFocus={(event) => event.currentTarget.setSelectionRange(line.start, line.end)}
        onSelect={(event) => {
          const { selectionStart, selectionEnd } = event.currentTarget;
          if (selectionStart !== null && selectionEnd !== null && event.currentTarget.value.length === line.text.length) rewrite(line.text, selectionStart, selectionEnd);
        }}
        onPaste={(event) => {
          event.preventDefault();
          press({ type: "paste", text: cleanPaste(event.clipboardData.getData("text/plain"), decimal) });
        }}
      />
      <div role="status" aria-live={done || line.phase === "error" ? "polite" : "off"} className="c-answer">
        {line.phase === "error" && line.error
          ? <p className="c-error" key={line.text}>{explain(line.error)}</p>
          : <div key={line.phase === "done" ? line.text : "live"} className={line.phase === "done" ? "c-land" : undefined}><Result text={shown?.text ?? ""} rounded={shown?.rounded} muted={!done} label={t("Result")} /></div>}
      </div>
      {!small && (
        <div className="c-tools" onMouseDown={(event) => event.preventDefault()}>
          <IconButton look="ghost" label={t("Undo")} disabled={!canUndo} onClick={() => run("undo")}><Undo2 size={18} /></IconButton>
          <IconButton look="ghost" label={t("Redo")} disabled={!canRedo} onClick={() => run("redo")}><Redo2 size={18} /></IconButton>
          <span style={{ flex: 1 }} />
          <IconButton look="ghost" className="c-narrow" label={t("Find a command")} onClick={() => setPanel("palette")}><CommandIcon size={18} /></IconButton>
          <IconButton look="ghost" className="c-touch" label={t("Type with the keyboard")} aria-pressed={keyboard} onClick={() => { setKeyboard(!keyboard); window.setTimeout(() => { input.current?.blur(); input.current?.focus(); }, 0); }}><Keyboard size={18} /></IconButton>
          <IconButton look="ghost" label={t("Copy result")} disabled={!done && !preview} onClick={() => run("copy")}><Copy size={18} /></IconButton>
        </div>
      )}
    </div>
  );
}
