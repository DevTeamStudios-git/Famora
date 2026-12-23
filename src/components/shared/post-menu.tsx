"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Download, Eye, Link2, MoreHorizontal, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useDownload } from "@/components/shared/use-file-link";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/lib/i18n/client";
import { deleteShared, setSharedPinned } from "@/server/actions/shared";
import type { SharedCard } from "@/server/queries/shared";

/** Only shows what the member may do; the server checks each action again. */
export function PostMenu({ post, detail = false }: { post: SharedCard; detail?: boolean }) {
  const t = useT();
  const router = useRouter();
  const download = useDownload();
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const failed = "Something went wrong. Please try again.";

  const pin = () =>
    start(async () => {
      const result = await setSharedPinned(post.id, !post.pinned).catch(() => ({ ok: false as const, error: failed }));
      if (!result.ok) return void toast.error(t(result.error));
      router.refresh();
    });
  const remove = () =>
    start(async () => {
      const result = await deleteShared(post.id).catch(() => ({ ok: false as const, error: failed }));
      setConfirming(false);
      if (!result.ok) return void toast.error(t(result.error));
      toast.success(t("“{title}” was deleted.", { title: post.title }));
      if (detail) router.replace("/shared");
      else router.refresh();
    });
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/shared/${post.id}`);
      toast.success(t("Link copied."));
    } catch {
      toast.error(t("Could not copy. Please try again."));
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="iconSm" aria-label={t("More actions for {title}", { title: post.title })} disabled={pending}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {detail ? null : (
            <DropdownMenuItem asChild>
              <Link href={`/shared/${post.id}`}>
                <Eye aria-hidden /> {t("Open")}
              </Link>
            </DropdownMenuItem>
          )}
          {post.can.download ? (
            <DropdownMenuItem onSelect={() => void download(post.id)}>
              <Download aria-hidden /> {t("Download")}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => void copyLink()}>
            <Link2 aria-hidden /> {t("Copy link")}
          </DropdownMenuItem>
          {post.can.edit ? (
            <DropdownMenuItem asChild>
              <Link href={`/shared/${post.id}?edit=1`}>
                <Pencil aria-hidden /> {t("Edit")}
              </Link>
            </DropdownMenuItem>
          ) : null}
          {post.can.pin ? (
            <DropdownMenuItem onSelect={pin}>
              {post.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />} {post.pinned ? t("Unpin") : t("Pin")}
            </DropdownMenuItem>
          ) : null}
          {post.can.delete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setConfirming(true)}>
                <Trash2 aria-hidden /> {t("Delete")}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Delete “{title}”?", { title: post.title })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Nobody will see it any more. It can be restored for 30 days, then it is deleted for good.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={pending}
              onClick={(event) => {
                event.preventDefault();
                remove();
              }}
            >
              {t("Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
