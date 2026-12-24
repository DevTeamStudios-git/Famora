"use client";

import { useState } from "react";

import { NewGameButton } from "@/components/games/table/new-game";
import type { TableControls } from "@/components/games/table/use-table";
import { Switch } from "@/components/ui/switch";
import { GOAL_POINTS, HOUSE_RULES, TIMERS, UNO_DEFAULTS, readUnoSettings, type UnoSettings } from "@/lib/games/uno";
import { useT } from "@/lib/i18n/client";
import { updateTableSettings } from "@/server/actions/game-tables";

const ROW = "flex min-h-14 items-center justify-between gap-4 py-1.5 text-[15px]";
const SELECT = "h-12 min-w-0 rounded-xl border border-input bg-card px-3";

function useTexts() {
  const t = useT();
  return {
    goal: (goal: UnoSettings["goal"]) => (goal === "ROUND" ? t("One round") : t("First to {points} points", { points: GOAL_POINTS })),
    timer: (seconds: number) => (seconds ? t("{count} seconds", { count: seconds }) : t("No limit")),
  };
}

function Fields({ value, disabled, onChange }: { value: UnoSettings; disabled: boolean; onChange: (value: UnoSettings) => void }) {
  const t = useT();
  const texts = useTexts();
  return (
    <div className="divide-y divide-border rounded-2xl border border-border bg-card px-4">
      <label className={ROW}>
        {t("Play")}
        <select className={SELECT} value={value.goal} disabled={disabled} onChange={(event) => onChange({ ...value, goal: event.target.value as UnoSettings["goal"] })}>
          {(["ROUND", "POINTS"] as const).map((goal) => <option key={goal} value={goal}>{texts.goal(goal)}</option>)}
        </select>
      </label>
      <label className={ROW}>
        {t("Time per turn")}
        <select className={SELECT} value={value.timer} disabled={disabled} onChange={(event) => onChange({ ...value, timer: Number(event.target.value) as UnoSettings["timer"] })}>
          {TIMERS.map((seconds) => <option key={seconds} value={seconds}>{texts.timer(seconds)}</option>)}
        </select>
      </label>
      {HOUSE_RULES.map(({ key, title, detail }) => (
        <label key={key} className={ROW}>
          <span>
            {t(title)}
            <span className="block text-[13px] text-muted-foreground">{t(detail)}</span>
          </span>
          <Switch checked={value[key]} disabled={disabled} onCheckedChange={(on) => onChange({ ...value, [key]: on })} />
        </label>
      ))}
    </div>
  );
}

/** In the lobby: the host changes the options, everyone else reads them. */
export function UnoOptions({ table }: { table: TableControls }) {
  const t = useT();
  const texts = useTexts();
  const { view, act, busy } = table;
  const settings = readUnoSettings(view.settings);
  if (view.isHost)
    return (
      <Fields
        value={settings}
        disabled={busy}
        onChange={(next) => void act(() => updateTableSettings({ tableId: view.tableId, settings: next }))}
      />
    );
  const rules = HOUSE_RULES.filter(({ key }) => settings[key]);
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-4 text-[15px]">
      <p>{texts.goal(settings.goal)}</p>
      <p>{t("Time per turn")}: {texts.timer(settings.timer)}</p>
      {rules.length ? (
        <ul className="space-y-2 border-t border-border pt-2">
          {rules.map(({ key, title, detail }) => (
            <li key={key}>
              {t(title)}
              <span className="block text-[13px] text-muted-foreground">{t(detail)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{t("Classic rules")}</p>
      )}
    </div>
  );
}

export function NewUnoGame() {
  const [settings, setSettings] = useState(UNO_DEFAULTS);
  return (
    <NewGameButton game="UNO" settings={settings}>
      {(busy) => <Fields value={settings} disabled={busy} onChange={setSettings} />}
    </NewGameButton>
  );
}
