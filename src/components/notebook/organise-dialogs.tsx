"use client";

import * as React from "react";
import { Folder, Plus, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { GROUP_COLORS, type NoteGroup } from "@/lib/notes/organise";
import { readProps } from "@/lib/notes/props";
import type { LocalNote } from "@/lib/notes/records";
import { fromLocalInput, toLocalInput } from "@/lib/notes/reminders";
import { messageOf, type NoteSession } from "@/lib/notes/session";
import type { NotebookScope } from "@/lib/notebook";
import { useNotebook, useSession } from "@/components/notebook/context";
import { Button, IconButton, ToolDialog } from "@/components/tools/ui";

type Target = LocalNote | NoteSession;
const propsOf = (target: Target) => readProps("data" in target ? target.data.props : target.getProps());

const makeGroup = (scope: NotebookScope, kind: NoteGroup["kind"], name: string, count: number): NoteGroup => ({ id: crypto.randomUUID(), scope, kind, name: name.trim().slice(0, 60), color: GROUP_COLORS[count % GROUP_COLORS.length] });
function AddGroup({ kind, onAdd }: { kind: NoteGroup["kind"]; onAdd: (group: NoteGroup) => void }) {
  const t = useT();
  const { store, perform, groups, scope } = useNotebook();
  const [name, setName] = React.useState("");
  const label = kind === "folder" ? t("New folder") : t("New label");
  return (
    <form className="n-row" onSubmit={(event) => {
      event.preventDefault();
      if (!name.trim()) return;
      const same = groups.filter((group) => group.scope === scope && group.kind === kind);
      const known = same.find((group) => group.name.toLowerCase() === name.trim().toLowerCase());
      if (known) { setName(""); return onAdd(known); }
      const group = makeGroup(scope, kind, name, same.length);
      void perform(async () => { await store.run({ op: "group", ...group, removed: false }); setName(""); onAdd(group); });
    }}>
      <input className="t-field" aria-label={label} placeholder={label} maxLength={kind === "label" ? 40 : 60} value={name} onChange={(event) => setName(event.target.value)} />
      <Button type="submit" disabled={!name.trim()} className="icon" aria-label={t("Add")} title={t("Add")}><Plus size={18} /></Button>
    </form>
  );
}

export function FolderDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const t = useT();
  const { groups, keepAs } = useNotebook();
  const { folder } = propsOf(target);
  const folders = groups.filter((group) => group.kind === "folder" && group.scope === target.scope);
  const move = (to: string | null) => { keepAs(target, { folder: to }); onClose(); };
  const now = folders.some((one) => one.id === folder) ? folder : null;
  return (
    <ToolDialog title={t("Move to folder")} open onClose={onClose}>
      <ul className="n-picks">
        <li><button type="button" aria-pressed={now === null} onClick={() => move(null)}><Folder size={18} aria-hidden />{t("No folder")}</button></li>
        {folders.map((one) => <li key={one.id}><button type="button" aria-pressed={now === one.id} onClick={() => move(one.id)}><Folder size={18} aria-hidden style={{ color: one.color }} />{one.name}</button></li>)}
      </ul>
      <AddGroup kind="folder" onAdd={(group) => move(group.id)} />
    </ToolDialog>
  );
}

export function LabelsDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const t = useT();
  const { groups, notes, store, perform } = useNotebook();
  const session = "data" in target ? null : target;
  const state = useSession(session);
  const live = "data" in target ? (notes.find((note) => note.id === target.id) ?? target) : null;
  const tags = state?.tags ?? live!.data.tags;
  const names = [...new Set([...groups.filter((group) => group.kind === "label" && group.scope === target.scope).map((group) => group.name), ...notes.filter((note) => note.scope === target.scope && note.data.status !== "TRASHED").flatMap((note) => note.data.tags), ...tags])].sort((a, b) => a.localeCompare(b));
  const toggle = (name: string, on = !tags.includes(name)) => {
    const next = (now: string[]) => [...now.filter((tag) => tag !== name), ...(on ? [name] : [])].sort();
    if (session) session.setTags(next(tags));
    else void perform(() => store.edit(target.id, ({ data }) => ({ ...data, tags: next(data.tags) })));
  };
  return (
    <ToolDialog title={t("Labels")} open onClose={onClose}>
      {names.length > 0 && <ul className="n-picks n-checks">{names.map((name) => <li key={name}><label className="n-check"><input type="checkbox" checked={tags.includes(name)} disabled={!tags.includes(name) && tags.length >= 20} onChange={() => toggle(name)} />{name}</label></li>)}</ul>}
      {!names.length && <p className="t-muted">{t("Labels help you find notes again, such as “school” or “recipes”.")}</p>}
      <AddGroup kind="label" onAdd={(group) => toggle(group.name, true)} />
      <div className="t-actions"><Button look="primary" onClick={onClose}>{t("Done")}</Button></div>
    </ToolDialog>
  );
}

/** Names, colours and removal of folders and labels. The notes in them always stay. */
export function GroupsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { groups, scope, store, perform, notes } = useNotebook();
  const [error, setError] = React.useState("");
  const save = async (group: NoteGroup, change: Partial<NoteGroup> & { removed?: boolean }) => {
    const next = { ...group, ...change };
    if (!next.name.trim()) return;
    const same = groups.find((one) => one.id !== group.id && one.kind === group.kind && one.scope === scope && one.name.toLowerCase() === next.name.trim().toLowerCase());
    if (same && !change.removed) return setError(t("There is already one with this name."));
    setError("");
    await perform(async () => {
      await store.run({ op: "group", id: group.id, scope, kind: group.kind, name: next.name.trim(), color: next.color, removed: change.removed ?? false });
      // A label lives in the notes by its name.
      if (group.kind === "label" && (change.removed || next.name.trim() !== group.name))
        for (const note of notes)
          if (note.scope === scope && note.data.tags.includes(group.name) && (note.role === "owner" || note.role === "editor") && note.readable)
            await store.edit(note.id, ({ data }) => ({ ...data, tags: [...new Set([...data.tags.filter((tag) => tag !== group.name), ...(change.removed ? [] : [next.name.trim()])])].sort() }));
    });
  };
  const list = (kind: NoteGroup["kind"]) => (
    <section className="t-group">
      <h3>{kind === "folder" ? t("Folders") : t("Labels")}</h3>
      {groups.filter((group) => group.kind === kind && group.scope === scope).map((group) => (
        <div key={group.id} className="n-row">
          <input type="color" className="n-color" aria-label={t("Color of {name}", { name: group.name })} defaultValue={group.color} onBlur={(event) => { if (event.target.value !== group.color) void save(group, { color: event.target.value }); }} />
          <input key={group.name} className="t-field" aria-label={t("Name of {name}", { name: group.name })} maxLength={kind === "label" ? 40 : 60} defaultValue={group.name}
            onBlur={(event) => { if (event.target.value.trim() !== group.name) void save(group, { name: event.target.value }); }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
          <IconButton look="ghost" label={t("Delete {name}", { name: group.name })} onClick={() => void save(group, { removed: true })}><Trash2 size={18} /></IconButton>
        </div>
      ))}
      <AddGroup kind={kind} onAdd={() => {}} />
    </section>
  );
  return (
    <ToolDialog title={t("Folders and labels")} description={t("Deleting a folder or label never deletes the notes in it.")} open onClose={onClose}>
      {error && <p role="alert" className="n-problem">{error}</p>}
      {list("folder")}{list("label")}
      <div className="t-actions"><Button look="primary" onClick={onClose}>{t("Done")}</Button></div>
    </ToolDialog>
  );
}

export function ReminderDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const t = useT();
  const id = React.useId();
  const { keepAs } = useNotebook();
  const { remind } = propsOf(target);
  const [value, setValue] = React.useState(() => toLocalInput(remind ?? Date.now() + 3_600_000));
  const [error, setError] = React.useState("");
  const [permission, setPermission] = React.useState(() => ("Notification" in window ? Notification.permission : "denied"));
  const pick = (days: number, hour: number) => { const date = new Date(); date.setDate(date.getDate() + days); date.setHours(hour, 0, 0, 0); setValue(toLocalInput(date.getTime())); };
  return (
    <ToolDialog title={t("Reminder")} open onClose={onClose}>
      <form className="t-group" onSubmit={(event) => {
        event.preventDefault();
        const time = fromLocalInput(value);
        if (time === null) return setError(t("Choose a date and a time."));
        if (time <= Date.now()) return setError(t("Choose a time that is still to come."));
        keepAs(target, { remind: time, reminded: null });
        onClose();
      }}>
        <div className="t-actions n-start">
          <Button onClick={() => setValue(toLocalInput(Date.now() + 3_600_000))}>{t("In an hour")}</Button>
          <Button onClick={() => pick(1, 9)}>{t("Tomorrow morning")}</Button>
          <Button onClick={() => pick(7, 9)}>{t("In a week")}</Button>
        </div>
        <div className="n-field"><label htmlFor={id}>{t("Date and time")}</label><input id={id} className="t-field" type="datetime-local" data-autofocus value={value} onChange={(event) => setValue(event.target.value)} /></div>
        <p className="t-muted">{t("Famora shows the reminder while the notebook is open on a device.")}</p>
        {permission === "default" && <Button onClick={() => void Notification.requestPermission().then(setPermission)}>{t("Also notify me when Famora is in the background")}</Button>}
        {error && <p role="alert" className="n-problem">{error}</p>}
        <div className="t-actions">
          {remind !== null && <Button look="danger" onClick={() => { keepAs(target, { remind: null, reminded: null }); onClose(); }}>{t("Remove")}</Button>}
          <Button onClick={onClose}>{t("Cancel")}</Button>
          <Button look="primary" type="submit">{t("Save")}</Button>
        </div>
      </form>
    </ToolDialog>
  );
}

/** For what cannot be taken back. */
export function ConfirmDialog({ title, text, action, onDone, onClose }: { title: string; text: string; action: string; onDone: () => Promise<unknown>; onClose: () => void }) {
  const t = useT();
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <ToolDialog title={title} description={text} open onClose={onClose}>
      {error && <p role="alert" className="n-problem">{error}</p>}
      <div className="t-actions">
        <Button onClick={onClose} data-autofocus>{t("Cancel")}</Button>
        <Button look="danger" disabled={busy} onClick={() => { setBusy(true); onDone().then(onClose, (problem) => setError(t(messageOf(problem)))).finally(() => setBusy(false)); }}>{action}</Button>
      </div>
    </ToolDialog>
  );
}
