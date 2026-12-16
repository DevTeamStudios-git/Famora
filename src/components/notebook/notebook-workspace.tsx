"use client";
import dynamic from "next/dynamic";
import { useId, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Archive,
  BookOpen,
  History,
  Lock,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import {
  noteTemplates,
  noteText,
  type NoteNode,
  type NotebookData,
  type NotebookRecord,
} from "@/lib/notebook";
import { textDocument } from "@/lib/workspace";
import {
  changeNotebookPage,
  getNotebookHistory,
  restoreNotebookSnapshot,
  saveNotebookPage,
  shareNotebookPage,
} from "@/server/actions/notebook-workspace";
import { Refresh } from "@/components/core/refresh";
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

const RichNoteEditor = dynamic(
  () => import("@/components/notebook/rich-note-editor"),
  {
    ssr: false,
    loading: () => (
      <div
        className="min-h-[380px] animate-pulse rounded-2xl bg-muted/50"
        aria-label="Preparing editor"
      />
    ),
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
  page: NotebookRecord | null;
  title: string;
  tags: string;
  content: NoteNode;
};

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

function upsert(pages: NotebookRecord[], page: NotebookRecord) {
  const rest = pages.filter((p) => p.id !== page.id);
  return [page, ...rest].sort(
    (a, b) =>
      Number(b.isPinned) - Number(a.isPinned) ||
      b.updatedAt.localeCompare(a.updatedAt),
  );
}

export function NotebookWorkspace({
  initialData,
}: {
  initialData: NotebookData;
}) {
  const { scope, canCreate, members } = initialData;
  const personal = scope === "personal";
  const [source, setSource] = useState(initialData);
  const [pages, setPages] = useState(initialData.pages);
  // Adopt fresh server data after a background refresh.
  if (source !== initialData) {
    setSource(initialData);
    setPages(initialData.pages);
  }
  const [shelf, setShelf] = useState<Shelf>("active");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftError, setDraftError] = useState("");
  const [historyFor, setHistoryFor] = useState<NotebookRecord | null>(null);
  const [versions, setVersions] = useState<
    { id: string; content: unknown; createdAt: string }[] | null
  >(null);
  const [historyError, setHistoryError] = useState("");
  const [shareFor, setShareFor] = useState<NotebookRecord | null>(null);
  const [pending, startTransition] = useTransition();
  const titleId = useId();
  const tagsId = useId();

  const counts = useMemo(
    () => ({
      active: pages.filter((p) => p.status === "ACTIVE").length,
      pinned: pages.filter((p) => p.status === "ACTIVE" && p.isPinned).length,
      archived: pages.filter((p) => p.status === "ARCHIVED").length,
      trash: pages.filter((p) => p.status === "TRASHED").length,
    }),
    [pages],
  );

  const visible = pages.filter((page) => {
    const onShelf =
      shelf === "trash"
        ? page.status === "TRASHED"
        : shelf === "archived"
          ? page.status === "ARCHIVED"
          : page.status === "ACTIVE" && (shelf !== "pinned" || page.isPinned);
    if (!onShelf) return false;
    if (!query) return true;
    return `${page.title} ${page.tags.join(" ")} ${noteText(page.content)}`
      .toLowerCase()
      .includes(query.toLowerCase());
  });

  function openNew(template = noteTemplates[0]) {
    setDraftError("");
    setDraft({
      page: null,
      title: template.body ? template.title : "",
      tags: "",
      content: textDocument(template.body),
    });
  }

  function save() {
    if (!draft) return;
    const current = draft;
    startTransition(async () => {
      const result = await saveNotebookPage({
        scope,
        id: current.page?.id,
        expectedUpdatedAt: current.page?.updatedAt,
        title: current.title,
        content: current.content,
        tags: current.tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      });
      if (result.error || !result.page) {
        setDraftError(result.error ?? "Could not save the note.");
        toast.error(result.error ?? "Could not save the note.");
        return;
      }
      setPages((list) => upsert(list, result.page!));
      setDraft(null);
    });
  }

  function change(
    page: NotebookRecord,
    operation: "pin" | "favorite" | "archive" | "trash" | "restore",
  ) {
    startTransition(async () => {
      const result = await changeNotebookPage({
        scope,
        id: page.id,
        expectedUpdatedAt: page.updatedAt,
        operation,
      });
      if (result.error || !result.page) {
        toast.error(result.error ?? "Could not update the note.");
        return;
      }
      setPages((list) => upsert(list, result.page!));
    });
  }

  async function openHistory(page: NotebookRecord) {
    setHistoryFor(page);
    setVersions(null);
    setHistoryError("");
    try {
      setVersions(await getNotebookHistory(scope, page.id));
    } catch {
      setHistoryError("Could not load the history for this note.");
    }
  }

  function restore(versionId: string) {
    const page = historyFor;
    if (!page) return;
    startTransition(async () => {
      const result = await restoreNotebookSnapshot({
        scope,
        id: page.id,
        expectedUpdatedAt: page.updatedAt,
        versionId,
      });
      if (result.error || !result.page) {
        setHistoryError(result.error ?? "Could not restore this version.");
        return;
      }
      setPages((list) => upsert(list, result.page!));
      setHistoryFor(null);
    });
  }

  function share(page: NotebookRecord, memberId: string, value: string) {
    startTransition(async () => {
      const result = await shareNotebookPage({
        id: page.id,
        memberId,
        canEdit: value === "none" ? null : value === "edit",
      });
      if (result.error || !result.page) {
        toast.error(result.error ?? "Could not update sharing.");
        return;
      }
      setPages((list) => upsert(list, result.page!));
      setShareFor(result.page);
    });
  }

  const title = personal ? "Personal Notebook" : "Family Notebook";

  return (
    <div className="space-y-6">
      <Refresh />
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
                ? "Private to you unless you share a note."
                : "Shared knowledge for the whole family."}
            </p>
          </div>
        </div>
        {canCreate ? (
          <Button onClick={() => openNew()}>
            <Plus aria-hidden />
            Add new
          </Button>
        ) : null}
      </div>

      {/* Index tabs: the notebook's page-tab signature */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border">
        <div
          className="-mb-px flex gap-1 overflow-x-auto"
          role="tablist"
          aria-label="Notebook sections"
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
                {item.label}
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
            aria-label={`Search ${title}`}
            placeholder="Search notes…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      {!visible.length ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-14 text-center">
          <p className="text-[15px] font-medium">
            {query
              ? "No matching notes"
              : shelf === "trash"
                ? "Trash is empty"
                : shelf === "archived"
                  ? "No archived notes"
                  : shelf === "pinned"
                    ? "No pinned notes"
                    : "No notes yet"}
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
                  {template.title}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((page) => {
            const text = noteText(page.content);
            const trashed = page.status === "TRASHED";
            return (
              <article
                key={page.id}
                className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card"
              >
                <div className="flex items-start gap-2 px-5 pt-5">
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-[15px] font-medium leading-snug">
                      {page.title}
                    </h2>
                    <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">
                      Edited{" "}
                      <time dateTime={page.updatedAt}>
                        {dateFormat.format(new Date(page.updatedAt))}
                      </time>
                    </p>
                  </div>
                  {page.isPinned ? (
                    <Pin
                      className="mt-1 h-4 w-4 shrink-0 text-primary"
                      aria-label="Pinned"
                    />
                  ) : null}
                </div>
                <p className="ruled-surface mx-5 mt-3 line-clamp-5 min-h-[5.25rem] whitespace-pre-wrap break-words text-sm text-foreground/85">
                  {text || (
                    <span className="text-muted-foreground">Empty note</span>
                  )}
                </p>
                {page.tags.length || page.isShared || (personal && !page.isOwner) ? (
                  <div className="flex flex-wrap gap-1.5 px-5 pt-3">
                    {personal && !page.isOwner ? (
                      <StatusLabel tone="accent">Shared with you</StatusLabel>
                    ) : page.isShared ? (
                      <StatusLabel tone="accent">Shared</StatusLabel>
                    ) : null}
                    {page.tags.map((tag) => (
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
                  {!trashed && page.canEdit ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setDraftError("");
                        setDraft({
                          page,
                          title: page.title,
                          tags: page.tags.join(", "),
                          content: page.content,
                        });
                      }}
                    >
                      Edit
                    </Button>
                  ) : null}
                  {!trashed ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openHistory(page)}
                    >
                      History
                    </Button>
                  ) : null}
                  <div className="ml-auto flex items-center">
                    {page.status === "ACTIVE" && page.canEdit && (!personal || page.isOwner) ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="text-muted-foreground"
                        aria-label={page.isPinned ? "Unpin note" : "Pin note"}
                        title={page.isPinned ? "Unpin" : "Pin"}
                        disabled={pending}
                        onClick={() => change(page, "pin")}
                      >
                        {page.isPinned ? <PinOff /> : <Pin />}
                      </Button>
                    ) : null}
                    {personal && page.isOwner && !trashed ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="text-muted-foreground"
                        aria-label="Share note"
                        title="Share"
                        onClick={() => setShareFor(page)}
                      >
                        <Share2 />
                      </Button>
                    ) : null}
                    {page.status === "ACTIVE" && page.canEdit && (!personal || page.isOwner) ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="text-muted-foreground"
                        aria-label="Archive note"
                        title="Archive"
                        disabled={pending}
                        onClick={() => change(page, "archive")}
                      >
                        <Archive />
                      </Button>
                    ) : null}
                    {(page.status === "ARCHIVED" && page.canEdit) || (trashed && page.canDelete) ? (
                      <Button
                        variant="ghost"
                        size="iconSm"
                        className="text-muted-foreground"
                        aria-label="Restore note"
                        title="Restore"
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
                        className="text-muted-foreground hover:text-destructive"
                        aria-label="Move note to trash"
                        title="Move to trash"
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
          if (!open && !pending) setDraft(null);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{draft?.page ? "Edit note" : "New note"}</DialogTitle>
            <DialogDescription>
              {personal
                ? "Personal notes stay private unless you share them."
                : "Family notes are visible to members who can read the notebook."}
            </DialogDescription>
          </DialogHeader>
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
                    Title
                  </label>
                  <Input
                    id={titleId}
                    required
                    maxLength={200}
                    value={draft.title}
                    onChange={(event) =>
                      setDraft({ ...draft, title: event.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor={tagsId} className="text-sm font-medium">
                    Tags
                  </label>
                  <Input
                    id={tagsId}
                    placeholder="school, travel"
                    value={draft.tags}
                    onChange={(event) =>
                      setDraft({ ...draft, tags: event.target.value })
                    }
                  />
                </div>
              </div>
              <RichNoteEditor
                key={draft.page?.id ?? "new"}
                content={draft.content}
                editable
                onChange={(content) =>
                  setDraft((current) => (current ? { ...current, content } : current))
                }
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setDraft(null)}
                  disabled={pending}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={pending}>
                  Save
                </Button>
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* History */}
      <Dialog
        open={historyFor !== null}
        onOpenChange={(open) => {
          if (!open) setHistoryFor(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-muted-foreground" aria-hidden />
              History
            </DialogTitle>
            <DialogDescription>{historyFor?.title}</DialogDescription>
          </DialogHeader>
          {historyError ? (
            <p role="alert" className="text-sm text-destructive">
              {historyError}
            </p>
          ) : null}
          {versions === null && !historyError ? (
            <p className="text-sm text-muted-foreground">Loading versions…</p>
          ) : null}
          {versions?.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No earlier versions yet. A version is saved each time the note
              changes.
            </p>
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
                  {noteText(version.content) || "Empty note"}
                </p>
                {historyFor?.canEdit ? (
                  <Button
                    className="mt-3"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() => restore(version.id)}
                  >
                    Restore this version
                  </Button>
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
          if (!open) setShareFor(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" aria-hidden />
              Share note
            </DialogTitle>
            <DialogDescription>{shareFor?.title}</DialogDescription>
          </DialogHeader>
          {members.length ? (
            <ul className="divide-y divide-border">
              {members.map((member) => {
                const grant = shareFor?.shares.find(
                  (s) => s.memberId === member.id,
                );
                const value = grant ? (grant.canEdit ? "edit" : "view") : "none";
                return (
                  <li
                    key={member.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <span className="truncate text-sm">{member.name}</span>
                    <select
                      aria-label={`Access for ${member.name}`}
                      className="h-8 rounded-md border border-input bg-card px-2 text-sm"
                      value={value}
                      disabled={pending}
                      onChange={(event) =>
                        shareFor && share(shareFor, member.id, event.target.value)
                      }
                    >
                      <option value="none">Not shared</option>
                      <option value="view">Can view</option>
                      <option value="edit">Can edit</option>
                    </select>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              There are no other active family members to share with.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
