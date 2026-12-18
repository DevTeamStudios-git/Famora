"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Copy, Eye, MoreHorizontal, Pencil, Play, Trash2 } from "lucide-react";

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
import { createGameSession } from "@/server/actions/game-session";

/** Creates a new live session for a published quiz and opens the host screen. */
export function HostGameButton({
  quizId,
  children = "Host a game",
  ...props
}: { quizId: string } & ButtonProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      {...props}
      loading={pending}
      onClick={() =>
        start(async () => {
          const result = await createGameSession({ quizId });
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          router.push(`/games/host/${result.data.sessionId}`);
        })
      }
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
  /** Where to go after deleting (e.g. back to the library from the details page). */
  afterDeleteHref?: string;
};

export function QuizMenu({ quizId, title, canEdit, canDelete, afterDeleteHref }: QuizMenuProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  const duplicate = () =>
    start(async () => {
      const result = await duplicateQuiz(quizId);
      if (!result.ok) return void toast.error(result.error);
      toast.success("Copied to your drafts.");
      router.push(`/games/${result.data.id}/edit`);
    });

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
              <Link href={`/games/${quizId}/edit`}>
                <Pencil aria-hidden /> Edit
              </Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={duplicate}>
            <Copy aria-hidden /> Duplicate
          </DropdownMenuItem>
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
