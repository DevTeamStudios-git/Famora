"use client";

import * as React from "react";
import { Check, Copy, Download, ImagePlus, Pencil, Plus, RotateCcw, Search, Trash2, TriangleAlert, Undo2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n/client";
import { BACKUP_BYTES, BackupError, makeBackup, readBackup } from "@/lib/tools/backup";
import { SETTING_GROUPS } from "@/lib/tools/catalog";
import {
  SECTIONS, accentOf, comboConflicts, comboOf, formatDate, formatDecimal, numberStyle, searchSettings, timeOptions,
  type SettingDef, type SettingDefs, type SettingValue,
} from "@/lib/tools/settings";
import { isFirstProfile, saveBackground, useLook, useProfiles, useSuiteSettings, useToolSettings, useToolStore } from "@/components/tools/provider";
import type { Sound } from "@/lib/tools/clock";
import { OwnSounds, SoundSelect } from "@/components/tools/clock/sound-choice";
import { ListChoice } from "@/components/tools/list-choice";
import { ToolSurface } from "@/components/tools/surface";
import { Button, IconButton, Range, Segmented, Switch, ToolDialog } from "@/components/tools/ui";

export function ToolSettings() {
  const t = useT();
  return (
    <ToolSurface title={t("Tool settings")} settingsLink={false} actions={<UndoButton />}>
      <SettingsPanel />
    </ToolSurface>
  );
}

function UndoButton() {
  const t = useT();
  const { undo } = useSuiteSettings();
  return <Button look="ghost" disabled={!undo} onClick={() => undo?.()} aria-label={t("Undo")} title={t("Undo")}><Undo2 size={18} /><span className="t-wide-only">{t("Undo")}</span></Button>;
}

export function SettingsPanel() {
  const t = useT();
  const [query, setQuery] = React.useState("");
  const groups = SETTING_GROUPS.map((group) => ({ ...group, found: new Set(searchSettings(group.defs, query, t)) }));
  const any = groups.some((group) => group.found.size);
  return (
    <div className="t-body t-settings">
      <div className="t-group">
        <div className="t-search t-in" style={{ maxWidth: "none" }}>
          <Search size={18} aria-hidden />
          <input className="t-field" type="search" value={query} placeholder={t("Search settings")} aria-label={t("Search settings")} onChange={(event) => setQuery(event.target.value)} />
        </div>
        {!query.trim() && <ProfileCard />}
        {groups.map((group) => {
          const sections = [...new Set(Object.values(group.defs).map((def) => def.section))]
            .sort((a, b) => (SECTIONS as readonly string[]).indexOf(a) - (SECTIONS as readonly string[]).indexOf(b));
          return sections.map((section, index) => (
            <SettingSection key={`${group.title}/${section}`} index={index + 2} group={groups.length > 1 ? group.title : ""} section={section} defs={group.defs} found={group.found} />
          ));
        })}
        <p role="status" className={any ? "sr-only" : "t-card t-muted"}>{any ? "" : t("No setting matches your search.")}</p>
        {!query.trim() && <DataCard />}
      </div>
      <Preview />
    </div>
  );
}

export function SettingSection({ group, section, defs, found, index }: { group: string; section: string; defs: SettingDefs; found: Set<string>; index: number }) {
  const t = useT();
  const { values, set, resetSection } = useToolSettings(defs);
  const heading = React.useId();
  const all = values as Record<string, SettingValue>;
  const keys = Object.keys(defs).filter((key) => defs[key].section === section && found.has(key) && applies(key, all, defs[key]));
  if (!keys.length) return null;
  const changed = Object.keys(defs).some((key) => defs[key].section === section && all[key] !== defs[key].default);
  return (
    <section className="t-card t-in" style={{ "--i": index } as React.CSSProperties} aria-labelledby={heading}>
      <div className="t-head">
        <h2 id={heading}>{group && <span className="t-muted">{t(group)} · </span>}{t(section)}</h2>
        {changed && <Button look="ghost" onClick={() => resetSection(section)} aria-label={t("Reset {section}", { section: t(section) })}><RotateCcw size={16} />{t("Reset")}</Button>}
      </div>
      {keys.map((key) => (
        <SettingRow key={key} name={key} def={defs[key]} value={all[key]} defs={defs} values={all} onChange={(value) => set(key, value as never)} />
      ))}
      {keys.includes("clock.sound") && <OwnSounds />}
      {section === "Background" && all.background === "image" && <PictureRow />}
    </section>
  );
}
/** Settings that do nothing for the current choice stay out of the way. */
function applies(key: string, values: Record<string, SettingValue>, { when }: SettingDef) {
  if (when) return (when.slice(1) as SettingValue[]).includes(values[when[0]]);
  if (key === "gradient") return values.background === "gradient";
  if (key === "backgroundBlur" || key === "backgroundDim") return values.background === "image";
  if (key === "soundPack" || key === "volume") return values.sound === true;
  return true;
}

function SettingRow({ name, def, value, defs, values, onChange }: {
  name: string; def: SettingDef; value: SettingValue; defs: SettingDefs; values: Record<string, SettingValue>; onChange: (value: SettingValue) => void;
}) {
  const t = useT();
  const id = React.useId();
  const label = t(def.label);
  const wide = name === "clock.sound" || def.type === "color" || def.type === "list" || (def.type === "choice" && def.options.length > 3);
  return (
    <div className={`t-row${wide ? " wide" : ""}`} data-setting={name}>
      <div>
        <div className="t-row-label" id={id}>{label}</div>
        {def.hint && <div className="t-muted" id={`${id}h`}>{t(def.hint)}</div>}
      </div>
      {def.type === "toggle" && <Switch checked={value as boolean} onChange={onChange} aria-labelledby={id} aria-describedby={def.hint ? `${id}h` : undefined} />}
      {def.type === "range" && <Range value={value as number} min={def.min} max={def.max} step={def.step} unit={def.unit} onChange={onChange} aria-labelledby={id} />}
      {name === "clock.sound" && <SoundSelect value={value as Sound} onChange={onChange} aria-labelledby={id} />}
      {def.type === "choice" && name !== "clock.sound" && (
        def.options.length <= 6
          ? <Segmented label={label} value={value as string} options={def.options.map(([option, text]) => [option, t(text)] as const)} onChange={onChange} />
          : <select className="t-field" aria-labelledby={id} value={value as string} onChange={(event) => onChange(event.target.value)}>{def.options.map(([option, text]) => <option key={option} value={option}>{t(text)}</option>)}</select>
      )}
      {def.type === "color" && <ColorChoice def={def} value={value as string} onChange={onChange} label={label} />}
      {def.type === "list" && <ListChoice label={label} value={value as string} options={def.options} min={def.min} onChange={onChange} />}
      {def.type === "shortcut" && <ShortcutChoice name={name} def={def} value={value as string} defs={defs} values={values} onChange={onChange} label={label} />}
    </div>
  );
}

function ColorChoice({ def, value, onChange, label }: { def: Extract<SettingDef, { type: "color" }>; value: string; onChange: (value: string) => void; label: string }) {
  const t = useT();
  const { look } = useLook();
  const group = React.useId();
  const custom = value.startsWith("#");
  const chosen = accentOf(value, look);
  const swatch = (color: { fill: string; ink: string }) => ({ "--c": color.fill, "--c-ink": color.ink }) as React.CSSProperties;
  return (
    <div className="t-group">
      <div className="t-swatches" role="radiogroup" aria-label={label}>
        {def.presets.map(([preset, text]) => (
          <label key={preset} className={`t-swatch${preset === value ? " on" : ""}`} style={swatch(accentOf(preset, look))} title={t(text)}>
            <input type="radio" name={group} checked={preset === value} onChange={() => onChange(preset)} aria-label={t(text)} />
            <i aria-hidden>{preset === value && <Check size={18} strokeWidth={3} />}</i>
          </label>
        ))}
        <label className={`t-swatch${custom ? " on" : ""}`} style={custom ? swatch(chosen) : ({ "--c": "conic-gradient(#e5484d, #f5a623, #46a758, #00a2c7, #6e56cf, #e93d82, #e5484d)", "--c-ink": "#fff" } as React.CSSProperties)} title={t("Custom color")}>
          <input type="color" value={custom ? value : chosen.fill.toLowerCase()} onChange={(event) => onChange(event.target.value)} aria-label={t("Custom color")} />
          <i aria-hidden>{custom ? <Check size={18} strokeWidth={3} /> : <Plus size={18} strokeWidth={3} />}</i>
        </label>
      </div>
      {custom && chosen.faint && (
        <p className="t-note t-swap" role="status"><TriangleAlert size={18} />{t("This color is hard to see on this theme. Text uses a stronger shade so you can still read it.")}</p>
      )}
    </div>
  );
}

function ShortcutChoice({ name, def, value, defs, values, onChange, label }: {
  name: string; def: Extract<SettingDef, { type: "shortcut" }>; value: string; defs: SettingDefs; values: Record<string, SettingValue>; onChange: (value: string) => void; label: string;
}) {
  const t = useT();
  const [listening, setListening] = React.useState(false);
  const clashes = comboConflicts(defs, values, name, value);
  return (
    <div className="t-group">
      <div className="t-actions">
        <Button
          aria-label={`${label}: ${value || t("None")}. ${t("Change")}`}
          onClick={() => setListening(true)}
          onBlur={() => setListening(false)}
          onKeyDown={(event) => {
            if (!listening || event.key === "Tab") return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === "Escape" && value !== "Escape" && def.default !== "Escape") return setListening(false);
            const combo = comboOf(event);
            if (!combo) return;
            onChange(combo);
            setListening(false);
          }}
        >
          {listening ? t("Press the keys…") : <kbd>{value || t("None")}</kbd>}
        </Button>
        {value && <IconButton look="ghost" label={t("Remove shortcut")} onClick={() => onChange("")}><X size={18} /></IconButton>}
        {value !== def.default && <IconButton look="ghost" label={t("Reset")} onClick={() => onChange(def.default)}><RotateCcw size={18} /></IconButton>}
      </div>
      {clashes.length > 0 && <p className="t-note" role="status"><TriangleAlert size={18} />{t("Also used by: {names}", { names: clashes.map((key) => t(defs[key].label)).join(", ") })}</p>}
    </div>
  );
}

function PictureRow() {
  const t = useT();
  const store = useToolStore();
  const { background } = useLook();
  const input = React.useRef<HTMLInputElement>(null);
  const save = (file: File | null) => saveBackground(store, file).catch(() => toast.error(t("This picture could not be read.")));
  return (
    <div className="t-row">
      <p className="t-muted">{t("The picture stays on this device. It is never uploaded.")}</p>
      <div className="t-actions">
        <Button onClick={() => input.current?.click()}><ImagePlus size={18} />{t("Choose a picture")}</Button>
        {background && <Button look="danger" onClick={() => void save(null)}><Trash2 size={18} />{t("Remove")}</Button>}
        <input ref={input} type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void save(file); }} />
      </div>
    </div>
  );
}

function ProfileCard() {
  const t = useT();
  const id = React.useId();
  const { profile, profiles, switchProfile, addProfile, renameProfile, removeProfile } = useProfiles();
  const [dialog, setDialog] = React.useState<"new" | "copy" | "rename" | "delete" | null>(null);
  const [name, setName] = React.useState("");
  const ask = (kind: NonNullable<typeof dialog>) => {
    setName(kind === "rename" ? profile.name : kind === "copy" ? t("{name} (copy)", { name: profile.name }) : "");
    setDialog(kind);
  };
  const titles = { new: t("New profile"), copy: t("Duplicate"), rename: t("Rename"), delete: t("Delete profile?") };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (dialog === "delete") removeProfile();
    else if (!name.trim()) return;
    else if (dialog === "rename") renameProfile(name.trim());
    else addProfile(name.trim(), dialog === "copy");
    setDialog(null);
  };
  return (
    <section className="t-card t-in t-group" style={{ "--i": 1 } as React.CSSProperties} aria-labelledby={id}>
      <h2 id={id}>{t("Profile")}</h2>
      <p className="t-muted">{t("Keep different settings for different moments, like work and home. They follow you to your other devices.")}</p>
      <select className="t-field" aria-labelledby={id} value={profile.id} onChange={(event) => switchProfile(event.target.value)}>
        {profiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <div className="t-actions">
        <Button onClick={() => ask("new")}><Plus size={18} />{t("New profile")}</Button>
        <Button onClick={() => ask("copy")}><Copy size={18} />{t("Duplicate")}</Button>
        <Button onClick={() => ask("rename")}><Pencil size={18} />{t("Rename")}</Button>
        {!isFirstProfile(profile.id) && <Button look="danger" onClick={() => ask("delete")}><Trash2 size={18} />{t("Delete")}</Button>}
      </div>
      <ToolDialog title={dialog ? titles[dialog] : ""} description={dialog === "delete" ? t("“{name}” and its settings will be removed from all your devices.", { name: profile.name }) : undefined} open={dialog !== null} onClose={() => setDialog(null)}>
        <form onSubmit={submit} className="t-group">
          {dialog !== "delete" && <input className="t-field" data-autofocus required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} aria-label={t("Name")} placeholder={t("Name")} />}
          <div className="t-actions">
            <Button onClick={() => setDialog(null)}>{t("Cancel")}</Button>
            <Button type="submit" look={dialog === "delete" ? "danger" : "primary"} strong>{dialog === "delete" ? t("Delete") : t("Save")}</Button>
          </div>
        </form>
      </ToolDialog>
    </section>
  );
}

function DataCard() {
  const t = useT();
  const id = React.useId();
  const store = useToolStore();
  const { resetAll } = useSuiteSettings();
  const input = React.useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = React.useState<"reset" | ReturnType<typeof readBackup> | null>(null);

  const download = async () => {
    const now = new Date();
    const file = new Blob([JSON.stringify(makeBackup(await store.all(), now), null, 1)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `famora-tools-${now.toLocaleDateString("en-CA")}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  const open = async (file: File) => {
    try {
      if (file.size > BACKUP_BYTES) throw new BackupError("This file is too large.");
      setConfirm(readBackup(await file.text()));
    } catch (error) {
      toast.error(t(error instanceof BackupError ? error.message : "This file could not be read."));
    }
  };
  const importing = confirm && confirm !== "reset" ? confirm : null;
  const go = async () => {
    setConfirm(null);
    if (!importing) return resetAll();
    try {
      await store.edit(importing.items.map(({ data, ...item }) => ({ ...item, change: () => data })));
      toast.success(t("Imported."));
    } catch {
      toast.error(t("This file could not be read."));
    }
  };
  return (
    <section className="t-card t-in t-group" style={{ "--i": 9 } as React.CSSProperties} aria-labelledby={id}>
      <h2 id={id}>{t("Your data")}</h2>
      <p className="t-muted">{t("A backup holds everything in your tools: settings, profiles, history and alarms.")}</p>
      <div className="t-actions">
        <Button onClick={() => void download().catch(() => toast.error(t("Could not make the backup.")))}><Download size={18} />{t("Export")}</Button>
        <Button onClick={() => input.current?.click()}><Upload size={18} />{t("Import")}</Button>
        <Button look="danger" onClick={() => setConfirm("reset")}><RotateCcw size={18} />{t("Reset all settings")}</Button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void open(file); }} />
      </div>
      <ToolDialog
        title={importing ? t("Import this backup?") : t("Reset all settings?")}
        description={importing
          ? [t("Items in this file: {count}. Items you already have are replaced by the ones in the file.", { count: importing.items.length }), importing.skipped ? t("Unreadable items left out: {count}.", { count: importing.skipped }) : ""].join(" ")
          : t("The settings of this profile go back to how they were at first. You can undo this.")}
        open={confirm !== null}
        onClose={() => setConfirm(null)}
      >
        <div className="t-actions">
          <Button onClick={() => setConfirm(null)}>{t("Cancel")}</Button>
          <Button look="primary" strong onClick={() => void go()} disabled={importing?.items.length === 0}>{importing ? t("Import") : t("Reset")}</Button>
        </div>
      </ToolDialog>
    </section>
  );
}

/** Shows at once what the settings do, next to them. */
function Preview() {
  const t = useT();
  const locale = useLocale();
  const { values } = useSuiteSettings();
  const [on, setOn] = React.useState(true);
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const number = formatDecimal("1234567.89", numberStyle(values, locale));
  return (
    <aside className="t-aside t-card t-preview t-in" aria-label={t("Preview")}>
      <h2>{t("Preview")}</h2>
      <div className="big t-num t-swap" key={`${values.timeFormat}${values.font}`}>
        {new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", ...timeOptions(values) }).format(now)}
      </div>
      <div className="t-muted">{formatDate(now, values, locale)}</div>
      <div className="big t-num" style={{ fontSize: "1.7em", color: "var(--t-accent-text)" }}>{number}</div>
      <div className="t-actions">
        <Button look="primary">{t("Button")}</Button>
        <Button>{t("Button")}</Button>
        <Switch checked={on} onChange={setOn} aria-label={t("Preview")} />
      </div>
    </aside>
  );
}
