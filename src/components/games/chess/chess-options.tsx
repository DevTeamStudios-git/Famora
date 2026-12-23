"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import type { TableControls } from "@/components/games/table/use-table";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { CHESS_DEFAULTS, TIME_CONTROLS, readChessSettings, timeLabel, type ChessSettings, type ColorChoice, type TimeKey } from "@/lib/games/chess";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { createTable, updateTableSettings } from "@/server/actions/game-tables";

function useColorNames(): Record<ColorChoice, string> {
  const t = useT();
  return { RANDOM: t("Random"), WHITE: t("White"), BLACK: t("Black") };
}

function Fields({ value, disabled, onChange }: { value: ChessSettings; disabled: boolean; onChange: (value: ChessSettings) => void }) {
  const t = useT();
  const colors = useColorNames();
  return (
    <div className="divide-y divide-border rounded-2xl border border-border bg-card px-4">
      <fieldset className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1" disabled={disabled}>
        <legend className="float-left text-[15px]">{t("You play")}</legend>
        <div className="flex gap-1">
          {(["RANDOM", "WHITE", "BLACK"] as const).map((color) => (
            <label
              key={color}
              className={cn(
                "flex h-12 cursor-pointer items-center rounded-xl border px-3.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                value.color === color ? "border-[var(--play-teal)] bg-[var(--play-teal-soft)] font-medium" : "border-transparent hover:bg-muted",
              )}
            >
              <input
                type="radio"
                name="chess-color"
                className="sr-only"
                checked={value.color === color}
                onChange={() => onChange({ ...value, color })}
              />
              {colors[color]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex min-h-14 items-center justify-between gap-4 text-[15px]">
        {t("Time")}
        <select
          value={value.time}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, time: event.target.value as TimeKey })}
          className="h-12 min-w-0 rounded-xl border border-input bg-card px-3"
        >
          {TIME_CONTROLS.map(({ key }) => (
            <option key={key} value={key}>{timeLabel(key, t)}</option>
          ))}
        </select>
      </label>
      <label className="flex min-h-14 items-center justify-between gap-4 text-[15px]">
        <span>
          {t("Takebacks")}
          <span className="block text-[13px] text-muted-foreground">{t("The other player must agree.")}</span>
        </span>
        <Switch checked={value.takebacks} disabled={disabled} onCheckedChange={(takebacks) => onChange({ ...value, takebacks })} />
      </label>
    </div>
  );
}

/** In the lobby: the host changes the options, everyone else reads them. */
export function ChessOptions({ table }: { table: TableControls }) {
  const t = useT();
  const colors = useColorNames();
  const { view, act, busy } = table;
  const settings = readChessSettings(view.settings);
  if (view.isHost)
    return (
      <Fields
        value={settings}
        disabled={busy}
        onChange={(next) => void act(() => updateTableSettings({ tableId: view.tableId, settings: next }))}
      />
    );
  const rows = [
    [t("Time"), timeLabel(settings.time, t)],
    [t("Host's color"), colors[settings.color]],
    [t("Takebacks"), settings.takebacks ? t("Allowed") : t("Not allowed")],
  ];
  return (
    <dl className="space-y-2 rounded-2xl border border-border bg-card p-4 text-[15px]">
      {rows.map(([name, text]) => (
        <div key={name} className="flex justify-between gap-4">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="text-right">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** On the Chess page: choose the options, then open the table. */
export function NewChessGame() {
  const t = useT();
  const router = useRouter();
  const [settings, setSettings] = useState(CHESS_DEFAULTS);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const result = await createTable({ game: "CHESS", settings });
      if (result.ok) return router.push(`/games/table/${result.data.tableId}`);
      toast.error(t(result.error));
    } catch {
      toast.error(t("Couldn't reach Famora. Check your connection and try again."));
    }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <Fields value={settings} disabled={busy} onChange={setSettings} />
      <Button className="h-14 w-full rounded-xl text-base" disabled={busy} onClick={() => void create()}>
        {t("Create the game")}
      </Button>
    </div>
  );
}
