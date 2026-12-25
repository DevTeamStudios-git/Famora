"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Command as CommandIcon, History, PictureInPicture2, Variable } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import type { Num } from "@/lib/tools/calculator/number";
import { MODES, type CalculatorSettings } from "@/lib/tools/calculator/settings";
import { typedKey } from "@/lib/tools/calculator/typing";
import { comboOf } from "@/lib/tools/settings";
import { keepPageOffline } from "@/components/tools/offline";
import { ToolSurface } from "@/components/tools/surface";
import { IconButton, Segmented, ToolDialog } from "@/components/tools/ui";
import { Display } from "@/components/tools/calculator/display";
import { Keypad, usePad } from "@/components/tools/calculator/keypad";
import { CalculatorProvider, useCalculator } from "@/components/tools/calculator/state";
import "./calculator.css";

const load = {
  graph: () => import("@/components/tools/calculator/graph"),
  programmer: () => import("@/components/tools/calculator/programmer"),
  dates: () => import("@/components/tools/calculator/dates"),
  units: () => import("@/components/tools/calculator/units"),
  history: () => import("@/components/tools/calculator/history"),
  names: () => import("@/components/tools/calculator/names"),
  palette: () => import("@/components/tools/calculator/palette"),
  keys: () => import("@/components/tools/calculator/key-editor"),
  floating: () => import("@/components/tools/calculator/floating"),
};
const Waiting = () => <div className="c-wait" aria-busy="true" />;
const Graph = dynamic(() => load.graph().then((m) => m.Graph), { loading: Waiting });
const Programmer = dynamic(() => load.programmer().then((m) => m.Programmer), { loading: Waiting });
const Dates = dynamic(() => load.dates().then((m) => m.Dates), { loading: Waiting });
const Units = dynamic(() => load.units().then((m) => m.Units), { loading: Waiting });
const HistoryPanel = dynamic(() => load.history().then((m) => m.HistoryPanel), { loading: Waiting });
const MemoryPanel = dynamic(() => load.names().then((m) => m.MemoryPanel), { loading: Waiting });
const NamesPanel = dynamic(() => load.names().then((m) => m.NamesPanel), { loading: Waiting });
const Palette = dynamic(() => load.palette().then((m) => m.Palette), { loading: Waiting });
const KeyEditor = dynamic(() => load.keys().then((m) => m.KeyEditor), { loading: Waiting });
const Floating = dynamic(() => load.floating().then((m) => m.Floating));

export function Calculator() {
  return <CalculatorProvider><Shell /></CalculatorProvider>;
}

/** Where keys go when a mode has a line of its own. `command` is the shortcut that was pressed, if any. */
export type KeyTaker = (event: KeyboardEvent, command?: string) => void;

function Shell() {
  const t = useT();
  const { mode, modes, setMode, panel, setPanel, floating, setFloating, settings } = useCalculator();
  const input = React.useRef<HTMLInputElement>(null);
  const takerRef = React.useRef<KeyTaker | null>(null);
  const [wide, setWide] = React.useState(false);
  const app = React.useRef<HTMLDivElement>(null);

  // The parts that come later are fetched once while idle, or they would be missing offline.
  React.useEffect(() => {
    let end: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      void Promise.allSettled(Object.values(load).map((part) => part())).then(() => { end = keepPageOffline(); });
    }, 600);
    return () => { window.clearTimeout(timer); end?.(); };
  }, []);
  React.useEffect(() => {
    if (!app.current) return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 900));
    observer.observe(app.current);
    return () => observer.disconnect();
  }, []);
  useAwake(settings["calculator.awake"]);

  const typing = mode === "standard" || mode === "scientific";
  const onKey = useKeys(input, typing, takerRef);
  React.useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  });
  React.useEffect(() => {
    if (typing && window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, [typing, mode]);

  const options = modes.map((key) => [key, t(MODES.find(([name]) => name === key)![1])] as const);
  const history = panel === "history";
  return (
    <ToolSurface
      title={t("Calculator")}
      actions={
        <>
          <IconButton look="ghost" className="c-wide" label={t("Find a command")} onClick={() => setPanel("palette")}><CommandIcon size={20} /></IconButton>
          <IconButton look="ghost" className="c-wide" label={t("Variables and functions")} onClick={() => setPanel("names")}><Variable size={20} /></IconButton>
          <IconButton look="ghost" className="c-wide" label={t("Floating window")} aria-pressed={floating} onClick={() => setFloating(!floating)}><PictureInPicture2 size={20} /></IconButton>
          <IconButton look="ghost" label={t("History")} aria-pressed={history} onClick={() => setPanel(history ? null : "history")}><History size={20} /></IconButton>
        </>
      }
    >
      <div ref={app} className="c-app" data-mode={mode} data-side={wide && history ? "" : undefined}>
        <div className="c-column">
          <ModeTabs options={options} value={mode} onChange={setMode} />
          <div className="c-mode t-in" key={mode}>
            {typing && <Standard inputRef={input} kind={mode} />}
            {mode === "graph" && <Graph />}
            {mode === "programmer" && <Programmer takerRef={takerRef} />}
            {mode === "date" && <Dates />}
            {mode === "units" && <Units />}
          </div>
        </div>
        {wide && history && <aside className="c-side t-in" aria-label={t("History")}><h2>{t("History")}</h2><HistoryPanel /></aside>}
      </div>
      <ToolDialog title={t("History")} open={!wide && history} onClose={() => setPanel(null)}><HistoryPanel /></ToolDialog>
      <ToolDialog title={t("Calculator memory")} open={panel === "memory"} onClose={() => setPanel(null)}><MemoryPanel /></ToolDialog>
      <ToolDialog title={t("Variables and functions")} open={panel === "names"} onClose={() => setPanel(null)}><NamesPanel /></ToolDialog>
      <ToolDialog title={t("Find a command")} open={panel === "palette"} onClose={() => setPanel(null)}><Palette /></ToolDialog>
      <ToolDialog title={t("Arrange the keys")} open={panel === "keys"} onClose={() => setPanel(null)}><KeyEditor /></ToolDialog>
      {floating && <Floating onKey={onKey} />}
    </ToolSurface>
  );
}

function Standard({ inputRef, kind }: { inputRef: React.RefObject<HTMLInputElement | null>; kind: "standard" | "scientific" }) {
  const pad = usePad(kind);
  return <><Display inputRef={inputRef} /><Keypad pad={pad} /></>;
}

function ModeTabs<T extends string>({ options, value, onChange }: { options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void }) {
  const t = useT();
  const row = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>("label:has(:checked)");
    if (chosen && row.current) row.current.scrollTo({ left: chosen.offsetLeft - (row.current.clientWidth - chosen.offsetWidth) / 2 });
  }, [value]);
  if (options.length < 2) return null;
  return <div ref={row} className="c-tabs"><Segmented label={t("Mode")} value={value} options={options} onChange={onChange} /></div>;
}

/** Shortcuts everywhere, and typing on the line of the open mode. */
function useKeys(input: React.RefObject<HTMLInputElement | null>, typing: boolean, takerRef: React.RefObject<KeyTaker | null>) {
  const { settings, line, press, rewrite, run, decimal, setMode, setPanel, panel, floating, setFloating } = useCalculator();
  return (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const target = event.target as HTMLElement;
    const page = target.ownerDocument;
    // In another window `instanceof` would be about another HTMLElement.
    const field = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable;
    const onLine = target.classList.contains("c-line");
    const choice = target.tagName === "INPUT" && /^(radio|range|checkbox|color)$/.test((target as HTMLInputElement).type);
    if (page.querySelector("[role=dialog]")) return;

    const combo = comboOf(event);
    const name = combo && (Object.keys(settings) as (keyof CalculatorSettings)[]).find((key) => key.startsWith("calculator.key.") && settings[key] === combo)?.slice("calculator.key.".length);
    // A plain letter or arrow as a shortcut must not get in the way of typing.
    if (name && (event.ctrlKey || event.metaKey || event.altKey || event.key.length > 1 || !field)) {
      if (field && !onLine && !choice && !(event.altKey || name === "palette")) return;
      const go: Record<string, () => void> = {
        palette: () => setPanel("palette"), history: () => setPanel(panel === "history" ? null : "history"), names: () => setPanel("names"),
        window: () => setFloating(!floating), undo: () => run("undo"), redo: () => run("redo"), copy: () => run("copy"),
        clear: () => press({ type: "clear" }), clearEntry: () => press({ type: "clearEntry" }), sign: () => press({ type: "sign" }),
        memoryStore: () => run("memoryStore"), memoryRecall: () => run("memoryRecall"), memoryAdd: () => run("memoryAdd"), memorySubtract: () => run("memorySubtract"), memoryClear: () => run("memoryClear"),
        standard: () => setMode("standard"), scientific: () => setMode("scientific"), graph: () => setMode("graph"), programmer: () => setMode("programmer"), date: () => setMode("date"), units: () => setMode("units"),
      };
      const own = ["undo", "redo", "clear", "clearEntry", "sign", "copy"].includes(name);
      if (own && !typing && !target.closest(".c-float")) { takerRef.current?.(event, name); return; }
      event.preventDefault();
      go[name]?.();
      return;
    }
    if (field && !onLine && !choice) return;
    const altGraph = event.getModifierState("AltGraph");
    if ((event.ctrlKey || event.metaKey || event.altKey) && !altGraph) return;
    if (!typing && !target.closest(".c-float") && !floatingWindow(page)) { takerRef.current?.(event); return; }
    // On another control these keys belong to that control; on a key of the pad, Enter is "equals".
    if (event.key === "Enter" && target.closest("a, button:not(.c-key), summary")) return;
    if (choice && /^(Arrow|Home|End| )/.test(event.key)) return;

    const start = line.phase === "edit" ? line.start : 0;
    const key = typedKey<Num>(event.key, line.phase === "edit" ? line.text.slice(0, start) : "", decimal);
    if (key) {
      event.preventDefault();
      press(key);
      // After a click on a button, typing goes on in the line, so that Enter calculates and does not press that button.
      if (!onLine && !target.classList.contains("c-key") && page === input.current?.ownerDocument) input.current.focus({ preventScroll: true });
      return;
    }
    if (onLine) return;
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (move && !target.closest("[role=radiogroup], .c-side")) { event.preventDefault(); run(move < 0 ? "left" : "right"); }
    if (event.key === "Delete" && line.phase === "edit") {
      event.preventDefault();
      const end = line.end > line.start ? line.end : line.end + 1;
      rewrite(line.text.slice(0, line.start) + line.text.slice(end), line.start, line.start);
    }
    // Only for keys that move in the line: Tab and the space bar need the focus where it is.
    if (/^(Arrow(Left|Right)|Home|End|Delete)$/.test(event.key) && !target.closest("[role=radiogroup], .c-side")) input.current?.focus({ preventScroll: true });
  };
}
const floatingWindow = (page: Document) => page.body.classList.contains("c-window");

function useAwake(on: boolean) {
  React.useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let ended = false;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (ended) void next.release();
        else lock = next;
      } catch {
        // Low battery, or not allowed: the calculator works the same.
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => { ended = true; document.removeEventListener("visibilitychange", ask); void lock?.release().catch(() => {}); };
  }, [on]);
}

