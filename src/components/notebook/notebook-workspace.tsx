"use client";
import dynamic from "next/dynamic";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ZodError } from "zod";
import {
  Archive,
  BookOpen,
  Check,
  CloudOff,
  CloudUpload,
  History,
  Lock,
  LockOpen,
  LogIn,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  TriangleAlert,
  Users,
} from "lucide-react";
import {
  normalizeNoteContent,
  noteContentSchema,
  noteTagsSchema,
  noteTemplates,
  noteText,
  noteTitleSchema,
  type NoteNode,
  type NotebookScope,
} from "@/lib/notebook";
import { textDocument } from "@/lib/workspace";
import {
  getNoteHistory,
  readableVersions,
  sealVersions,
  shareNote,
} from "@/server/actions/notebook-workspace";
import { asSecret, canEditNote, type LocalNote, type NoteFields, type NoteRole } from "@/lib/notes/records";
import { isLocked, lockNote, removeLock, saveNoteEdit, unlockNote } from "@/lib/notes/locked";
import { sealNote, KeyRing, type NoteSecret, type Sealed } from "@/lib/notes/seal";
import { isSealed, type NoteStatus, type NoteStore } from "@/lib/notes/store";
import { useNotes, useNoteStore } from "@/components/notebook/use-notes";
import { LockDialog, UnlockDialog } from "@/components/notebook/note-lock";
import { StatusLabel } from "@/components/core/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/lib/i18n/client";

function EditorLoading() {
  const t = useT();
  return (
    <div
      className="min-h-[380px] animate-pulse rounded-2xl bg-muted/50"
      aria-label={t("Preparing editor")}
    />
  );
}

/** Offline before the editor was ever fetched: say so instead of breaking the page. */
function EditorMissing() {
  const t = useT();
  return <p role="alert" className="rounded-2xl border border-border p-5 text-sm">{t("The editor could not be loaded. Connect to the internet and reload the page; your notes are safe.")}</p>;
}

// One loader for both uses: the bundler gives a second import() a file of its own.
const loadEditor = () => import("@/components/notebook/rich-note-editor").then(({ default: Editor }) => Editor);
const RichNoteEditor = dynamic(
  () => loadEditor().catch(() => EditorMissing),
  {
    ssr: false,
    loading: () => <EditorLoading />,
  },
);

type Shelf = "active" | "pinned" | "archived" | "trash";
const shelves: { key: Shelf; label: string }[] = [
  { key: "active", label: "All notes" },
  { key: "pinned", label: "Pinned" },
  { key: "archived", label: "Archived" },
  { key: "trash", label: "Trash" },
];

type Draft = {
  note: LocalNote | null;
  /** The keys of a locked note, while it is open. */
  keys?: KeyRing;
  /** What the note said when it was opened. */
  opened: NoteSecret;
  title: string;
  tags: string;
  content: NoteNode;
  /** Typed earlier and never saved. */
  restored: boolean;
  touched: boolean;
};
type Version = { id: string; content: unknown; sealed: Sealed | null; createdAt: string };
const splitTags = (tags: string) => tags.split(",").map((tag) => tag.trim()).filter(Boolean);

/** What may be shown of a note: a locked one only has the name it was given. */
function shownOf(note: LocalNote): NoteFields {
  return note.blocked?.fields.sealed ? note.blocked.fields : note.data;
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

async function keepTyping(store: NoteStore, key: string, { note, keys, opened, title, tags, content }: Draft) {
  const now: NoteSecret = { title, tags: splitTags(tags), content };
  // A lock only opens onto a valid note, so half-typed parts are made to fit.
  const lock = note?.data.sealed && keys?.get(note.data.sealed);
  await store.setDraft(key, lock
    ? { opened: await sealNote(lock, note.id, opened), now: await sealNote(lock, note.id, { content, title: title.trim().slice(0, 200) || opened.title, tags: now.tags.slice(0, 20).map((tag) => tag.slice(0, 40)) }) }
    : { opened, now });
}

const byNewest = (a: LocalNote, b: LocalNote) =>
  Number(b.data.isPinned) - Number(a.data.isPinned) || b.updatedAt.localeCompare(a.updatedAt);

export function NotebookWorkspace({ userId, scope }: { userId: string; scope: NotebookScope }) {
  const t = useT();
  const personal = scope === "personal";
  const store = useNoteStore(userId);
  const { notes, drafts, info, status } = useNotes(store);
  const pages = useMemo(() => notes.filter((note) => note.scope === scope).sort(byNewest), [notes, scope]);
  const canCreate = info?.scopes[scope]?.canCreate ?? false;
  const members = info?.members ?? [];
  const [shelf, setShelf] = useState<Shelf>("active");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftError, setDraftError] = useState("");
  const [historyFor, setHistoryFor] = useState<LocalNote | null>(null);
  const [historyKeys, setHistoryKeys] = useState<{ keys: KeyRing; texts: Record<string, NoteSecret> } | null>(null);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [shareId, setShareId] = useState<string | null>(null);
  const [unlock, setUnlock] = useState<{ name: string; run: (passphrase: string) => Promise<void> } | null>(null);
  const [locking, setLocking] = useState<LocalNote | null>(null);
  const [pending, setPending] = useState(false);
  const titleId = useId();
  const tagsId = useId();
  const shareFor = pages.find((page) => page.id === shareId) ?? null;

  // The editor is a separate file: fetch it while there is a connection.
  useEffect(() => void loadEditor().catch(() => {}), []);

  /** Runs a change and says so when it fails. */
  async function perform(work: () => Promise<unknown>, onError: (message: string) => void = (message) => toast.error(message)) {
    setPending(true);
    try {
      await work();
      return true;
    } catch (error) {
      onError(t(messageOf(error)));
      return false;
    } finally {
      setPending(false);
    }
  }

  const counts = useMemo(
    () => ({
      active: pages.filter((p) => p.data.status === "ACTIVE").length,
      pinned: pages.filter((p) => p.data.status === "ACTIVE" && p.data.isPinned).length,
      archived: pages.filter((p) => p.data.status === "ARCHIVED").length,
      trash: pages.filter((p) => p.data.status === "TRASHED").length,
    }),
    [pages],
  );

  const visible = pages.filter((page) => {
    const { status: place, isPinned } = page.data;
    const onShelf =
      shelf === "trash"
        ? place === "TRASHED"
        : shelf === "archived"
          ? place === "ARCHIVED"
          : place === "ACTIVE" && (shelf !== "pinned" || isPinned);
    if (!onShelf) return false;
    if (!query) return true;
    const { title, tags, content } = shownOf(page);
    return `${title} ${tags.join(" ")} ${noteText(content)}`
      .toLowerCase()
      .includes(query.toLowerCase());
  });

  // What is typed is kept on this device every moment, encrypted if the note is.
  const draftKey = draft?.note?.id ?? `new:${scope}`;
  const typing = useRef<{ saved: Promise<unknown>; over: boolean }>({ saved: Promise.resolve(), over: true });
  useEffect(() => {
    if (!store || !draft?.touched) return;
    const keep = () => {
      if (!typing.current.over) typing.current.saved = typing.current.saved.then(() => keepTyping(store, draftKey, draft)).catch(() => {});
    };
    const timer = window.setTimeout(keep, 400);
    // Closing the editor or leaving the page does not wait for the timer.
    window.addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", keep);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", keep);
      document.removeEventListener("visibilitychange", keep);
    };
  }, [store, draft, draftKey]);
  function closeEditor() {
    if (store && draft?.touched) typing.current.saved = typing.current.saved.then(() => keepTyping(store, draftKey, draft)).catch(() => {});
    typing.current.over = true;
    setDraft(null);
  }
  async function dropDraft() {
    typing.current.over = true;
    await typing.current.saved;
    await store?.setDraft(draftKey, null);
  }

  async function showEditor(note: LocalNote | null, opened: NoteSecret, keys?: KeyRing) {
    setDraftError("");
    let start = opened;
    let from = opened;
    let restored = false;
    const kept = await store?.getDraft(note?.id ?? `new:${scope}`);
    if (kept) {
      const open = async (value: NoteSecret | Sealed) => (isSealed(value) ? keys!.open(note!.id, value) : value);
      try {
        start = await open(kept.now);
        from = kept.opened ? await open(kept.opened) : opened;
        restored = true;
      } catch {
        // Encrypted with an earlier passphrase: the saved note is all there is.
      }
    }
    typing.current.over = false;
    setDraft({ note, keys, opened: from, title: start.title, tags: start.tags.join(", "), content: start.content, restored, touched: false });
  }

  function openNew(template = noteTemplates[0]) {
    const body = template.body
      .split("\n")
      .map((line) => (line.trim() ? t(line) : ""))
      .join("\n");
    void showEditor(null, {
      title: template.body ? t(template.title) : "",
      tags: [],
      content: textDocument(body),
    });
  }

  function openNote(note: LocalNote) {
    if (!store) return;
    if (!isLocked(note)) return void showEditor(note, asSecret(note.data));
    setUnlock({
      name: shownOf(note).title,
      run: async (passphrase) => {
        const { keys, secret } = await unlockNote(store, note.id, passphrase);
        await showEditor((await store.get(note.id)) ?? note, secret, keys);
        setUnlock(null);
      },
    });
  }

  function save() {
    if (!draft || !store) return;
    const current = draft;
    void perform(async () => {
      const typed: NoteSecret = {
        title: noteTitleSchema.parse(current.title),
        tags: noteTagsSchema.parse(splitTags(current.tags)),
        content: noteContentSchema.parse(current.content),
      };
      if (current.note) {
        if (await saveNoteEdit(store, current.note.id, current.opened, typed, current.keys))
          toast.info(t("This note also changed on another device. Both versions were kept."));
      } else await store.create(scope, { ...typed, sealed: null, status: "ACTIVE", isPinned: false, isFavorite: false });
      await dropDraft();
      setDraft(null);
    }, (message) => {
      setDraftError(message);
      toast.error(message);
    });
  }

  function change(page: LocalNote, operation: "pin" | "archive" | "trash" | "restore") {
    void perform(() => store!.edit(page.id, ({ data }) => ({
      ...data,
      ...(operation === "pin" ? { isPinned: !data.isPinned }
        : { status: operation === "archive" ? "ARCHIVED" as const : operation === "trash" ? "TRASHED" as const : "ACTIVE" as const }),
    })));
  }

  async function openHistory(page: LocalNote) {
    setHistoryFor(page);
    setHistoryKeys(null);
    setVersions(null);
    setHistoryError("");
    // The newest edit makes the newest version: send it first.
    await store?.sync();
    const result = await getNoteHistory(scope, page.id).catch(() => null);
    if (result?.data) setVersions(result.data);
    else setHistoryError(t(result?.error ?? "Could not load the history for this note."));
  }

  function openVersions(page: LocalNote, list: Version[]) {
    setUnlock({
      name: shownOf(page).title,
      run: async (passphrase) => {
        const keys = new KeyRing();
        const texts: Record<string, NoteSecret> = {};
        let failure: unknown;
        for (const version of list) {
          if (!version.sealed) continue;
          try { texts[version.id] = await keys.open(page.id, version.sealed, passphrase); } catch (error) { failure = error; }
        }
        if (!Object.keys(texts).length) throw failure;
        // Needed to encrypt the note again after a version is put back.
        if (page.data.sealed) await keys.open(page.id, page.data.sealed, passphrase);
        setHistoryKeys({ keys, texts });
        setUnlock(null);
      },
    });
  }

  function restore(version: Version) {
    const page = historyFor;
    if (!page || !store) return;
    void perform(async () => {
      const content = version.sealed ? historyKeys!.texts[version.id].content : normalizeNoteContent(version.content);
      await store.edit(page.id, async ({ data }) => {
        if (!data.sealed) return { ...data, content };
        const secret = await historyKeys!.keys.open(page.id, data.sealed);
        return { ...data, sealed: await sealNote(historyKeys!.keys.get(data.sealed)!, page.id, { ...secret, content }) };
      });
      setHistoryFor(null);
    }, setHistoryError);
  }

  function share(page: LocalNote, memberId: string, value: string) {
    void perform(async () => {
      const result = await shareNote({ id: page.id, memberId, role: value === "none" ? null : (value as Exclude<NoteRole, "owner">) });
      if (result.error) throw new Error(result.error);
      await store?.sync();
    });
  }

  async function lock(page: LocalNote, passphrase: string, label: string) {
    const done = await lockNote(store!, page.id, passphrase, label, {
      readable: async (id) => {
        const result = await readableVersions(id);
        if (!result.data) throw new Error(result.error);
        return result.data;
      },
      seal: async (id, sealed) => {
        const result = await sealVersions(id, sealed);
        if (result.error) throw new Error(result.error);
      },
    });
    setLocking(null);
    if (done) toast.success(t("The note is locked."));
    else toast.warning(t("The note is locked on this device. It is locked everywhere once this device is connected again."));
  }

  function unlockForGood(page: LocalNote) {
    if (!store) return;
    setUnlock({
      name: shownOf(page).title,
      run: async (passphrase) => {
        const { keys } = await unlockNote(store, page.id, passphrase);
        await removeLock(store, page.id, keys);
        setUnlock(null);
      },
    });
  }

  if (!store || (!info && !pages.length && status.sync === "syncing")) return <NotebookLoading />;

  const title = personal ? t("Personal Notebook") : t("Family Notebook");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {personal ? (
            <Lock
              className="mt-2 h-5 w-5 shrink-0 text-muted-foreground"
              strokeWidth={1.75}
              aria-hidden
            />
          ) : (
            <BookOpen
              className="mt-2 h-5 w-5 shrink-0 text-muted-foreground"
              strokeWidth={1.75}
              aria-hidden
            />
          )}
          <div className="min-w-0">
            <h1 className="text-[26px] font-medium leading-tight sm:text-[28px]">
              {title}
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {personal
                ? t("Private to you unless you share a note.")
                : t("Shared knowledge for the whole family.")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <NotebookSync store={store} status={status} />
          {canCreate ? (
            <Button className="h-11" onClick={() => openNew()}>
              <Plus aria-hidden />
              {t("Add new")}</Button>
          ) : null}
        </div>
      </div>
      {!status.onDevice ? (
        <p role="alert" className="rounded-xl border border-border bg-muted/50 p-3 text-sm">
          {t("This browser does not let Famora keep notes on this device. Stay connected until your changes are saved; private windows often do this.")}
        </p>
      ) : null}
      {drafts.has(`new:${scope}`) && !draft && canCreate ? (
        <p className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/50 p-3 text-sm" role="status">
          {t("You have a new note that was not saved.")}
          <Button variant="outline" size="sm" onClick={() => openNew()}>{t("Continue")}</Button>
        </p>
      ) : null}

      {/* Index tabs: the notebook's page-tab signature */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border">
        <div
          className="-mb-px flex gap-1 overflow-x-auto"
          role="tablist"
          aria-label={t("Notebook sections")}
        >
          {shelves.map((item) => {
            const active = shelf === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setShelf(item.key)}
                className={cn(
                  "flex h-9 shrink-0 items-center gap-1.5 rounded-t-lg border border-b-0 px-3 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-border bg-card font-medium text-foreground shadow-[inset_0_2px_0_var(--primary)]"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {t(item.label)}
                <span className="text-xs tabular-nums text-muted-foreground">
                  {counts[item.key]}
                </span>
              </button>
            );
          })}
        </div>
        <div className="relative mb-2 w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            className="pl-9"
            aria-label={t("Search {title}", { title })}
            placeholder={t("Search notes…")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      {!visible.length ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-14 text-center">
          <p className="text-[15px] font-medium">
            {query
              ? t("No matching notes")
              : shelf === "trash"
                ? t("Trash is empty")
                : shelf === "archived"
                  ? t("No archived notes")
                  : shelf === "pinned"
                    ? t("No pinned notes")
                    : t("No notes yet")}
          </p>
          {!query && shelf === "active" && canCreate ? (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {noteTemplates.map((template) => (
                <Button
                  key={template.title}
                  variant="outline"
                  size="sm"
                  onClick={() => openNew(template)}
                >
                  {t(template.title)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((page) => {
            const shown = shownOf(page);
            const locked = isLocked(page);
            const canEdit = canEditNote(page.role) && page.readable;
            const canOrganize = personal ? page.role === "owner" : canEdit;
            const text = locked ? "" : noteText(shown.content);
            const trashed = shown.status === "TRASHED";
            return (
              <article
                key={page.id}
                className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card"
              >
                <div className="flex items-start gap-2 px-5 pt-5">
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-[15px] font-medium leading-snug">
                      {shown.title}
                    </h2>
                    <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">
                      {t("Edited")}{" "}
                      <time dateTime={page.updatedAt}>
                        {dateFormat.format(new Date(page.updatedAt))}
                      </time>
                    </p>
                  </div>
                  {locked ? (
                    <Lock
                      className="mt-1 h-4 w-4 shrink-0 text-muted-foreground"
                      aria-label={t("Locked")}
                    />
                  ) : null}
                  {shown.isPinned ? (
                    <Pin
                      className="mt-1 h-4 w-4 shrink-0 text-primary"
                      aria-label={t("Pinned")}
                    />
                  ) : null}
                </div>
                <p className="ruled-surface mx-5 mt-3 line-clamp-5 min-h-[5.25rem] whitespace-pre-wrap break-words text-sm text-foreground/85">
                  {text || (
                    <span className="text-muted-foreground">{locked ? t("This note is locked.") : t("Empty note")}</span>
                  )}
                </p>
                <NoteNotices store={store} note={page} unsaved={drafts.has(page.id)} onUnlock={() => openNote(page)} />
                {shown.tags.length || page.isShared || (personal && page.role !== "owner") ? (
                  <div className="flex flex-wrap gap-1.5 px-5 pt-3">
                    {personal && page.role !== "owner" ? (
                      <StatusLabel tone="accent">{t("Shared with you")}</StatusLabel>
                    ) : page.isShared ? (
                      <StatusLabel tone="accent">{t("Shared")}</StatusLabel>
                    ) : null}
                    {shown.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}
                <div className="mt-auto flex flex-wrap items-center gap-1 px-4 pb-4 pt-4">
                  {!trashed && canEdit ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-11"
                      onClick={() => openNote(page)}
                    >
                      {locked ? t("Unlock") : t("Edit")}</Button>
                  ) : null}
                  {!trashed && page.rev > 0 && (canEdit || !personal) ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-11"
                      onClick={() => openHistory(page)}
                    >
                      {t("History")}</Button>
                  ) : null}
                  <div className="ml-auto flex items-center">
                    {shown.status === "ACTIVE" && canOrganize ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="h-11 w-11 text-muted-foreground"
                        aria-label={shown.isPinned ? t("Unpin note") : t("Pin note")}
                        title={shown.isPinned ? t("Unpin") : t("Pin")}
                        disabled={pending}
                        onClick={() => change(page, "pin")}
                      >
                        {shown.isPinned ? <PinOff /> : <Pin />}
                      </Button>
                    ) : null}
                    {personal && page.role === "owner" && !trashed && page.readable && (locked || !page.isShared) ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="h-11 w-11 text-muted-foreground"
                        aria-label={locked ? t("Remove the lock") : t("Lock note")}
                        title={locked ? t("Remove the lock") : t("Lock note")}
                        disabled={pending}
                        onClick={() => (locked ? unlockForGood(page) : setLocking(page))}
                      >
                        {locked ? <LockOpen /> : <Lock />}
                      </Button>
                    ) : null}
                    {personal && page.role === "owner" && !trashed && !locked && page.rev > 0 ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="h-11 w-11 text-muted-foreground"
                        aria-label={t("Share note")}
                        title={t("Share")}
                        onClick={() => setShareId(page.id)}
                      >
                        <Share2 />
                      </Button>
                    ) : null}
                    {shown.status === "ACTIVE" && canOrganize ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="h-11 w-11 text-muted-foreground"
                        aria-label={t("Archive note")}
                        title={t("Archive")}
                        disabled={pending}
                        onClick={() => change(page, "archive")}
                      >
                        <Archive />
                      </Button>
                    ) : null}
                    {(shown.status === "ARCHIVED" && canOrganize) || (trashed && page.canDelete) ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="h-11 w-11 text-muted-foreground"
                        aria-label={t("Restore note")}
                        title={t("Restore")}
                        disabled={pending}
                        onClick={() => change(page, "restore")}
                      >
                        <RotateCcw />
                      </Button>
                    ) : null}
                    {!trashed && page.canDelete ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="h-11 w-11 text-muted-foreground hover:text-destructive"
                        aria-label={t("Move note to trash")}
                        title={t("Move to trash")}
                        disabled={pending}
                        onClick={() => change(page, "trash")}
                      >
                        <Trash2 />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Editor */}
      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          // Closing keeps what was typed; only Cancel throws it away.
          if (!open && !pending) closeEditor();
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{draft?.note ? t("Edit note") : t("New note")}</DialogTitle>
            <DialogDescription>
              {personal
                ? t("Personal notes stay private unless you share them.")
                : t("Family notes are visible to members who can read the notebook.")}
            </DialogDescription>
          </DialogHeader>
          {draft?.restored ? (
            <p role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/50 p-3 text-sm">
              {t("This is what you typed before without saving it.")}
              <Button type="button" variant="outline" size="sm" onClick={() => void (async () => {
                const { note, keys } = draft;
                await dropDraft();
                setDraft(null);
                if (!note) return;
                const newest = (await store.get(note.id)) ?? note;
                await showEditor(newest, newest.data.sealed ? await keys!.open(note.id, newest.data.sealed) : asSecret(newest.data), keys);
              })()}>{t("Discard it")}</Button>
            </p>
          ) : null}
          {draftError ? (
            <p role="alert" className="text-sm text-destructive">
              {draftError}
            </p>
          ) : null}
          {draft ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                <div className="space-y-1.5">
                  <label htmlFor={titleId} className="text-sm font-medium">
                    {t("Title")}</label>
                  <Input
                    id={titleId}
                    required
                    maxLength={200}
                    value={draft.title}
                    onChange={(event) =>
                      setDraft({ ...draft, title: event.target.value, touched: true })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor={tagsId} className="text-sm font-medium">
                    {t("Tags")}</label>
                  <Input
                    id={tagsId}
                    placeholder={t("school, travel")}
                    value={draft.tags}
                    onChange={(event) =>
                      setDraft({ ...draft, tags: event.target.value, touched: true })
                    }
                  />
                </div>
              </div>
              <RichNoteEditor
                key={draft.note?.id ?? "new"}
                content={draft.content}
                editable
                onChange={(content) =>
                  setDraft((current) => (current ? { ...current, content, touched: true } : current))
                }
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void dropDraft().then(() => setDraft(null))}
                  disabled={pending}
                >
                  {t("Cancel")}</Button>
                <Button type="submit" loading={pending}>
                  {t("Save")}</Button>
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* History */}
      <Dialog
        open={historyFor !== null}
        onOpenChange={(open) => {
          if (!open) { setHistoryFor(null); setHistoryKeys(null); }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-muted-foreground" aria-hidden />
              {t("History")}</DialogTitle>
            <DialogDescription>{historyFor ? shownOf(historyFor).title : null}</DialogDescription>
          </DialogHeader>
          {historyError ? (
            <p role="alert" className="text-sm text-destructive">
              {historyError}
            </p>
          ) : null}
          {versions === null && !historyError ? (
            <p className="text-sm text-muted-foreground">{t("Loading versions…")}</p>
          ) : null}
          {versions?.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No earlier versions yet. A version is saved each time the note changes.")}</p>
          ) : null}
          {historyFor && !historyKeys && versions?.some((version) => version.sealed) ? (
            <Button variant="outline" className="h-11" onClick={() => openVersions(historyFor, versions)}>
              <LockOpen aria-hidden />{t("Unlock earlier versions")}
            </Button>
          ) : null}
          <ol className="space-y-3">
            {versions?.map((version) => (
              <li
                key={version.id}
                className="rounded-xl border border-border p-4"
              >
                <p className="text-[13px] tabular-nums text-muted-foreground">
                  <time dateTime={version.createdAt}>
                    {timeFormat.format(new Date(version.createdAt))}
                  </time>
                </p>
                <p className="mt-2 line-clamp-6 whitespace-pre-wrap break-words text-sm">
                  {version.sealed && !historyKeys?.texts[version.id]
                    ? historyKeys ? t("Encrypted with another passphrase.") : t("Encrypted")
                    : noteText(version.sealed ? historyKeys!.texts[version.id].content : version.content) || t("Empty note")}
                </p>
                {historyFor && canEditNote(historyFor.role) && (!version.sealed || historyKeys?.texts[version.id]) && !(historyFor.data.sealed && !historyKeys) ? (
                  <Button
                    className="mt-3"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() => restore(version)}
                  >
                    {t("Restore this version")}</Button>
                ) : null}
              </li>
            ))}
          </ol>
        </DialogContent>
      </Dialog>

      {/* Sharing (personal notes, owner only) */}
      <Dialog
        open={shareFor !== null}
        onOpenChange={(open) => {
          if (!open) setShareId(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" aria-hidden />
              {t("Share note")}</DialogTitle>
            <DialogDescription>{shareFor ? shownOf(shareFor).title : null}</DialogDescription>
          </DialogHeader>
          {members.length ? (
            <ul className="divide-y divide-border">
              {members.map((member) => {
                const grant = shareFor?.shares.find(
                  (s) => s.memberId === member.id,
                );
                const value = grant?.role ?? "none";
                return (
                  <li
                    key={member.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <span className="truncate text-sm">{member.name}</span>
                    <select
                      aria-label={t("Access for {name}", { name: member.name })}
                      className="h-11 rounded-md border border-input bg-card px-2 text-sm"
                      value={value}
                      disabled={pending}
                      onChange={(event) =>
                        shareFor && share(shareFor, member.id, event.target.value)
                      }
                    >
                      <option value="none">{t("Not shared")}</option>
                      <option value="viewer">{t("Can view")}</option>
                      {value === "commenter" ? <option value="commenter">{t("Can comment")}</option> : null}
                      <option value="editor">{t("Can edit")}</option>
                    </select>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("There are no other active family members to share with.")}</p>
          )}
        </DialogContent>
      </Dialog>
      {unlock ? <UnlockDialog name={unlock.name} onUnlock={unlock.run} onClose={() => setUnlock(null)} /> : null}
      {locking ? <LockDialog name={locking.data.title} onLock={(passphrase, label) => lock(locking, passphrase, label)} onClose={() => setLocking(null)} /> : null}
    </div>
  );
}

const messageOf = (error: unknown) =>
  error instanceof ZodError ? (error.issues[0]?.message ?? "Invalid note.")
    : error instanceof Error ? error.message : "Could not save the note.";

function NotebookLoading() {
  const t = useT();
  return (
    <div className="space-y-6" aria-busy="true" role="status" aria-label={t("Opening your notes")}>
      <div className="h-9 w-56 rounded-lg bg-muted" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((item) => <div key={item} className="h-52 rounded-2xl border border-border bg-card" />)}
      </div>
    </div>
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
  if (sync === "signed-out")
    return <a href="/login" className="flex min-h-11 items-center gap-2 rounded-full px-3 text-sm underline"><Icon className="size-4" aria-hidden />{t("Sign in")}</a>;
  return (
    <button type="button" data-testid="note-sync" title={text} onClick={() => void store.sync()}
      className="flex min-h-11 items-center gap-2 rounded-full px-3 text-left text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      <Icon className="size-4 shrink-0" aria-hidden />
      <span role="status">{text}</span>
    </button>
  );
}

/** Anything about one note the member should know before relying on it. */
function NoteNotices({ store, note, unsaved, onUnlock }: { store: NoteStore; note: LocalNote; unsaved: boolean; onUnlock: () => void }) {
  const t = useT();
  const line = "mx-5 mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-[13px]";
  return (
    <>
      {note.conflicts ? (
        <p className={line} role="status">
          {t("Changed on two devices. Both versions were kept in the note.")}
          <Button variant="outline" size="sm" onClick={() => void store.replace(note.id, async (current) => ({ ...current, conflicts: 0 }))}>{t("Got it")}</Button>
        </p>
      ) : null}
      {note.blocked ? (
        <p className={line} role="status">
          {t("Changed on another device too. Unlock it to join both versions.")}
          <Button variant="outline" size="sm" onClick={onUnlock}>{t("Unlock")}</Button>
        </p>
      ) : null}
      {note.problem ? (
        <p className={line} role="alert">
          {t(note.problem)} {t("Your text is safe on this device.")}
          <Button variant="outline" size="sm" onClick={() => void store.retry(note.id)}>{t("Try again")}</Button>
        </p>
      ) : null}
      {note.rescued ? <p className={line}>{t("Your copy: the shared note can no longer be changed by you.")}</p> : null}
      {!note.readable ? <p className={line}>{t("This note holds something this version of Famora cannot show, so it cannot be edited here.")}</p> : null}
      {unsaved ? <p className={line}>{t("Has changes you did not save. Open it to continue.")}</p> : null}
    </>
  );
}
