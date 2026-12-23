"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { PostFields, toInput, type Person, type PostSettings } from "@/components/shared/post-fields";
import { ShareError, uploadSharedFile, type UploadStage } from "@/components/shared/upload";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KEEP_DAYS, SHARED_FILE_TYPES, TITLE_MAX } from "@/lib/shared/config";
import { useT } from "@/lib/i18n/client";
import { replaceSharedFile, updateShared } from "@/server/actions/shared";
import type { SharedDetail } from "@/server/queries/shared";

export function EditDialog({ post, people, onClose }: { post: SharedDetail; people: Person[]; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const router = useRouter();
  const [title, setTitle] = useState(post.title);
  const [settings, setSettings] = useState<PostSettings>({
    description: post.description ?? "",
    category: post.category,
    tags: post.tags.join(", "),
    audience: post.restricted ? "MEMBERS" : "FAMILY",
    memberIds: post.audience?.map((person) => person.id) ?? [],
    allowDownload: post.allowDownload,
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      setError(null);
      const result = await updateShared(post.id, { ...toInput(settings), title }).catch(() => ({
        ok: false as const,
        error: "Your changes could not be saved. Please try again.",
      }));
      if (!result.ok) return setError(result.error);
      toast.success(t("Changes saved."));
      onClose();
      router.refresh();
    });

  return (
    <Dialog open onOpenChange={(open) => (open || pending ? undefined : onClose())}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Edit post")}</DialogTitle>
          <DialogDescription className="sr-only">{post.title}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor={id}>{t("Title")}</Label>
          <Input id={id} value={title} maxLength={TITLE_MAX} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <PostFields value={settings} onChange={setSettings} people={people} hasFiles={post.file !== null} />
        {post.file ? <ReplaceFile post={post} /> : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {t(error)}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {t("Cancel")}
          </Button>
          <Button
            onClick={save}
            loading={pending}
            disabled={!title.trim() || (settings.audience === "MEMBERS" && !settings.memberIds.length)}
          >
            {t("Save changes")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReplaceFile({ post }: { post: SharedDetail }) {
  const t = useT();
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<UploadStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const accept = Object.entries(SHARED_FILE_TYPES)
    .filter(([, type]) => type.type === post.type)
    .map(([ext]) => `.${ext}`)
    .join(",");

  const replace = async (file: File) => {
    setError(null);
    try {
      const draft = await uploadSharedFile(file, { signal: new AbortController().signal, onStage: setStage });
      const result = await replaceSharedFile(post.id, draft.draftId);
      if (!result.ok) throw new ShareError(result.error);
      toast.success(t("File replaced."));
      router.refresh();
    } catch (cause) {
      setError(cause instanceof ShareError ? cause.message : "The file could not be replaced. Please try again.");
    } finally {
      setStage(null);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border p-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{post.file!.name}</p>
          <p className="text-xs text-muted-foreground">
            {t("Replacing it takes effect right away. The current version is kept for {count} days.", { count: KEEP_DAYS })}
          </p>
        </div>
        <Button size="sm" variant="outline" loading={stage !== null} onClick={() => picker.current?.click()}>
          {stage?.stage === "uploading" ? `${stage.percent}%` : t("Replace file")}
        </Button>
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        accept={accept}
        data-testid="replacement-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void replace(file);
        }}
      />
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}
