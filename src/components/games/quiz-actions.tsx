"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Copy, Eye, MoreHorizontal, Pencil, Play, Share2, Trash2 } from "lucide-react";

import { Button, type ButtonProps } from "@/components/ui/button";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteQuiz, duplicateQuiz } from "@/server/actions/games";
import { QuizSharingDialog } from "@/components/games/quiz-sharing";
import { createGameSession } from "@/server/actions/game-session";

/**
 * Quizora workspaces (builder, host and player screens) open in their own tab.
 * When the destination is only known after a server call, the tab is reserved
 * during the click (so popup blockers allow it) and pointed at the URL later.
 */
export function reserveQuizoraTab(): { go: (url: string) => void; cancel: () => void } {
  const tab = window.open("about:blank", "_blank");
  if (tab) tab.opener = null;
  return {
    go: (url) => (tab && !tab.closed ? tab.location.assign(url) : window.location.assign(url)),
    cancel: () => tab?.close(),
  };
}

/** Creates a new live session for a published quiz and opens the host screen. */
export function HostGameButton({
  quizId,
  children = "Host a game",
  ...props
}: { quizId: string } & ButtonProps) {
  const [pending, start] = useTransition();
  return (
    <Button
      {...props}
      loading={pending}
      onClick={() => {
        const tab = reserveQuizoraTab();
        start(async () => {
          const result = await createGameSession({ quizId });
          if (!result.ok) {
            tab.cancel();
            toast.error(result.error);
            return;
          }
          tab.go(`/games/host/${result.data.sessionId}`);
        });
      }}
    >
      {pending ? null : <Play aria-hidden />}
      {children}
    </Button>
  );
}

type QuizMenuProps = {
  quizId: string;
  title: string;
  canEdit: boolean;
  canDelete: boolean;
  canDuplicate?: boolean;
  /** Owner (or someone with Manage) may change sharing. */
  canManage?: boolean;
  /** Where to go after deleting (e.g. back to the library from the details page). */
  afterDeleteHref?: string;
};

export function QuizMenu({
  quizId,
  title,
  canEdit,
  canDelete,
  canDuplicate = true,
  canManage = false,
  afterDeleteHref,
}: QuizMenuProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [pending, start] = useTransition();

  const duplicate = () => {
    const tab = reserveQuizoraTab();
    start(async () => {
      const result = await duplicateQuiz(quizId);
      if (!result.ok) {
        tab.cancel();
        return void toast.error(result.error);
      }
      toast.success("Copied to your drafts.");
      router.refresh();
      tab.go(`/games/${result.data.id}/edit`);
    });
  };

  const remove = () =>
    start(async () => {
      const result = await deleteQuiz(quizId);
      setConfirming(false);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`"${title}" was deleted.`);
      if (afterDeleteHref) router.push(afterDeleteHref);
      else router.refresh();
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="iconSm" aria-label={`More actions for ${title}`} disabled={pending}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/games/${quizId}`}>
              <Eye aria-hidden /> Preview
            </Link>
          </DropdownMenuItem>
          {canEdit ? (
            <DropdownMenuItem asChild>
              <Link href={`/games/${quizId}/edit`} target="_blank" rel="noopener">
                <Pencil aria-hidden /> Edit
              </Link>
            </DropdownMenuItem>
          ) : null}
          {canDuplicate ? (
            <DropdownMenuItem onSelect={duplicate}>
              <Copy aria-hidden /> Duplicate
            </DropdownMenuItem>
          ) : null}
          {canManage ? (
            <DropdownMenuItem onSelect={() => setSharing(true)}>
              <Share2 aria-hidden /> Sharing &amp; permissions
            </DropdownMenuItem>
          ) : null}
          {canDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => setConfirming(true)}
              >
                <Trash2 aria-hidden /> Delete
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {sharing ? (
        <QuizSharingDialog quizId={quizId} title={title} open onOpenChange={setSharing} />
      ) : null}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The quiz leaves the library. Results of games already played stay in your family&apos;s history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Keep quiz</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(event) => {
                event.preventDefault();
                remove();
              }}
              disabled={pending}
            >
              Delete quiz
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
