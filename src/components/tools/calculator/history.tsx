"use client";

import * as React from "react";
import { Copy, CornerDownLeft, Download, EyeOff, Pencil, Pin, PinOff, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n/client";
import { LIMITS, searchEntries, toCsv, type Entry } from "@/lib/tools/calculator/saved";
import { formatDecimal, numberStyle, timeOptions } from "@/lib/tools/settings";
import { useSuiteSettings } from "@/components/tools/provider";
import { Button, IconButton } from "@/components/tools/ui";
import { ENTRY_DRAG } from "@/components/tools/calculator/display";
import { useCalculator } from "@/components/tools/calculator/state";

const PAGE = 60;
export function HistoryPanel() {
  const t = useT();
  const locale = useLocale();
  const { values: suite } = useSuiteSettings();
  const { entries, editEntries, restore, takeEntry, showText, settings, set, copy, decimal } = useCalculator();
  const [query, setQuery] = React.useState("");
  const [count, setCount] = React.useState(PAGE);
  const [editing, setEditing] = React.useState<string | null>(null);
  const found = searchEntries(entries ?? [], query, showText);
  const style = numberStyle(suite, locale);
  const number = (text: string) => formatDecimal(text, settings["calculator.grouping"] ? style : { ...style, group: "" });
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short", ...timeOptions(suite) });

  const remove = (list: Entry[]) => {
    editEntries(list.map((entry) => entry.id), () => null);
    toast(t("Deleted: {count}", { count: list.length }), { action: { label: t("Undo"), onClick: () => restore(list) } });
  };
  const download = () => {
    const file = new Blob([toCsv(found, ["time", "calculation", "result", "name", "note", "tags", "pinned"])], { type: "text/csv" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `famora-calculator-${new Date().toLocaleDateString("en-CA")}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  const loose = found.filter((entry) => !entry.pinned);
  return (
    <div className="t-group c-history">
      <div className="t-search"><Search size={18} aria-hidden />
        <input className="t-field" type="search" value={query} placeholder={t("Search, or #tag")} aria-label={t("Search history")} onChange={(event) => { setQuery(event.target.value); setCount(PAGE); }} />
      </div>
      <div className="t-actions">
        <Button disabled={!found.length} onClick={download}><Download size={18} />CSV</Button>
        <Button look="danger" disabled={!loose.length} onClick={() => remove(loose)}><Trash2 size={18} />{t("Clear")}</Button>
        <Button aria-pressed={settings["calculator.incognito"]} look={settings["calculator.incognito"] ? "primary" : "plain"} onClick={() => set("calculator.incognito", !settings["calculator.incognito"])}><EyeOff size={18} />{t("Private mode")}</Button>
      </div>
      {settings["calculator.incognito"] && <p className="t-note"><EyeOff size={18} />{t("New calculations are not saved.")}</p>}
      <p role="status" className={found.length ? "sr-only" : "t-muted"}>{!entries ? "" : found.length ? t("Calculations: {count}", { count: found.length }) : query.trim() ? t("Nothing found.") : t("Your calculations will be here.")}</p>
      <ul className="c-entries">
        {found.slice(0, count).map((entry) => (
          <li key={entry.id} data-pinned={entry.pinned ? "" : undefined}>
            <button
              type="button" className="c-entry" draggable
              title={t("Use the result")}
              onDragStart={(event) => { event.dataTransfer.setData(ENTRY_DRAG, entry.id); event.dataTransfer.setData("text/plain", entry.result); event.dataTransfer.effectAllowed = "copy"; }}
              onClick={() => takeEntry(entry, "result")}
            >
              {entry.name && <b>{entry.name}</b>}
              <span className="t-muted t-num">{showText(entry.text)} =</span>
              <span className="c-entry-result t-num">{number(entry.result)}</span>
              {entry.note && <span className="c-entry-note">{entry.note}</span>}
              <small className="t-muted">{time.format(entry.at)}{entry.tags.map((tag) => ` #${tag}`).join("")}</small>
            </button>
            {editing === entry.id
              ? <EditEntry entry={entry} onDone={() => setEditing(null)} />
              : (
                <div className="c-entry-actions">
                  {entry.mode !== "programmer" && <IconButton look="ghost" label={t("Edit the calculation")} onClick={() => takeEntry(entry, "text")}><CornerDownLeft size={16} /></IconButton>}
                  <IconButton look="ghost" label={t("Copy result")} onClick={() => copy(decimal === "," ? entry.result.replace(".", ",") : entry.result)}><Copy size={16} /></IconButton>
                  <IconButton look="ghost" label={entry.pinned ? t("Unpin") : t("Pin")} aria-pressed={entry.pinned} onClick={() => editEntries([entry.id], (data) => ({ ...data, pinned: !entry.pinned }))}>{entry.pinned ? <PinOff size={16} /> : <Pin size={16} />}</IconButton>
                  <IconButton look="ghost" label={t("Name, note and tags")} onClick={() => setEditing(entry.id)}><Pencil size={16} /></IconButton>
                  <IconButton look="ghost" label={t("Delete")} onClick={() => remove([entry])}><Trash2 size={16} /></IconButton>
                </div>
              )}
          </li>
        ))}
      </ul>
      {found.length > count && <Button onClick={() => setCount(count + PAGE)}>{t("Show more")}</Button>}
    </div>
  );
}

function EditEntry({ entry, onDone }: { entry: Entry; onDone: () => void }) {
  const t = useT();
  const { editEntries } = useCalculator();
  const [name, setName] = React.useState(entry.name);
  const [note, setNote] = React.useState(entry.note);
  const [tags, setTags] = React.useState(entry.tags.join(" "));
  return (
    <form
      className="t-group c-entry-form"
      onSubmit={(event) => {
        event.preventDefault();
        const list = [...new Set(tags.split(/[\s,#]+/).filter(Boolean).map((tag) => tag.slice(0, LIMITS.tag)))].slice(0, LIMITS.tags);
        editEntries([entry.id], (data) => ({ ...data, name: name.trim(), note: note.trim(), tags: list }));
        onDone();
      }}
    >
      <input className="t-field" autoFocus maxLength={LIMITS.name} value={name} placeholder={t("Name")} aria-label={t("Name")} onChange={(event) => setName(event.target.value)} />
      <textarea className="t-field" rows={2} maxLength={LIMITS.note} value={note} placeholder={t("Note")} aria-label={t("Note")} onChange={(event) => setNote(event.target.value)} />
      <input className="t-field" value={tags} placeholder={t("Tags, with spaces between")} aria-label={t("Tags, with spaces between")} onChange={(event) => setTags(event.target.value)} />
      <div className="t-actions"><Button type="submit" look="primary">{t("Save")}</Button><Button onClick={onDone}>{t("Cancel")}</Button></div>
    </form>
  );
}
