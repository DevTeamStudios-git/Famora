"use client";

import * as React from "react";
import { Check, Globe2, Moon, Plus, Search, Sun, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { CITIES, FIRST_CITIES, cityId, deviceZone, findCities, readCity, zoneTime, type City } from "@/lib/tools/clock";
import { useToolRecords, useToolStore } from "@/components/tools/provider";
import { Button, IconButton, ToolDialog } from "@/components/tools/ui";
import { pressedAt, useClockFormat, useNow } from "./format";

export function WorldView() {
  const t = useT();
  const store = useToolStore();
  const format = useClockFormat();
  const rows = useToolRecords("clock", "city");
  const now = useNow();
  const home = deviceZone();
  const [adding, setAdding] = React.useState(false);
  const cities = React.useMemo(() => (rows ?? []).flatMap(({ id, data }) => { const city = readCity(data); return city ? [{ id, ...city }] : []; }).sort((a, b) => a.added - b.added || a.name.localeCompare(b.name)), [rows]);
  const failed = () => toast.error(t("Your change could not be saved on this device."));
  const put = (id: string, data: City | null) => store.edit([{ id, tool: "clock", kind: "city", change: () => data }]);
  const add = (name: string) => {
    const zone = CITIES.find(([city]) => city === name)![1];
    put(cityId(name), { name, zone, added: pressedAt() }).catch(failed);
  };
  const remove = ({ id, ...city }: City & { id: string }) =>
    put(id, null).then(() => toast(t("{name} removed", { name: t(city.name) }), { action: { label: t("Undo"), onClick: () => void put(id, city).catch(failed) } }), failed);
  const ahead = (minutes: number) => {
    if (!minutes) return t("Same time as here");
    const size = Math.abs(minutes);
    const [hours, rest] = [Math.floor(size / 60), size % 60];
    const time = !hours ? t("{minutes} min", { minutes: rest }) : rest ? t("{hours} h {minutes} min", { hours, minutes: rest }) : t("{hours} h", { hours });
    return minutes > 0 ? t("{time} ahead", { time }) : t("{time} behind", { time });
  };
  const has = new Set(cities.map((city) => city.id));
  return (
    <>
      <div className="t-head"><h2>{t("World clock")}</h2><Button look="primary" onClick={() => setAdding(true)}><Plus size={18} aria-hidden />{t("Add city")}</Button></div>
      {rows && !cities.length && (
        <div className="t-card c-empty t-in"><Globe2 size={36} aria-hidden /><p><b>{t("See what time it is elsewhere")}</b></p>
          <div className="t-actions c-center">{FIRST_CITIES.map((name) => <Button key={name} onClick={() => add(name)}><Plus size={16} aria-hidden />{t(name)}</Button>)}</div>
        </div>
      )}
      <ul className="c-list">
        {cities.map((city, index) => {
          const there = zoneTime(now, city.zone, home);
          const { digits, half } = format.parts(now, city.zone);
          const day = there.dayShift === 0 ? t("Today") : there.dayShift === 1 ? t("Tomorrow") : there.dayShift === -1 ? t("Yesterday") : format.date(now, city.zone);
          return (
            <li key={city.id} className={`t-card c-city t-in${there.daytime ? "" : " night"}`} style={{ "--i": index } as React.CSSProperties}>
              <span className="c-sky" role="img" aria-label={there.daytime ? t("Day") : t("Night")}>{there.daytime ? <Sun size={20} /> : <Moon size={20} />}</span>
              <div className="c-place">
                <div className="c-grow"><b className="c-break">{t(city.name)}</b><div className="t-muted">{day} · {ahead(there.ahead)}</div></div>
                <span className="c-time t-num">{digits}{half && <small> {half}</small>}</span>
              </div>
              <IconButton look="ghost" label={t("Remove {name}", { name: t(city.name) })} onClick={() => void remove(city)}><Trash2 size={18} /></IconButton>
            </li>
          );
        })}
      </ul>
      <ToolDialog title={t("Add city")} open={adding} onClose={() => setAdding(false)}>
        <CitySearch has={has} now={now} onPick={add} time={(zone) => format.time(now, zone)} />
      </ToolDialog>
    </>
  );
}

function CitySearch({ has, onPick, time }: { has: Set<string>; now: number; onPick: (name: string) => void; time: (zone: string) => string }) {
  const t = useT();
  const [query, setQuery] = React.useState("");
  const found = findCities(query, t);
  return (
    <>
      <div className="t-search" style={{ maxWidth: "none" }}><Search size={18} aria-hidden /><input className="t-field" type="search" data-autofocus value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("Search cities")} placeholder={t("Search cities")} /></div>
      <ul className="c-results">
        {found.map(({ name, zone, title }) => {
          const there = has.has(cityId(name));
          return <li key={name}><button type="button" disabled={there} onClick={() => onPick(name)}><span className="c-grow">{title}</span><span className="t-muted t-num">{time(zone)}</span>{there ? <Check size={18} role="img" aria-label={t("Added")} /> : <Plus size={18} aria-hidden />}</button></li>;
        })}
      </ul>
      <p role="status" className={found.length ? "sr-only" : "t-muted"}>{found.length ? "" : t("No city matches your search.")}</p>
    </>
  );
}
