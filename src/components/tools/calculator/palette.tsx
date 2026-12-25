"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import type { Key } from "@/lib/tools/calculator/keypad";
import { PAD_KEYS } from "@/lib/tools/calculator/keys";
import { CALCULATOR_SETTINGS, MODES } from "@/lib/tools/calculator/settings";
import { TOOL_SETTINGS_PATH } from "@/lib/tools/catalog";
import { useCalculator, useStart } from "@/components/tools/calculator/state";

type Item = { id: string; name: string; hint?: string; combo?: string; act: () => void };
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Everything the calculator can do, found by typing. */
export function Palette() {
  const t = useT();
  const router = useRouter();
  const { mode, modes, setMode, setPanel, press, run, definitions, settings, set, floating, setFloating } = useCalculator();
  const [query, setQuery] = React.useState("");
  const [at, setAt] = React.useState(0);
  const list = React.useId();
  const start = useStart<HTMLInputElement>();
  const combo = (name: string) => (settings as Record<string, unknown>)[`calculator.key.${name}`] as string | undefined;
  // The keys work on the line of the standard and scientific calculators.
  const typed = (act: () => void) => () => {
    if (mode !== "standard" && mode !== "scientific") setMode(modes.includes("scientific") ? "scientific" : "standard");
    act();
  };
  const items: Item[] = [
    ...MODES.filter(([id]) => modes.includes(id)).map(([id, name]) => ({ id: `mode-${id}`, name: t(name), hint: t("Mode"), combo: combo(id), act: () => setMode(id) })),
    { id: "history", name: t("Show history"), combo: combo("history"), act: () => setPanel("history") },
    { id: "names", name: t("Variables and functions"), combo: combo("names"), act: () => setPanel("names") },
    { id: "window", name: t("Floating window"), combo: combo("window"), act: () => setFloating(!floating) },
    { id: "keys", name: t("Arrange the keys"), act: () => setPanel("keys") },
    { id: "private", name: t("Private mode"), hint: settings["calculator.incognito"] ? t("On") : t("Off"), act: () => set("calculator.incognito", !settings["calculator.incognito"]) },
    { id: "settings", name: t("Tool settings"), act: () => router.push(TOOL_SETTINGS_PATH) },
    ...Object.entries(PAD_KEYS).filter(([id, key]) => !/^\d$/.test(id) && id !== "eq" && key.command !== "second" && key.command !== "hyp").map(([id, key]) => ({
      id: `key-${id}`, name: t(key.label), hint: key.face, act: typed(() => (key.command ? run(key.command) : press(key.press as Key))),
    })),
    ...definitions.map((item) => ({ id: `name-${item.name}`, name: item.name, hint: item.type === "function" ? t("Function") : t("Variable"), act: typed(() => press(item.type === "function" ? { type: "wrap", before: `${item.name}(` } : { type: "name", text: item.name })) })),
  ];
  const words = fold(query).split(/\s+/).filter(Boolean);
  const label = (id: string) => (CALCULATOR_SETTINGS as Record<string, { words?: string }>)[id]?.words ?? "";
  const found = items.filter((item) => { const text = fold(`${item.name} ${item.hint ?? ""} ${item.id} ${label(`calculator.key.${item.id}`)}`); return words.every((word) => text.includes(word)); });
  const chosen = Math.min(at, Math.max(0, found.length - 1));
  const go = (item: Item | undefined) => {
    if (!item) return;
    setPanel(null);
    item.act();
  };
  React.useEffect(() => { document.getElementById(`${list}-${chosen}`)?.scrollIntoView({ block: "nearest" }); }, [list, chosen]);
  return (
    <div className="t-group">
      <div className="t-search" style={{ maxWidth: "none" }}><Search size={18} aria-hidden />
        <input
          className="t-field" type="text" ref={start} role="combobox" aria-expanded aria-controls={list} aria-activedescendant={found.length ? `${list}-${chosen}` : undefined} aria-label={t("Find a command")} placeholder={t("Square root, history, units…")}
          value={query} onChange={(event) => { setQuery(event.target.value); setAt(0); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setAt((chosen + (event.key === "ArrowDown" ? 1 : found.length - 1)) % Math.max(1, found.length)); }
            if (event.key === "Enter") { event.preventDefault(); go(found[chosen]); }
          }}
        />
      </div>
      <ul className="c-commands" role="listbox" id={list} aria-label={t("Commands")}>
        {found.map((item, index) => (
          <li key={item.id} id={`${list}-${index}`} role="option" aria-selected={index === chosen} onClick={() => go(item)} onPointerMove={() => setAt(index)}>
            <span>{item.name}</span>{item.hint && <span className="t-muted">{item.hint}</span>}{item.combo && <kbd>{item.combo}</kbd>}
          </li>
        ))}
      </ul>
      <p role="status" className={found.length ? "sr-only" : "t-muted"}>{found.length ? "" : t("Nothing found.")}</p>
    </div>
  );
}
