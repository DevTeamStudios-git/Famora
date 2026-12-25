"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { Archive, ArrowDownUp, Bell, Check, CloudOff, CloudUpload, FilePlus2, FileText, Folder, FolderOpen, Import, Keyboard, LayoutGrid, List, ListChecks, LogIn, Mic, Pencil, Plus, RefreshCw, Search, ImagePlus, SlidersHorizontal, StickyNote, Tag, Trash2, TriangleAlert, X } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n/client";
import type { NotebookScope, NoteNode } from "@/lib/notebook";
import { filterNotes, shelfOf, shownOf, sortNotes, type Filter, type Shelf } from "@/lib/notes/listing";
import { isLocked, lockNote, removeLock, unlockNote, type Versions } from "@/lib/notes/locked";
import { groupsAfter } from "@/lib/notes/organise";
import { preparePicture, bytesOfData } from "@/lib/notes/pictures";
import { writeProps, type NoteKind } from "@/lib/notes/props";
import { asSecret, type LocalNote } from "@/lib/notes/records";
import { reminders, waitFor, type PutAway, type Reminder } from "@/lib/notes/reminders";
import type { KeyRing } from "@/lib/notes/seal";
import { NoteSession, messageOf, readDraftKey } from "@/lib/notes/session";
import { NOTEBOOK_SETTINGS, SORTS } from "@/lib/notes/settings";
import type { NoteStatus, NoteStore } from "@/lib/notes/store";
import { NOTE_TEMPLATES, buildTemplate } from "@/lib/notes/templates";
import { formatDate } from "@/lib/tools/settings";
import { listMedia, readableVersions, replaceComments, sealVersions } from "@/server/actions/notebook-workspace";
import { NotebookContext, useNotebook, type Ask, type Notebook } from "@/components/notebook/context";
import type { ScreenCalls } from "@/components/notebook/editor/document-screen";
import { useWhen } from "@/components/notebook/editor/panels";
import { OPENABLE, readFile } from "@/components/notebook/files";
import { ImportDialog } from "@/components/notebook/import-dialog";
import { Menu } from "@/components/notebook/menu";
import { NoteCard, useCardPictures } from "@/components/notebook/note-cards";
import { ExportDialog, HistoryDialog, ShareDialog, ShortcutsDialog } from "@/components/notebook/note-dialogs";
import { LockDialog, UnlockDialog } from "@/components/notebook/note-lock";
import { ConfirmDialog, FolderDialog, GroupsDialog, LabelsDialog, ReminderDialog } from "@/components/notebook/organise-dialogs";
import { useNotes, useNoteStore } from "@/components/notebook/use-notes";
import { useVoice } from "@/components/notebook/voice";
import { keepPageOffline } from "@/components/tools/offline";
import { useSuiteSettings, useToolSettings } from "@/components/tools/provider";
import { ToolSkeleton, ToolSurface } from "@/components/tools/surface";
import { Button, IconButton, Segmented, ToolDialog } from "@/components/tools/ui";
import "./notebook.css";

/** Offline before the editor was ever fetched: say so instead of breaking the page. */
function EditorMissing() {
  const t = useT();
  return <p role="alert" className="t-note">{t("The editor could not be loaded. Connect to the internet and reload the page; your notes are safe.")}</p>;
}
const loadDocument = () => import("@/components/notebook/editor/document-screen").then((file) => file.DocumentScreen);
const loadQuick = () => import("@/components/notebook/quick-editor").then((file) => file.QuickEditor);
const DocumentScreen = dynamic(() => loadDocument().catch(() => EditorMissing as unknown as Awaited<ReturnType<typeof loadDocument>>), { ssr: false });
const QuickEditor = dynamic(() => loadQuick().catch(() => EditorMissing as unknown as Awaited<ReturnType<typeof loadQuick>>), { ssr: false });

const PATHS: Record<NotebookScope, string> = { family: "/notebook", personal: "/notebook/personal" };
const orThrow = async <T,>(result: Promise<{ data?: T; error?: string }>) => { const { data, error } = await result; if (error || data === undefined) throw new Error(error); return data; };
const versions: Versions = {
  readable: (id) => orThrow(readableVersions(id)), seal: async (id, sealed) => void (await orThrow(sealVersions(id, sealed))),
  comments: async (id, comments) => void (await orThrow(replaceComments(id, comments))), media: (id) => orThrow(listMedia(id)),
};
type Current = { session: NoteSession; start?: "checklist" };

export function NotebookApp({ userId, scope: first }: { userId: string; scope: NotebookScope }) {
  const store = useNoteStore(userId);
  const { info, notes, status } = useNotes(store);
  if (!store || (!info && !notes.length && status.sync === "syncing")) return <ToolSkeleton />;
  return <Shell store={store} first={first} />;
}

function Shell({ store, first }: { store: NoteStore; first: NotebookScope }) {
  const t = useT();
  const locale = useLocale();
  const snapshot = useNotes(store);
  const { notes, drafts, info, ops, status } = snapshot;
  const { values: settings, set: setSetting } = useToolSettings(NOTEBOOK_SETTINGS);
  const { values: suite } = useSuiteSettings();
  const [scope, setScope] = React.useState(first);
  const [kind, setKind] = React.useState<NoteKind>("document");
  const [shelf, setShelf] = React.useState<Shelf>("active");
  const [folder, setFolder] = React.useState<string | null>(null);
  const [label, setLabel] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [current, setCurrent] = React.useState<Current | null>(null);
  const [tabs, setTabs] = React.useState<string[]>([]);
  const [bare, setBare] = React.useState(false);
  const [asked, setAsked] = React.useState<Ask | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [filing, setFiling] = React.useState(false);
  const rings = React.useRef(new Map<string, KeyRing>());
  const live = React.useRef<Current | null>(null);
  const calls = React.useRef<ScreenCalls | null>(null);
  const register = React.useCallback((next: ScreenCalls | null) => { calls.current = next; }, []);
  const file = React.useRef<HTMLInputElement>(null);
  const picture = useCardPictures(store);
  const options = React.useMemo(() => ({ autosave: settings.notebookAutosave, untitled: t("Untitled") }), [settings.notebookAutosave, t]);

  // The editor is a separate file: fetch it while there is a connection.
  React.useEffect(() => { void loadDocument().catch(() => {}); void loadQuick().catch(() => {}); }, []);
  React.useEffect(() => store.tellRefusals((message) => toast.error(t(message))), [store, t]);
  React.useEffect(() => { current?.session.setOptions(options); }, [current, options]);

  const perform = React.useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); return true; }
    catch (error) { toast.error(t(messageOf(error))); return false; }
    finally { setBusy(false); }
  }, [t]);

  /* --------------------------------------------------- the open note */
  const keepTabs = React.useCallback((change: (tabs: string[]) => string[]) => setTabs((now) => { const next = change(now); void store.setLocal("tabs", next); return next; }), [store]);
  const leave = React.useCallback(async () => {
    const was = live.current;
    live.current = null;
    if (!was) return;
    await was.session.close();
    if (was.session.isNew) keepTabs((now) => now.filter((id) => id !== was.session.id));
  }, [keepTabs]);
  const show = React.useCallback((next: Current | null) => {
    live.current = next;
    setCurrent(next);
    store.look(next && !next.session.isNew ? next.session.id : null);
    if (!next) { setBare(false); return; }
    setScope(next.session.scope);
    if (next.session.kind === "document") { setKind("document"); keepTabs((now) => (now.includes(next.session.id) ? now : [...now, next.session.id].slice(-12))); }
  }, [store, keepTabs]);
  const close = React.useCallback(async () => {
    const was = live.current?.session;
    await leave();
    show(null);
    // The words of a locked note can only be read while it is open.
    if (was?.kind === "quick") rings.current.delete(was.id);
  }, [leave, show]);

  const open = React.useCallback(async (id: string) => {
    if (live.current?.session.id === id) return;
    const note = await store.get(id);
    if (!note) return void toast.error(t("This note is no longer available."));
    if (note.data.status === "TRASHED") return void toast.info(t("Take the note out of the trash to open it."));
    const start = async (now: LocalNote, secret = asSecret(now.data), keys?: KeyRing) => {
      await leave();
      if (keys) rings.current.set(id, keys);
      show({ session: await NoteSession.open(store, now, secret, keys, options) });
    };
    if (!isLocked(note)) return start(note);
    const ring = rings.current.get(id);
    if (ring && note.data.sealed && !note.blocked && ring.get(note.data.sealed)) return start(note, await ring.open(id, note.data.sealed), ring);
    setAsked({ type: "unlock", note, then: async (passphrase) => { const { keys, secret } = await unlockNote(store, id, passphrase); await start((await store.get(id)) ?? note, secret, keys); } });
  }, [store, leave, show, options, t]);

  const canCreate = info?.scopes[scope]?.canCreate ?? false;
  const begin = React.useCallback((what: NoteKind, start: { title?: string; content?: NoteNode; props?: Parameters<typeof writeProps>[1]; checklist?: boolean } = {}) => {
    void (async () => {
      await leave();
      const inFolder = folder && folder !== "none" ? { folder } : {};
      show({ session: NoteSession.fresh(store, { scope, kind: what, title: start.title, content: start.content, tags: label ? [label] : [], props: writeProps({}, { ...inFolder, ...start.props }) }, options), ...(start.checklist ? { start: "checklist" as const } : {}) });
    })();
  }, [leave, show, store, scope, folder, label, options]);
  const openFile = async (chosen: File) => perform(async () => {
    const found = await readFile(chosen);
    if (!found) throw new Error("Choose an HTML, text or Markdown file.");
    const id = crypto.randomUUID();
    const media = [];
    for (const { id: name, data } of found.pictures) { const { mime, bytes } = await preparePicture(bytesOfData(data)); media.push({ id: name, pageId: id, mime, bytes, lock: null }); }
    await store.create(scope, { title: found.title, content: found.content, sealed: null, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "document", props: {} }, { id, media });
    await open(id);
  });

  // What was open last time, and where.
  React.useEffect(() => {
    void store.getLocal<string[]>("tabs").then((saved) => { if (Array.isArray(saved)) setTabs((now) => [...new Set([...saved, ...now])]); });
    void store.getLocal<NoteKind>("section").then((saved) => { if (saved === "quick" || saved === "document") setKind(saved); });
    const wanted = new URLSearchParams(window.location.search).get("note");
    if (wanted) void open(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the notebook opens
  }, [store]);
  React.useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") live.current?.session.leave(); };
    const gone = () => live.current?.session.leave();
    window.addEventListener("pagehide", gone);
    document.addEventListener("visibilitychange", away);
    return () => { window.removeEventListener("pagehide", gone); document.removeEventListener("visibilitychange", away); void live.current?.session.close(); live.current = null; };
  }, []);
  const note = current ? (notes.find((one) => one.id === current.session.id) ?? null) : null;
  const saved = note !== null;
  React.useEffect(() => { if (saved && live.current) store.look(live.current.session.id); }, [saved, store]);
  // Thrown away, here or elsewhere: what was typed is saved first.
  const away = Boolean(current && (note ? note.data.status === "TRASHED" : !current.session.isNew));
  React.useEffect(() => { if (away) queueMicrotask(() => void close()); }, [away, close]);

  const goScope = (next: NotebookScope) => {
    void close();
    setScope(next); setFolder(null); setLabel(null); setQuery("");
    window.history.replaceState(null, "", PATHS[next]);
    keepPageOffline();
  };
  const goShelf = (nextShelf: Shelf, nextKind = kind) => { setShelf(nextShelf); setKind(nextKind); setFolder(null); setLabel(null); setFiling(false); void store.setLocal("section", nextKind); };

  /* -------------------------------------------------------- keyboard */
  const strip = tabs.flatMap((id) => { const one = notes.find((other) => other.id === id); return one ? (one.data.status !== "TRASHED" && one.scope === scope ? [{ id, title: shownOf(one).title }] : []) : current?.session.id === id && current.session.scope === scope ? [{ id, title: "" }] : []; });
  const closeTab = async (id: string) => {
    const at = strip.findIndex((tab) => tab.id === id);
    keepTabs((now) => now.filter((one) => one !== id));
    rings.current.delete(id);
    if (live.current?.session.id !== id) return;
    const next = strip[at + 1] ?? strip[at - 1];
    await close();
    if (next) await open(next.id);
  };
  const keys = React.useRef<(event: KeyboardEvent) => void>(() => {});
  React.useEffect(() => {
    keys.current = (event) => {
      if (asked || event.isComposing) return;
      const session = live.current?.session;
      const paper = session?.kind === "document" ? calls.current : null;
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || /^(input|textarea|select)$/i.test(event.target.tagName));
      const run = (work: () => void) => { event.preventDefault(); work(); };
      if (event.key === "?" && !typing && !event.ctrlKey && !event.metaKey) return run(() => setAsked({ type: "shortcuts" }));
      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        if (event.code === "KeyN" && canCreate) return run(() => begin("document"));
        if (event.code === "KeyW" && session?.kind === "document") return run(() => void closeTab(session.id));
        if ((event.key === "PageDown" || event.key === "PageUp") && strip.length && session) {
          const at = strip.findIndex((tab) => tab.id === session.id);
          return run(() => void open(strip[(at + (event.key === "PageDown" ? 1 : -1) + strip.length) % strip.length].id));
        }
        return;
      }
      if (event.key === "Escape" && bare && !typing) return run(() => setBare(false));
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      switch (event.key.toLowerCase()) {
        case "s": return run(() => { if (session) void session.save({ version: true }).then((done) => { if (done) toast.success(t("Saved.")); }); });
        case "f": if (paper) return run(() => paper.find()); break;
        case "p": if (paper) return run(() => paper.print()); break;
        case "k": if (paper) return run(() => paper.link()); break;
        case "e": if (session) return run(() => setAsked({ type: "export-open", session })); break;
        case "o": if (canCreate) return run(() => file.current?.click()); break;
        case "0": if (paper) return run(() => paper.zoom(0)); break;
        case "+": case "=": if (paper) return run(() => paper.zoom(1)); break;
        case "-": if (paper) return run(() => paper.zoom(-1)); break;
      }
    };
  });
  React.useEffect(() => {
    const press = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  /* ----------------------------------------------------- what is shown */
  const groups = React.useMemo(() => groupsAfter(info?.groups ?? [], ops), [info, ops]);
  const folders = groups.filter((group) => group.kind === "folder" && group.scope === scope);
  const mine = notes.filter((one) => one.scope === scope);
  const labels = [...new Set([...groups.filter((group) => group.kind === "label" && group.scope === scope).map((group) => group.name), ...mine.filter((one) => shelfOf(one) !== "trash").flatMap((one) => shownOf(one).tags)])].sort((a, b) => a.localeCompare(b));
  const filter: Filter = { scope, kind: shelf === "active" && !query.trim() ? kind : null, shelf, folder, label, query };
  const known = new Set(folders.map((one) => one.id));
  const visible = sortNotes(filterNotes(notes, filter, known), settings, locale);
  const started = [...drafts].flatMap((key) => { const place = readDraftKey(key); return place && place.scope === scope && place.id !== current?.session.id ? [{ key, ...place }] : []; });
  // Saved a moment before the page closed: nothing in it is new.
  React.useEffect(() => { for (const { key, id } of started) if (id && notes.some((one) => one.id === id)) void store.setDraft(key, null); });

  const notebook: Notebook = {
    ...snapshot, store, settings, setSetting, scope, groups, canCreate, busy, perform, ask: setAsked, open: (id) => void open(id), begin,
    keepAs: (target, change) => {
      if (target instanceof NoteSession && target.isNew) return target.setProps(writeProps(target.getProps(), change));
      void perform(() => store.edit(target.id, ({ data }) => ({ ...data, props: writeProps(data.props, change) })));
    },
  };
  const writing = current?.session.kind === "document" ? current.session : null;
  const count = (test: Partial<Filter>) => filterNotes(notes, { scope, kind: null, shelf: "active", folder: null, label: null, query: "", ...test }, known).length;
  const place = (on: boolean, Icon: typeof FileText, text: string, amount: number, go: () => void, color?: string) => (
    <li key={text}><button type="button" aria-current={on ? "true" : undefined} onClick={go}><Icon size={18} aria-hidden style={{ color }} /><span>{text}</span><span className="t-muted t-num">{amount}</span></button></li>
  );
  const plain = shelf === "active" && !folder && !label;
  const rail = (
    <>
      <ul>
        {place(plain && kind === "document", FileText, t("Documents"), count({ kind: "document" }), () => goShelf("active", "document"))}
        {place(plain && kind === "quick", StickyNote, t("Quick notes"), count({ kind: "quick" }), () => goShelf("active", "quick"))}
        {place(shelf === "archived", Archive, t("Archive"), count({ shelf: "archived" }), () => goShelf("archived"))}
        {place(shelf === "trash", Trash2, t("Trash"), count({ shelf: "trash" }), () => goShelf("trash"))}
      </ul>
      <div className="t-head"><h2>{t("Folders and labels")}</h2>{canCreate && <IconButton look="ghost" label={t("Edit folders and labels")} onClick={() => setAsked({ type: "groups" })}><Pencil size={16} /></IconButton>}</div>
      <ul>
        {folders.map((one) => place(folder === one.id, Folder, one.name, count({ folder: one.id, kind }), () => { setShelf("active"); setLabel(null); setFolder(one.id); setFiling(false); }, one.color))}
        {folders.length > 0 && place(folder === "none", Folder, t("In no folder"), count({ folder: "none", kind }), () => { setShelf("active"); setLabel(null); setFolder("none"); setFiling(false); })}
        {labels.map((one) => place(label === one, Tag, one, count({ label: one, kind }), () => { setShelf("active"); setFolder(null); setLabel(one); setFiling(false); }, groups.find((group) => group.kind === "label" && group.scope === scope && group.name === one)?.color))}
        {!folders.length && !labels.length && <li className="t-muted n-hint">{t("None yet")}</li>}
      </ul>
      <ul>
        {scope === "personal" && canCreate && <li><button type="button" onClick={() => { setFiling(false); setAsked({ type: "import" }); }}><Import size={18} aria-hidden /><span>{t("Import from NotePad Pro")}</span></button></li>}
        <li className="n-keyboard"><button type="button" onClick={() => setAsked({ type: "shortcuts" })}><Keyboard size={18} aria-hidden /><span>{t("Keyboard shortcuts")}</span></button></li>
      </ul>
    </>
  );
  const heading = shelf === "trash" ? t("Trash") : shelf === "archived" ? t("Archive") : folder === "none" ? t("In no folder") : (folders.find((one) => one.id === folder)?.name ?? label ?? (kind === "quick" ? t("Quick notes") : t("Documents")));
  const closed = info !== null && !info.scopes[scope];

  return (
    <NotebookContext.Provider value={notebook}>
      <ToolSurface title={t("Notebook")} back="/" bare={bare} onBack={writing ? () => void close() : undefined} status={<NotebookSync store={store} status={status} />}>
        <input ref={file} type="file" accept={OPENABLE} hidden data-testid="open-file" onChange={(event) => { const chosen = event.target.files?.[0]; event.target.value = ""; if (chosen) void openFile(chosen); }} />
        <DueReminders />
        {(writing || kind === "document") && shelf === "active" && strip.length > 0 && !bare && (
          <nav className="n-tabs" aria-label={t("Open documents")}>
            {strip.map((tab) => (
              <span key={tab.id} className="n-tab" data-on={writing?.id === tab.id ? "" : undefined}>
                <button type="button" aria-current={writing?.id === tab.id ? "true" : undefined} onClick={() => void open(tab.id)}>{tab.title || t("Untitled")}</button>
                <button type="button" aria-label={t("Close {title}", { title: tab.title || t("Untitled") })} title={t("Close")} onClick={() => void closeTab(tab.id)}><X size={14} aria-hidden /></button>
              </span>
            ))}
            {canCreate && <IconButton look="ghost" label={t("New document")} onClick={() => begin("document")}><Plus size={18} /></IconButton>}
          </nav>
        )}
        {writing ? <DocumentScreen key={writing.id} session={writing} note={note} bare={bare} setBare={setBare} register={register} onOpenFile={() => file.current?.click()} /> : (
          <div className="n-shelf">
            <nav className="n-rail" aria-label={t("Notebook sections")}>{rail}</nav>
            <div className="n-main">
              <div className="n-bar">
                <Segmented label={t("Notebook")} value={scope} onChange={goScope} options={[["personal", t("Personal")], ["family", t("Family")]]} />
                <div className="t-search"><Search size={18} aria-hidden /><input className="t-field" type="search" aria-label={t("Search notes")} placeholder={t("Search notes…")} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
                <Button className="n-filing" onClick={() => setFiling(true)}><SlidersHorizontal size={18} aria-hidden />{heading}</Button>
                <Menu label={t("Sort")} items={[...SORTS.map(([value, name]) => ({ label: t(name), on: settings.notebookSort === value, run: () => setSetting("notebookSort", value) })), "line", { label: t("Reverse the order"), on: settings.notebookReverse, run: () => setSetting("notebookReverse", !settings.notebookReverse) }]}><ArrowDownUp size={18} aria-hidden /></Menu>
                <IconButton look="ghost" label={settings.notebookView === "grid" ? t("Show as a list") : t("Show as a grid")} onClick={() => setSetting("notebookView", settings.notebookView === "grid" ? "list" : "grid")}>{settings.notebookView === "grid" ? <List size={18} /> : <LayoutGrid size={18} />}</IconButton>
              </div>
              <p className="t-muted">{scope === "personal" ? t("Private to you unless you share a note.") : t("Shared knowledge for the whole family.")}</p>
              {!status.onDevice && <p role="alert" className="t-note"><TriangleAlert size={18} aria-hidden />{t("This browser does not let Famora keep notes on this device. Stay connected until your changes are saved; private windows often do this.")}</p>}
              {closed && <p role="alert" className="t-note">{t("This notebook is not available to you right now.")}</p>}
              {started.map(({ key }) => (
                <p key={key} className="t-note" role="status">{t("You have a new note that was not saved.")}
                  <Button onClick={() => void perform(async () => { await leave(); const session = await NoteSession.draft(store, key, options); if (session) show({ session }); })}>{t("Continue")}</Button>
                  <Button look="danger" onClick={() => void store.setDraft(key, null)}>{t("Discard it")}</Button>
                </p>
              ))}
              {canCreate && shelf === "active" && (kind === "quick" ? <QuickAdd onDone={(id) => void open(id)} begin={begin} /> : (
                <div className="n-new">
                  <Button look="primary" onClick={() => begin("document")}><FilePlus2 size={18} aria-hidden />{t("New document")}</Button>
                  <Menu label={t("Start from a template")} className="t-btn" items={NOTE_TEMPLATES.slice(1).map((template) => ({ label: t(template.title), run: () => begin("document", { title: t(template.title), content: buildTemplate(template.key, t, formatDate(new Date(), suite, locale)) }) }))}>{t("From a template")}</Menu>
                  <Button onClick={() => file.current?.click()}><FolderOpen size={18} aria-hidden />{t("Open a file")}</Button>
                </div>
              ))}
              <div className="t-head"><h2>{query.trim() ? t("Found: {count}", { count: visible.length }) : heading}</h2>{shelf === "trash" && visible.some((one) => one.canDelete) && <Button look="danger" onClick={() => setAsked({ type: "empty-trash" })}>{t("Empty the trash")}</Button>}</div>
              {visible.length ? <div className={settings.notebookView === "grid" ? "n-grid" : "n-rows"}>{visible.map((one, index) => <NoteCard key={one.id} note={one} index={index} picture={picture} />)}</div> : (
                <p className="n-empty t-muted">{query.trim() ? t("No matching notes") : shelf === "trash" ? t("Trash is empty") : shelf === "archived" ? t("No archived notes") : kind === "quick" ? t("Quick notes are for lists, ideas and reminders.") : t("Documents are for longer texts, with pages and formatting.")}</p>
              )}
            </div>
          </div>
        )}
        {filing && <ToolDialog title={t("Notebook sections")} open onClose={() => setFiling(false)}><nav className="n-rail inside" aria-label={t("Notebook sections")}>{rail}</nav></ToolDialog>}
        {current?.session.kind === "quick" && <QuickEditor key={current.session.id} session={current.session} note={note} start={current.start} onClose={() => void close()} />}
        {asked && <Asked ask={asked} session={current?.session ?? null} closeNote={close} onClose={() => setAsked(null)} />}
      </ToolSurface>
    </NotebookContext.Provider>
  );
}

function Asked({ ask, session, closeNote, onClose }: { ask: Ask; session: NoteSession | null; closeNote: () => Promise<void>; onClose: () => void }) {
  const t = useT();
  const { store, notes, scope } = useNotebook();
  const own = "note" in ask && session?.id === ask.note.id ? session : null;
  const latest = "note" in ask ? (notes.find((note) => note.id === ask.note.id) ?? ask.note) : null;
  switch (ask.type) {
    case "history": return <HistoryDialog note={latest!} session={own} onClose={onClose} />;
    case "share": return <ShareDialog note={latest!} onClose={onClose} />;
    case "export": return <ExportDialog note={latest!} session={own} onClose={onClose} />;
    case "export-open": return <ExportDialog note={null} session={ask.session} onClose={onClose} />;
    case "folder": return <FolderDialog target={latest!} onClose={onClose} />;
    case "folder-open": return <FolderDialog target={ask.session} onClose={onClose} />;
    case "labels": return <LabelsDialog target={latest!} onClose={onClose} />;
    case "labels-open": return <LabelsDialog target={ask.session} onClose={onClose} />;
    case "reminder": return <ReminderDialog target={latest!} onClose={onClose} />;
    case "reminder-open": return <ReminderDialog target={ask.session} onClose={onClose} />;
    case "groups": return <GroupsDialog onClose={onClose} />;
    case "import": return <ImportDialog onClose={onClose} />;
    case "shortcuts": return <ShortcutsDialog onClose={onClose} />;
    case "unlock": return <UnlockDialog name={shownOf(ask.note).title} onClose={onClose} onUnlock={async (passphrase) => { await ask.then(passphrase); onClose(); }} />;
    case "lock": return <LockDialog name={ask.note.data.title} onClose={onClose} onLock={async (passphrase, label) => {
      // An open editor would hold on to the readable words.
      if (own) await closeNote();
      const done = await lockNote(store, ask.note.id, passphrase, label, versions);
      onClose();
      if (done) toast.success(t("The note is locked."));
      else toast.warning(t("The note is locked on this device. It is locked everywhere once this device is connected again."));
    }} />;
    case "remove-lock": return <UnlockDialog name={shownOf(ask.note).title} onClose={onClose} onUnlock={async (passphrase) => {
      const { keys } = await unlockNote(store, ask.note.id, passphrase);
      if (own) await closeNote();
      await removeLock(store, ask.note.id, keys, versions);
      onClose();
    }} />;
    case "erase": return <ConfirmDialog title={t("Delete for good?")} text={t("“{title}” and its history are deleted for everyone who can see it. This cannot be undone.", { title: shownOf(ask.note).title })} action={t("Delete for good")} onDone={() => store.run({ op: "erase", pageId: ask.note.id })} onClose={onClose} />;
    case "empty-trash": {
      const gone = notes.filter((note) => note.scope === scope && shelfOf(note) === "trash" && note.canDelete);
      return <ConfirmDialog title={t("Empty the trash?")} text={t("Notes that are deleted for good: {count}. This cannot be undone.", { count: gone.length })} action={t("Empty the trash")} onDone={() => store.run(...gone.map((note) => ({ op: "erase" as const, pageId: note.id })))} onClose={onClose} />;
    }
  }
}

function QuickAdd({ onDone, begin }: { onDone: (id: string) => void; begin: (kind: NoteKind, start?: { content?: NoteNode; checklist?: boolean }) => void }) {
  const t = useT();
  const { store, scope, perform } = useNotebook();
  const files = React.useRef<HTMLInputElement>(null);
  const voice = useVoice((words) => begin("quick", { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: words }] }] } }), true);
  const add = (file: File) => void perform(async () => {
    const id = crypto.randomUUID();
    const media = crypto.randomUUID();
    const picture = await preparePicture(new Uint8Array(await file.arrayBuffer()));
    await store.create(scope, { title: file.name.replace(/\.[^.]+$/, "").slice(0, 200).trim() || t("Picture"), content: { type: "doc", content: [{ type: "image", attrs: { media } }, { type: "paragraph" }] }, sealed: null, tags: [], status: "ACTIVE", isPinned: false, isFavorite: false, kind: "quick", props: {} }, { id, media: [{ id: media, pageId: id, ...picture, lock: null }] });
    onDone(id);
  });
  return (
    <div className="n-new n-take">
      <button type="button" className="n-takenote" onClick={() => begin("quick")}>{t("Take a note…")}</button>
      <IconButton look="ghost" label={t("New checklist")} onClick={() => begin("quick", { checklist: true })}><ListChecks size={20} /></IconButton>
      <IconButton look="ghost" label={t("New note with a picture")} onClick={() => files.current?.click()}><ImagePlus size={20} /></IconButton>
      {voice.possible && <IconButton look="ghost" label={voice.listening ? t("Stop listening") : t("New note by voice")} aria-pressed={voice.listening} onClick={voice.toggle}><Mic size={20} /></IconButton>}
      <input ref={files} type="file" accept="image/*" hidden onChange={(event) => { const chosen = event.target.files?.[0]; event.target.value = ""; if (chosen) add(chosen); }} />
    </div>
  );
}

/** Reminders whose time has come, also when it came while Famora was closed. */
function DueReminders() {
  const t = useT();
  const when = useWhen();
  const { store, notes, keepAs, open } = useNotebook();
  const [away, setAway] = React.useState<PutAway | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const told = React.useRef(new Set<string>());
  React.useEffect(() => { void store.getLocal<PutAway>("reminded").then((saved) => setAway(saved ?? {}), () => setAway({})); }, [store]);
  const { due, next } = React.useMemo(() => reminders(notes, away ?? {}, now), [notes, away, now]);
  React.useEffect(() => {
    const wait = waitFor(next, Date.now());
    const look = () => setNow(Date.now());
    const timer = wait === null ? undefined : window.setTimeout(look, wait + 50);
    document.addEventListener("visibilitychange", look);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", look); };
  }, [next, now]);
  React.useEffect(() => {
    if (!away) return;
    for (const { note, at } of due) {
      const key = `${note.id}:${at}`;
      if (told.current.has(key)) continue;
      told.current.add(key);
      // A locked note's name is the one chosen to be seen.
      if (document.hidden && "Notification" in window && Notification.permission === "granted") try { new Notification(t("Reminder"), { body: shownOf(note).title, tag: key }); } catch { /* Some phones only allow it from a service worker. */ }
    }
  }, [due, away, t]);
  if (!away || !due.length) return null;
  const putAway = ({ note, at }: Reminder) => {
    const following = { ...Object.fromEntries(Object.entries(away).filter(([id]) => notes.some((one) => one.id === id))), [note.id]: at };
    setAway(following);
    void store.setLocal("reminded", following);
    // A family note's reminder stays for the others.
    if (note.scope === "personal" && note.role === "owner") keepAs(note, { reminded: at });
  };
  return (
    <ul className="n-due" aria-label={t("Reminders")} data-testid="due-reminders">
      {due.slice(0, 5).map((one) => (
        <li key={one.note.id} role="alert"><Bell size={18} aria-hidden /><span><b>{shownOf(one.note).title}</b> <span className="t-muted">{when(one.at)}</span></span>
          <Button onClick={() => { putAway(one); open(one.note.id); }}>{t("Open")}</Button>
          {(one.note.role === "owner" || one.note.role === "editor") && <Menu label={t("Remind me later")} className="t-btn" items={([[10, t("In 10 minutes")], [60, t("In an hour")], [1440, t("Tomorrow")]] as const).map(([minutes, text]) => ({ label: text, run: () => keepAs(one.note, { remind: Date.now() + minutes * 60_000, reminded: null }) }))}>{t("Later")}</Menu>}
          <Button onClick={() => putAway(one)}>{t("Done")}</Button>
        </li>
      ))}
    </ul>
  );
}

/** Where the member's changes are: only here, on their way, or saved. */
function NotebookSync({ store, status: { sync, pending, problems, message } }: { store: NoteStore; status: NoteStatus }) {
  const t = useT();
  const [Icon, text] =
    sync === "offline" ? [CloudOff, pending ? t("Offline. Changes waiting on this device: {count}.", { count: pending }) : t("Offline. Your notes still work.")]
    : sync === "signed-out" ? [LogIn, t("Sign in again to save to your account.")]
    : sync === "error" ? [TriangleAlert, message ? t(message) : t("Not saved to your account yet. Tap to try again.")]
    : problems ? [TriangleAlert, t("Notes that need your attention: {count}.", { count: problems })]
    : pending ? [CloudUpload, t("Saving…")]
    : sync === "syncing" ? [RefreshCw, t("Syncing…")]
    : [Check, t("Up to date")];
  if (sync === "signed-out") return <a href="/login" className="t-btn ghost" title={text}><Icon size={18} aria-hidden />{t("Sign in")}</a>;
  return (
    <button type="button" data-testid="note-sync" title={text} onClick={() => void store.sync()} className="t-btn ghost n-sync">
      <Icon size={18} aria-hidden /><span role="status">{text}</span>
    </button>
  );
}
