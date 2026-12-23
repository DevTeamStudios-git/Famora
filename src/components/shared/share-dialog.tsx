"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FileUp, LinkIcon, Loader2, Plus, RotateCcw, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { useOnline } from "@/components/shared/parts";
import { DEFAULT_SETTINGS, PostFields, SwitchRow, toInput, type Person } from "@/components/shared/post-fields";
import { discardDraft, ShareError, uploadSharedFile, type UploadStage } from "@/components/shared/upload";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { FILES_PER_BATCH, LINK_MAX_LENGTH, SHARED_ACCEPT, TITLE_MAX } from "@/lib/shared/config";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { createSharedLink, publishShared, type SharedDraftView } from "@/server/actions/shared";

type Item = {
  key: number;
  /** What to try again with. */
  source: File | string;
  title: string;
  state: UploadStage | { stage: "waiting" } | { stage: "ready"; draft: SharedDraftView; error?: string } | { stage: "failed"; error: string };
};
const AT_ONCE = 3;

/** The Share button, its dialog, and dropping files anywhere on the page. */
export function ShareButton({ people }: { people: Person[] }) {
  const t = useT();
  const online = useOnline();
  const [open, setOpen] = useState<{ mode: "file" | "link"; files: File[] } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    // Browsers report a drag many times a second while it is over the page, so
    // silence means it left. Counting enter and leave events gets out of step.
    let silence: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(silence);
      setDragging(false);
    };
    const isFile = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const canShare = () => online && !open && !document.querySelector('[role="dialog"], [role="alertdialog"]');
    // Always handled: left alone, the browser would open the file instead of
    // the app, and anything being shared would be lost.
    const over = (event: DragEvent) => {
      if (!isFile(event) || event.defaultPrevented) return;
      event.preventDefault();
      if (!canShare()) return void (event.dataTransfer!.dropEffect = "none");
      setDragging(true);
      clearTimeout(silence);
      silence = setTimeout(stop, 1000);
    };
    const drop = (event: DragEvent) => {
      if (!isFile(event) || event.defaultPrevented) return;
      event.preventDefault();
      stop();
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length && canShare()) setOpen({ mode: "file", files });
    };
    window.addEventListener("dragenter", over);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", over);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      stop();
    };
  }, [open, online]);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button disabled={!online}>
            <Plus aria-hidden /> {t("Share")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setOpen({ mode: "file", files: [] })}>
            <FileUp aria-hidden /> {t("Upload file")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen({ mode: "link", files: [] })}>
            <LinkIcon aria-hidden /> {t("Add link")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dragging ? (
        <div className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-3xl border-2 border-dashed border-primary bg-background/90">
          <p className="flex items-center gap-2 text-lg font-medium">
            <Upload className="size-5" aria-hidden /> {t("Drop files to share them")}
          </p>
        </div>
      ) : null}
      {open ? <ShareDialog mode={open.mode} files={open.files} people={people} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function ShareDialog({ mode, files, people, onClose }: { mode: "file" | "link"; files: File[]; people: Person[]; onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [notify, setNotify] = useState(true);
  const [address, setAddress] = useState("");
  const [posting, setPosting] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const work = useRef({ next: 0, running: 0, queue: [] as (() => Promise<void>)[], stops: new Map<number, AbortController>() });

  const change = (key: number, patch: Partial<Item>) =>
    setItems((all) => all.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  /** Three at a time, so ten large files don't starve each other. */
  const pump = () => {
    const w = work.current;
    while (w.running < AT_ONCE && w.queue.length) {
      w.running++;
      void w.queue.shift()!().finally(() => {
        w.running--;
        pump();
      });
    }
  };

  const process = (key: number, source: File | string) => {
    const stop = new AbortController();
    work.current.stops.set(key, stop);
    work.current.queue.push(async () => {
      if (stop.signal.aborted) return;
      try {
        const draft =
          typeof source === "string"
            ? await readLink(source, stop.signal, () => change(key, { state: { stage: "checking" } }))
            : await uploadSharedFile(source, { signal: stop.signal, onStage: (state) => change(key, { state }) });
        change(key, { state: { stage: "ready", draft }, title: draft.title });
      } catch (error) {
        if (stop.signal.aborted) return;
        const message = error instanceof ShareError ? error.message : "Something went wrong. Please try again.";
        change(key, { state: { stage: "failed", error: message } });
      }
    });
    pump();
  };

  const add = (sources: (File | string)[]) => {
    const room = FILES_PER_BATCH - items.length;
    if (sources.length > room) toast.error(t("You can share up to {count} items at a time.", { count: FILES_PER_BATCH }));
    const added = sources.slice(0, Math.max(0, room)).map((source) => ({
      key: work.current.next++,
      source,
      title: typeof source === "string" ? source : source.name,
      state: { stage: "waiting" as const },
    }));
    setItems((all) => [...all, ...added]);
    for (const item of added) process(item.key, item.source);
  };

  // Files dropped on the page start right away.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !files.length) return;
    started.current = true;
    add(files);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the dialog opens
  }, []);

  const remove = (item: Item) => {
    work.current.stops.get(item.key)?.abort();
    if (item.state.stage === "ready") discardDraft(item.state.draft.draftId);
    setItems((all) => all.filter((other) => other.key !== item.key));
  };
  const close = () => {
    if (posting) return;
    if (items.length && !window.confirm(t("Close without sharing? What you added will be removed."))) return;
    items.forEach(remove);
    onClose();
  };

  const addLink = () => {
    if (!address.trim()) return;
    add([address.trim()]);
    setAddress("");
  };

  const ready = items.filter((item) => item.state.stage === "ready");
  const busy = items.some((item) => ["waiting", "uploading", "checking"].includes(item.state.stage));
  const untitled = ready.some((item) => !item.title.trim());
  const nobody = settings.audience === "MEMBERS" && !settings.memberIds.length;

  const post = async () => {
    setPosting(true);
    let left = items.length;
    let shared = 0;
    for (const item of ready) {
      if (item.state.stage !== "ready") continue;
      const { draft } = item.state;
      const result = await publishShared({ ...toInput(settings), notify, draftId: draft.draftId, title: item.title }).catch(() => ({
        ok: false as const,
        error: "This could not be shared. Please try again.",
      }));
      if (result.ok) {
        left--;
        shared++;
        setItems((all) => all.filter((other) => other.key !== item.key));
      } else change(item.key, { state: { stage: "ready", draft, error: result.error } });
    }
    setPosting(false);
    if (shared) {
      toast.success(shared === 1 ? t("Shared.") : t("{count} items shared.", { count: shared }));
      router.refresh();
    }
    if (!left) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{mode === "file" ? t("Share files") : t("Share a link")}</DialogTitle>
          <DialogDescription>
            {mode === "file"
              ? t("PDF, Word, ODT, RTF, TXT and MD up to 10 MB. HTML, CSS and JS up to 2 MB.")
              : t("Paste the address of a page or a YouTube video.")}
          </DialogDescription>
        </DialogHeader>

        {mode === "file" ? (
          <button
            type="button"
            onClick={() => picker.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setOver(false);
              add([...event.dataTransfer.files]);
            }}
            disabled={posting}
            className={cn(
              "flex flex-col items-center gap-1.5 rounded-2xl border border-dashed px-4 py-7 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
              over ? "border-primary bg-accent" : "border-input",
            )}
          >
            <Upload className="size-5 text-muted-foreground" aria-hidden />
            <span className="font-medium">{t("Choose files or drop them here")}</span>
            <span className="text-xs text-muted-foreground">{t("Up to {count} at a time", { count: FILES_PER_BATCH })}</span>
          </button>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              addLink();
            }}
          >
            <Input
              autoFocus
              value={address}
              maxLength={LINK_MAX_LENGTH}
              inputMode="url"
              placeholder="https://"
              aria-label={t("Link")}
              onChange={(event) => setAddress(event.target.value)}
              disabled={posting}
            />
            <Button type="submit" variant="outline" disabled={!address.trim() || posting}>
              {t("Add")}
            </Button>
          </form>
        )}
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={SHARED_ACCEPT}
          data-testid="shared-files"
          onChange={(event) => {
            add([...(event.target.files ?? [])]);
            event.target.value = "";
          }}
        />

        {items.length ? (
          <>
            <ul className="space-y-2" aria-label={t("To share")}>
              {items.map((item) => (
                <ItemRow
                  key={item.key}
                  item={item}
                  disabled={posting}
                  onTitle={(title) => change(item.key, { title })}
                  onRemove={() => remove(item)}
                  onRetry={() => {
                    change(item.key, { state: { stage: "waiting" } });
                    process(item.key, item.source);
                  }}
                />
              ))}
            </ul>
            {items.length > 1 ? (
              <p className="text-xs text-muted-foreground">{t("The settings below apply to everything in this list.")}</p>
            ) : null}
            <PostFields
              value={settings}
              onChange={setSettings}
              people={people}
              hasFiles={items.some((item) => typeof item.source !== "string")}
            />
            <SwitchRow label={t("Notify the people who can see it")} checked={notify} onChange={setNotify} />
          </>
        ) : null}

        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={posting}>
            {t("Cancel")}
          </Button>
          <Button onClick={() => void post()} loading={posting} disabled={!ready.length || busy || untitled || nobody}>
            {ready.length > 1 ? t("Share {count} items", { count: ready.length }) : t("Share")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

async function readLink(url: string, signal: AbortSignal, onStart: () => void): Promise<SharedDraftView> {
  onStart();
  const result = await createSharedLink(url).catch(() => {
    throw new ShareError("The link could not be added. Please try again.");
  });
  if (!result.ok) throw new ShareError(result.error);
  if (signal.aborted) {
    discardDraft(result.data.draftId);
    signal.throwIfAborted();
  }
  return result.data;
}

function ItemRow({
  item,
  disabled,
  onTitle,
  onRemove,
  onRetry,
}: {
  item: Item;
  disabled: boolean;
  onTitle: (title: string) => void;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const t = useT();
  const { state } = item;
  const name = typeof item.source === "string" ? item.source : item.source.name;
  const error = state.stage === "failed" ? state.error : state.stage === "ready" ? state.error : undefined;
  return (
    <li className="space-y-2 rounded-xl border bg-card p-3">
      <div className="flex items-center gap-2">
        {state.stage === "ready" ? (
          <Input
            value={item.title}
            maxLength={TITLE_MAX}
            aria-label={t("Title of {name}", { name })}
            aria-invalid={!item.title.trim()}
            disabled={disabled}
            onChange={(event) => onTitle(event.target.value)}
          />
        ) : (
          <p className="min-w-0 flex-1 truncate text-sm font-medium">{name}</p>
        )}
        {state.stage === "failed" ? (
          <Button size="sm" variant="outline" onClick={onRetry} disabled={disabled}>
            <RotateCcw aria-hidden /> {t("Try again")}
          </Button>
        ) : null}
        <Button size="iconSm" variant="ghost" onClick={onRemove} disabled={disabled} aria-label={t("Remove {name}", { name })}>
          <X aria-hidden />
        </Button>
      </div>
      {state.stage === "uploading" ? (
        <div
          role="progressbar"
          aria-label={t("Uploading {name}", { name })}
          aria-valuenow={state.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${state.percent}%` }} />
        </div>
      ) : null}
      {state.stage === "checking" || state.stage === "waiting" ? (
        <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          {state.stage === "waiting" ? t("Waiting…") : typeof item.source === "string" ? t("Reading the page…") : t("Checking the file…")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {t(error)}
        </p>
      ) : null}
      {state.stage === "ready" && state.draft.duplicate ? (
        <p className="text-xs text-warning">
          {t("This was already shared:")}{" "}
          <Link href={`/shared/${state.draft.duplicate.id}`} target="_blank" className="font-medium underline underline-offset-2">
            {state.draft.duplicate.title}
          </Link>
        </p>
      ) : null}
    </li>
  );
}
