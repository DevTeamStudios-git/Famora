"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Download, Pencil, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { EditDialog } from "@/components/shared/edit-dialog";
import type { Person } from "@/components/shared/post-fields";
import { PostMenu } from "@/components/shared/post-menu";
import { useDownload } from "@/components/shared/use-file-link";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { restoreShared } from "@/server/actions/shared";
import type { SharedDetail } from "@/server/queries/shared";

/** The buttons beside a post's title. `?edit=1` opens the editor. */
export function PostActions({ post, people }: { post: SharedDetail; people: Person[] }) {
  const t = useT();
  const pathname = usePathname();
  // Only changes the address, so it needs no connection.
  const setEditing = (on: boolean) => window.history.replaceState(null, "", on ? `${pathname}?edit=1` : pathname);
  const editing = useSearchParams().get("edit") === "1" && post.can.edit;
  const download = useDownload();
  return (
    <>
      {post.can.download ? (
        <Button variant="outline" onClick={() => void download(post.id)}>
          <Download aria-hidden /> {t("Download")}
        </Button>
      ) : null}
      {post.can.edit ? (
        <Button variant="outline" onClick={() => setEditing(true)}>
          <Pencil aria-hidden /> {t("Edit")}
        </Button>
      ) : null}
      <PostMenu post={post} detail />
      {editing ? <EditDialog post={post} people={people} onClose={() => setEditing(false)} /> : null}
    </>
  );
}

export function VersionButton({ postId, versionId, name }: { postId: string; versionId: string; name: string }) {
  const t = useT();
  const download = useDownload();
  return (
    <Button size="sm" variant="ghost" onClick={() => void download(postId, versionId)} aria-label={t("Download {name}", { name })}>
      <Download aria-hidden /> {t("Download")}
    </Button>
  );
}

export function RestoreButton({ id, title }: { id: string; title: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      loading={pending}
      aria-label={t("Restore {title}", { title })}
      onClick={() =>
        start(async () => {
          const result = await restoreShared(id).catch(() => null);
          if (!result?.ok) return void toast.error(t(result?.error ?? "This could not be restored. Please try again."));
          toast.success(t("“{title}” is back.", { title }));
          router.refresh();
        })
      }
    >
      {pending ? null : <RotateCcw aria-hidden />} {t("Restore")}
    </Button>
  );
}
