"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useOptimistic, useState, useTransition } from "react";
import Image from "next/image";
import { toast } from "sonner";
import {
  Plus,
  Search,
  ListChecks,
  BookOpen,
  ContactRound,
  ChefHat,
  Megaphone,
  Folder,
  Images,
  Vote,
  LayoutGrid,
  List,
  Eye,
  Check,
} from "lucide-react";
import {
  modules,
  type ModuleKey,
  type WorkspaceItem,
  type Field,
} from "@/lib/workspace";
import {
  saveWorkspaceItem,
  deleteWorkspaceItem,
  voteInPoll,
} from "@/server/actions/workspace";
import { Refresh } from "@/components/core/refresh";
import { NotebookHistory } from "@/components/core/notebook-history";
import { MultiFileViewer } from "@/components/files/multi-file-viewer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  applyWorkspaceChange,
  previewWorkspaceItem,
} from "@/lib/workspace-optimistic";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/lib/i18n/client";
import { isLocale, localeNativeLabel } from "@/lib/i18n/config";
import { PERMISSIONS } from "@/lib/authorization/permissions";

export function optionLabel(value: string, t: (key: string) => string) {
  if (isLocale(value)) return localeNativeLabel(value);
  // Permission codes (e.g. "family.read") show their description instead.
  if (Object.hasOwn(PERMISSIONS, value))
    return t(PERMISSIONS[value as keyof typeof PERMISSIONS]);
  const spaced = value.replaceAll("_", " ");
  return t(spaced);
}

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
export function FormField({
  field,
  value,
  members = [],
}: {
  field: Field;
  value?: string | boolean;
  members?: { id: string; name: string }[];
}) {
  const t = useT();
  const id = `${useId()}-${field.name}`;
  let defaultValue = typeof value === "string" ? value : undefined;
  if (field.type === "datetime-local" && defaultValue) {
    const date = new Date(defaultValue);
    if (!Number.isNaN(date.getTime()))
      defaultValue = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
  }
  if (field.type === "checkbox")
    return (
      <label className="flex items-center gap-2 text-sm" htmlFor={id}>
        <input
          id={id}
          name={field.name}
          type="checkbox"
          defaultChecked={value === true}
        />
        {t(field.label)}
      </label>
    );
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {t(field.label)}
      </label>
      {field.name === "assigneeId" ? (
        <select
          id={id}
          name={field.name}
          defaultValue={defaultValue}
          className={selectClass}
        >
          <option value="">{t("Unassigned")}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      ) : field.options ? (
        <select
          id={id}
          name={field.name}
          defaultValue={defaultValue}
          className={selectClass}
        >
          {field.options.map((o) => (
            <option key={o} value={o}>
              {optionLabel(o, t)}
            </option>
          ))}
        </select>
      ) : field.type === "textarea" ? (
        <Textarea
          id={id}
          name={field.name}
          defaultValue={defaultValue}
          required={field.required}
          rows={7}
          maxLength={50000}
        />
      ) : (
        <Input
          id={id}
          name={field.name}
          type={field.type ?? "text"}
          defaultValue={field.type === "file" ? undefined : defaultValue}
          required={field.required}
          min={
            field.type === "number"
              ? field.name === "servings"
                ? 1
                : 0
              : undefined
          }
          maxLength={field.type ? undefined : 300}
        />
      )}
    </div>
  );
}

export function Workspace({
  kind,
  items,
  members,
  canCreate,
  canEdit,
  canDelete,
}: {
  kind: ModuleKey;
  items: WorkspaceItem[];
  members: { id: string; name: string }[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const t = useT();
  const config = modules[kind];
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<WorkspaceItem | "new" | null>(null);
  const [editorError, setEditorError] = useState("");
  const [deleting, setDeleting] = useState<WorkspaceItem | null>(null);
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState("all");
  const [layout, setLayout] = useState<"grid" | "list">(
    kind === "memories" || kind === "recipes" || kind === "polls"
      ? "grid"
      : "list",
  );
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [optimisticItems, changeItems] = useOptimistic(
    items,
    applyWorkspaceChange,
  );
  // A notification leads to one item: ?item=<id>.
  const focus = useSearchParams().get("item");
  useEffect(() => {
    if (focus) document.getElementById(`item-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus]);
  const Icon = {
    tasks: ListChecks,
    notebook: BookOpen,
    personal: BookOpen,
    contacts: ContactRound,
    recipes: ChefHat,
    announcements: Megaphone,
    files: Folder,
    memories: Images,
    polls: Vote,
  }[kind];
  const visible = optimisticItems.filter(
    (i) =>
      `${i.title} ${i.body} ${i.detail ?? ""}`
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (status === "all" || i.values.status === status),
  );
  const draft = editor && editor !== "new" ? editor : null;
  const viewerFiles = (kind === "files" ? visible : []).filter((i) => !!i.url);
  const editing = draft && draft.id !== "new" ? draft : null;
  return (
    <div className="space-y-5">
      <Refresh />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Icon
            className="mt-2 h-5 w-5 shrink-0 text-muted-foreground"
            strokeWidth={1.75}
            aria-hidden
          />
          <div className="min-w-0">
            <h1 className="text-[26px] font-medium leading-tight sm:text-[28px]">
              {t(config.title)}
            </h1>
            <p className="mt-0.5 text-sm tabular-nums text-muted-foreground">
              {kind === "personal"
                ? t("Notes visible only to you.")
                : t(
                    optimisticItems.length === 1
                      ? "{count} item in your family workspace."
                      : "{count} items in your family workspace.",
                    { count: optimisticItems.length },
                  )}
            </p>
          </div>
        </div>
        {canCreate && (
          <Button
            onClick={() => {
              setEditorError("");
              setEditor("new");
            }}
          >
            <Plus className="h-4 w-4" />
            {kind === "files" || kind === "memories" ? t("Upload") : t("Add new")}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
        <div className="relative w-full sm:w-auto sm:max-w-md sm:flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            className="pl-9"
            aria-label={t("Search {title}", { title: t(config.title) })}
            placeholder={t("Search {title}…", {
              title: t(config.title).toLowerCase(),
            })}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {kind === "tasks" && (
          <select
            aria-label={t("Filter task status")}
            className={`${selectClass} max-w-44`}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">{t("All tasks")}</option>
            {["TODO", "IN_PROGRESS", "COMPLETED"].map((s) => (
              <option key={s} value={s}>
                {optionLabel(s, t)}
              </option>
            ))}
          </select>
        )}
        <div className="ml-auto flex gap-0.5 rounded-lg bg-secondary p-0.5">
          <Button
            size="iconSm"
            variant="ghost"
            className={layout === "grid" ? "bg-card text-foreground shadow-sm hover:bg-card" : "text-muted-foreground"}
            aria-label={t("Grid view")}
            aria-pressed={layout === "grid"}
            onClick={() => setLayout("grid")}
          >
            <LayoutGrid />
          </Button>
          <Button
            size="iconSm"
            variant="ghost"
            className={layout === "list" ? "bg-card text-foreground shadow-sm hover:bg-card" : "text-muted-foreground"}
            aria-label={t("List view")}
            aria-pressed={layout === "list"}
            onClick={() => setLayout("list")}
          >
            <List />
          </Button>
        </div>
      </div>
      {!visible.length && (
        <div className="rounded-2xl border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
          {query || status !== "all"
            ? t("No matching items.")
            : t("Nothing here yet. Add the first item to get started.")}
        </div>
      )}
      <div
        className={`workspace-grid grid ${layout === "grid" ? "gap-4 md:grid-cols-2 xl:grid-cols-3" : "gap-2 grid-cols-1"}`}
      >
        {visible.map((item) => (
          <article
            key={item.id}
            id={`item-${item.id}`}
            aria-busy={item.values.__pending === true}
            className={`flex min-w-0 scroll-mt-24 flex-col rounded-2xl border bg-card ${item.id === focus ? "ring-2 ring-primary" : ""} ${layout === "grid" ? "gap-3 p-5" : "gap-2 px-5 py-4"}`}
          >
            {item.url && item.mediaType?.startsWith("image/") && (
              <Image
                width={480}
                height={360}
                unoptimized
                src={item.url}
                alt={item.title}
                className={`w-full rounded-xl bg-muted object-cover ${kind === "memories" ? "aspect-[4/3]" : "aspect-[16/9]"}`}
              />
            )}
            {item.url && item.mediaType?.startsWith("video/") && (
              <video
                src={item.url}
                controls
                preload="metadata"
                className="w-full rounded-xl bg-muted"
              />
            )}
            <div>
              <h2 className="break-words text-[15px] font-medium leading-snug">
                {item.title}
              </h2>
              {item.detail && (
                <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">
                  {item.detail}
                </p>
              )}
            </div>
            {item.body ? (
              <p
                className={
                  kind === "notebook" || kind === "personal"
                    ? "ruled-surface line-clamp-6 whitespace-pre-wrap break-words rounded-md text-sm text-foreground/85"
                    : "line-clamp-6 whitespace-pre-wrap break-words text-sm text-muted-foreground"
                }
              >
                {item.body}
              </p>
            ) : null}
            {item.url && kind === "files" && (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setViewerIndex(
                      viewerFiles.findIndex((f) => f.id === item.id),
                    )
                  }
                >
                  <Eye className="h-4 w-4" />
                  {t("View")}</Button>
                <a
                  href={item.url}
                  className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                >
                  {t("Download file")}</a>
              </div>
            )}
            {item.options && (
              <div className="space-y-1.5">
                {item.options.map((option) => {
                  const total =
                    item.options?.reduce((sum, o) => sum + o.votes, 0) ?? 0;
                  const share = total ? (option.votes / total) * 100 : 0;
                  return (
                  <Button
                    key={option.id}
                    variant="outline"
                    aria-pressed={option.mine}
                    className={`relative h-auto w-full justify-between overflow-hidden whitespace-normal py-2 text-left ${option.mine ? "border-primary/50" : ""}`}
                    disabled={
                      pending ||
                      item.values.__pending === true ||
                      item.body === "Voting closed"
                    }
                    onClick={() =>
                      startTransition(async () => {
                        changeItems({
                          type: "vote",
                          id: item.id,
                          optionId: option.id,
                        });
                        try {
                          const result = await voteInPoll(item.id, option.id);
                          if (result.error) toast.error(t(result.error));
                        } catch {
                          toast.error(
                            t("Could not save your vote. Please try again."),
                          );
                        }
                      })
                    }
                  >
                    <span
                      aria-hidden
                      className={`absolute inset-y-0 left-0 ${option.mine ? "bg-accent" : "bg-muted"}`}
                      style={{ width: `${share}%` }}
                    />
                    <span className="relative flex items-center gap-1.5">
                      {option.mine ? (
                        <Check className="text-primary" aria-label={t("Your vote")} />
                      ) : null}
                      {option.label}
                    </span>
                    <span className="relative ml-3 tabular-nums text-muted-foreground">
                      {option.votes}
                    </span>
                  </Button>
                  );
                })}
              </div>
            )}
            <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
              {(kind === "notebook" || kind === "personal") && (
                <NotebookHistory
                  pageId={item.id}
                  personal={kind === "personal"}
                  canEdit={canEdit}
                />
              )}
              {canEdit && item.canEdit !== false && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditorError("");
                    setEditor(item);
                  }}
                >
                  {t("Edit")}</Button>
              )}
              {canDelete && item.canDelete !== false && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleting(item)}
                >
                  {kind === "polls" ? t("Close poll") : t("Delete")}
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
      <Dialog
        open={editor !== null}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? t("Edit") : t("New")} {t(config.title).toLowerCase()}
            </DialogTitle>
          </DialogHeader>
          {editorError && (
            <p role="alert" className="text-sm text-destructive">
              {editorError}
            </p>
          )}
          {editor && (
            <form
              key={editing?.id ?? "new"}
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const preview = previewWorkspaceItem(kind, form, editing);
                for (const field of config.fields) {
                  if (field.type !== "datetime-local" || !form.get(field.name))
                    continue;
                  const date = new Date(String(form.get(field.name)));
                  if (Number.isFinite(date.getTime()))
                    form.set(field.name, date.toISOString());
                }
                setEditor(null);
                startTransition(async () => {
                  changeItems({ type: "save", item: preview });
                  try {
                    const result = await saveWorkspaceItem(
                      kind,
                      editing?.id ?? null,
                      form,
                    );
                    if (result.error) {
                      toast.error(t(result.error));
                      setEditorError(t(result.error));
                      setEditor({
                        ...preview,
                        id: editing?.id ?? "new",
                        values: { ...preview.values, __pending: false },
                      });
                    }
                  } catch {
                    toast.error(
                      t("Could not save this item. Please try again."),
                    );
                    setEditorError(
                      t("Could not save this item. Please try again."),
                    );
                    setEditor({
                      ...preview,
                      id: editing?.id ?? "new",
                      values: { ...preview.values, __pending: false },
                    });
                  }
                });
              }}
            >
              {config.fields
                .filter(
                  (f) =>
                    !(
                      editing &&
                      (f.name === "file" ||
                        f.name === "folder" ||
                        f.name === "album")
                    ) && !(f.name === "assigneeId" && members.length === 0),
                )
                .map((f) => (
                  <FormField
                    key={f.name}
                    field={f}
                    value={draft?.values[f.name]}
                    members={members}
                  />
                ))}
              <Button type="submit" disabled={pending}>
                {pending ? t("Saving…") : t("Save")}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {kind === "polls" ? t("Close voting?") : t("Delete this item?")}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm">{deleting?.title}</p>
          {deleting && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const item = deleting;
                setDeleting(null);
                startTransition(async () => {
                  changeItems({
                    type: kind === "polls" ? "close" : "delete",
                    id: item.id,
                  });
                  try {
                    const result = await deleteWorkspaceItem(kind, item.id);
                    if (result.error) toast.error(t(result.error));
                  } catch {
                    toast.error(
                      t("Could not delete this item. Please try again."),
                    );
                  }
                });
              }}
            >
              <Button
                type="submit"
                variant={kind === "polls" ? "default" : "destructive"}
                disabled={pending}
              >
                {kind === "polls" ? t("Close poll") : t("Confirm delete")}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {viewerIndex !== null && viewerFiles[viewerIndex] && (
        <MultiFileViewer
          files={viewerFiles}
          index={viewerIndex}
          onIndexChange={setViewerIndex}
          onClose={() => setViewerIndex(null)}
        />
      )}
    </div>
  );
}
