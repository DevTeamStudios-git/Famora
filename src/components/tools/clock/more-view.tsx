"use client";

import * as React from "react";
import Link from "next/link";
import { BellRing, ClipboardCopy, FileUp, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import { deviceZone } from "@/lib/tools/clock";
import { CLOCK_SETTINGS } from "@/lib/tools/clock-settings";
import { EXPORT_SCRIPT, IMPORT_BYTES, ImportError, readOldClock, type OldClock } from "@/lib/tools/clock/import";
import { TOOL_SETTINGS_PATH } from "@/lib/tools/catalog";
import { SUITE_SETTINGS } from "@/lib/tools/settings";
import { useSuiteSettings, useToolSettings, useToolStore } from "@/components/tools/provider";
import { SettingSection } from "@/components/tools/settings-panel";
import { Button, Segmented, Switch, ToolDialog } from "@/components/tools/ui";
import { showNotice } from "./ringer";
import { useNoticePermission } from "./notices";

const KEYS = new Set(Object.keys(CLOCK_SETTINGS));
const SECTIONS = [...new Set(Object.values(CLOCK_SETTINGS).map((def) => def.section))];
const ALL = { ...SUITE_SETTINGS, ...CLOCK_SETTINGS };

export function MoreView() {
  const t = useT();
  const id = React.useId();
  const { values, set } = useSuiteSettings();
  return (
    <div className="t-group c-more">
      <section className="t-card t-in" aria-labelledby={id}>
        <div className="t-head"><h2 id={id}>{t("Display")}</h2></div>
        <div className="t-row"><span className="t-row-label">{t("Time format")}</span>
          <Segmented label={t("Time format")} value={values.timeFormat} options={SUITE_SETTINGS.timeFormat.options.map(([value, label]) => [value, t(label)] as const)} onChange={(value) => set("timeFormat", value)} /></div>
        <div className="t-row"><span className="t-muted">{t("Theme, colors, text size and more are the same in all tools.")}</span>
          <Link href={TOOL_SETTINGS_PATH} className="t-btn"><Settings2 size={18} aria-hidden />{t("Tool settings")}</Link></div>
      </section>
      <NoticeCard />
      {SECTIONS.map((section, index) => <SettingSection key={section} index={index + 2} group="" section={section} defs={CLOCK_SETTINGS} found={KEYS} />)}
      <ImportCard />
      <section className="t-card t-in t-group" style={{ "--i": 7 } as React.CSSProperties}>
        <h2>{t("About")}</h2>
        <p className="t-muted">{t("Clock is one of Famora's personal tools. Only you can see your alarms, timers and cities. They work without a connection and follow you to your other devices.")}</p>
      </section>
    </div>
  );
}

function NoticeCard() {
  const t = useT();
  const id = React.useId();
  const { permission, ask } = useNoticePermission();
  const texts = {
    default: t("Allow them to see an alarm while you use another tab or app."),
    granted: t("On. An alarm also shows while you use another tab or app."),
    denied: t("Notifications are blocked for this site. You can allow them in your browser's site settings."),
    unsupported: t("This browser has no notifications."),
  };
  return (
    <section className="t-card t-group t-in" style={{ "--i": 1 } as React.CSSProperties} aria-labelledby={id}>
      <h2 id={id}>{t("Notifications")}</h2>
      <p className="t-muted">{texts[permission]}</p>
      <div className="t-actions">
        {permission === "default" && <Button look="primary" onClick={() => void ask()}><BellRing size={18} aria-hidden />{t("Allow notifications")}</Button>}
        {permission === "granted" && <Button onClick={() => void showNotice(t("Clock"), { body: t("This is how an alarm looks."), tag: "clock-test" })}><BellRing size={18} aria-hidden />{t("Try it")}</Button>}
      </div>
    </section>
  );
}

/** Brings over what the old Clock app kept in its own page. */
function ImportCard() {
  const t = useT();
  const id = React.useId();
  const store = useToolStore();
  const { setAll } = useToolSettings(ALL);
  const input = React.useRef<HTMLInputElement>(null);
  const [text, setText] = React.useState("");
  const [found, setFound] = React.useState<OldClock | null>(null);
  const [settings, setSettings] = React.useState(true);
  const copy = (script: string) => navigator.clipboard.writeText(script).then(() => toast.success(t("Copied")), () => toast.error(t("Could not copy. Select the text and copy it yourself.")));
  const read = (from: string) => {
    try {
      setSettings(true);
      setFound(readOldClock(from, Date.now(), deviceZone()));
    } catch (error) {
      toast.error(t(error instanceof ImportError ? error.message : "This file could not be read."));
    }
  };
  const go = async () => {
    if (!found) return;
    let added = 0;
    try {
      // What is here already stays as it is, also when it was changed since.
      const keep = (data: OldClock["alarms"][number]["data"] | OldClock["cities"][number]["data"]) => (current: Record<string, unknown> | null) => { if (current) return current as never; added++; return data; };
      await store.edit([
        ...found.alarms.map((item) => ({ id: item.id, tool: "clock" as const, kind: "alarm", change: keep(item.data) })),
        ...found.cities.map((item) => ({ id: item.id, tool: "clock" as const, kind: "city", change: keep(item.data) })),
      ]);
      if (settings && Object.keys(found.settings).length) setAll(found.settings);
      toast.success(t("Added: {count}", { count: added }));
      setFound(null);
      setText("");
    } catch {
      toast.error(t("Your change could not be saved on this device."));
    }
  };
  const entries = found ? found.alarms.length + found.cities.length : 0;
  const some = found ? Object.keys(found.settings).length > 0 : false;
  return (
    <section className="t-card t-group t-in" style={{ "--i": 6 } as React.CSSProperties} aria-labelledby={id}>
      <h2 id={id}>{t("Bring over the old Clock app")}</h2>
      <p className="t-muted">{t("The old app kept its alarms in the browser where you used it. Do this once in that browser:")}</p>
      <ol className="c-steps">
        <li>{t("Open the old Clock app there.")}</li>
        <li>{t("On a computer: press F12, open “Console”, paste the script and press Enter. On a phone: save the bookmark version as a bookmark, then open that bookmark on the old page.")}</li>
        <li>{t("It saves a file named old-clock.json. Choose it here, or paste what is in it.")}</li>
      </ol>
      <div className="t-actions">
        <Button onClick={() => void copy(EXPORT_SCRIPT)}><ClipboardCopy size={18} aria-hidden />{t("Copy script")}</Button>
        <Button onClick={() => void copy(`javascript:${encodeURIComponent(EXPORT_SCRIPT)}`)}><ClipboardCopy size={18} aria-hidden />{t("Copy bookmark version")}</Button>
      </div>
      <textarea className="t-field c-paste" rows={3} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} aria-label={t("What is in the file")} placeholder={t("What is in the file")} />
      <div className="t-actions">
        <Button look="primary" onClick={() => input.current?.click()}><FileUp size={18} aria-hidden />{t("Choose the file")}</Button>
        <Button disabled={!text.trim()} onClick={() => read(text)}>{t("Read the pasted text")}</Button>
        <input ref={input} type="file" accept=".json,application/json,text/plain" hidden onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (file.size > IMPORT_BYTES) toast.error(t("This file is too large."));
          else file.text().then(read, () => toast.error(t("This file could not be read.")));
        }} />
      </div>
      <ToolDialog title={t("Bring this over?")} open={found !== null} onClose={() => setFound(null)}
        description={found ? [
          t("Alarms: {alarms}. Cities: {cities}.", { alarms: found.alarms.length, cities: found.cities.length }),
          found.samples ? t("Unchanged examples left out: {count}.", { count: found.samples }) : "",
          found.skipped ? t("Unreadable items left out: {count}.", { count: found.skipped }) : "",
          t("Nothing you already have here is replaced."),
        ].filter(Boolean).join(" ") : undefined}>
        {some && <div className="t-row"><span id={`${id}s`} className="t-row-label">{t("Also use the old app's settings")}</span><Switch checked={settings} onChange={setSettings} aria-labelledby={`${id}s`} /></div>}
        <div className="t-actions">
          <Button onClick={() => setFound(null)}>{t("Cancel")}</Button>
          <Button look="primary" strong disabled={!entries && !(some && settings)} onClick={() => void go()}>{t("Bring over")}</Button>
        </div>
      </ToolDialog>
    </section>
  );
}
