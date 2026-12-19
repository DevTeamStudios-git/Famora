"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initialsOf } from "@/lib/initials";
import { cn } from "@/lib/utils";
import {
  QUIZ_ACTIONS,
  QUIZ_ACTION_LABELS,
  type QuizAction,
  type QuizRules,
  type QuizScope,
} from "@/lib/games/quiz-permissions";
import { getQuizSharing, saveQuizSharing, type QuizSharing } from "@/server/actions/games";
import { useT } from "@/lib/i18n/client";

const SCOPE_LABELS: Record<QuizScope, string> = {
  EVERYONE: "Everyone",
  OWNER: "Only the owner",
  CUSTOM: "Custom",
};

function sameRules(a: QuizRules, b: QuizRules) {
  return QUIZ_ACTIONS.every(
    (k) =>
      a[k].scope === b[k].scope &&
      (a[k].scope !== "CUSTOM" || [...a[k].memberIds].sort().join() === [...b[k].memberIds].sort().join()),
  );
}

/** "Sharing & permissions" dialog. Mount it only while open so it loads fresh rules. */
export function QuizSharingDialog({
  quizId,
  title,
  open,
  onOpenChange,
}: {
  quizId: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const router = useRouter();
  const [data, setData] = React.useState<QuizSharing | null>(null);
  const [rules, setRules] = React.useState<QuizRules | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  React.useEffect(() => {
    let live = true;
    void getQuizSharing(quizId).then((result) => {
      if (!live) return;
      if (!result.ok) return setError(t(result.error));
      setData(result.data);
      setRules(result.data.rules);
    });
    return () => {
      live = false;
    };
  }, [quizId, t]);

  const dirty = data && rules ? !sameRules(data.rules, rules) : false;
  const setRule = (action: QuizAction, next: Partial<QuizRules[QuizAction]>) =>
    setRules((prev) => (prev ? { ...prev, [action]: { ...prev[action], ...next } } : prev));
  const toggleMember = (action: QuizAction, memberId: string) =>
    setRules((prev) => {
      if (!prev) return prev;
      const ids = prev[action].memberIds;
      return {
        ...prev,
        [action]: {
          ...prev[action],
          memberIds: ids.includes(memberId) ? ids.filter((id) => id !== memberId) : [...ids, memberId],
        },
      };
    });

  const save = () =>
    start(async () => {
      if (!rules) return;
      const result = await saveQuizSharing(quizId, rules);
      if (!result.ok) return void toast.error(t(result.error));
      toast.success(t("Sharing updated."));
      onOpenChange(false);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-border px-5 py-4 sm:px-6">
          <DialogTitle>{t("Sharing & permissions")}</DialogTitle>
          <DialogDescription>
            {data ? t("{name} owns “{title}”. ", { name: data.ownerName, title }) : ""}{t("Choose what other family members can do with it. Deleting always stays with the owner.")}</DialogDescription>
        </DialogHeader>

        {error ? (
          <p role="alert" className="px-6 py-8 text-sm text-destructive">
            {error}
          </p>
        ) : !data || !rules ? (
          <p className="flex items-center gap-2 px-6 py-8 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> {" "}{t("Loading…")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {QUIZ_ACTIONS.map((action) => {
              const rule = rules[action];
              const labelId = `share-${action}`;
              return (
                <li key={action} className="space-y-3 px-5 py-4 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p id={labelId} className="text-[14.5px] font-medium">
                        {t(QUIZ_ACTION_LABELS[action].label)}
                      </p>
                      <p className="text-[12.5px] text-muted-foreground">{t(QUIZ_ACTION_LABELS[action].hint)}</p>
                    </div>
                    <div role="radiogroup" aria-labelledby={labelId} className="flex rounded-xl border border-border p-0.5">
                      {(["EVERYONE", "OWNER", "CUSTOM"] as const).map((scope) => (
                        <button
                          key={scope}
                          type="button"
                          role="radio"
                          aria-checked={rule.scope === scope}
                          onClick={() => setRule(action, { scope })}
                          className={cn(
                            "rounded-[10px] px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                            rule.scope === scope
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          {t(SCOPE_LABELS[scope])}
                        </button>
                      ))}
                    </div>
                  </div>
                  {rule.scope === "CUSTOM" ? (
                    data.members.length ? (
                      <div className="flex flex-wrap gap-2" aria-label={t("People who can: {action}", { action: t(QUIZ_ACTION_LABELS[action].label) })}>
                        {data.members.map((member) => {
                          const on = rule.memberIds.includes(member.id);
                          return (
                            <button
                              key={member.id}
                              type="button"
                              role="checkbox"
                              aria-checked={on}
                              onClick={() => toggleMember(action, member.id)}
                              className={cn(
                                "inline-flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-[13px] transition-colors",
                                on ? "border-primary bg-primary/10" : "border-border hover:bg-muted",
                              )}
                            >
                              <Avatar className="size-6">
                                {member.avatarUrl ? <AvatarImage src={member.avatarUrl} alt="" /> : null}
                                <AvatarFallback className="text-[10px]">{initialsOf(member.name)}</AvatarFallback>
                              </Avatar>
                              {member.name}
                              {on ? <Check className="size-3.5 text-primary" aria-hidden /> : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                        <Users className="size-4" aria-hidden /> {" "}{t("No other active family members yet.")}</p>
                    )
                  ) : null}
                  {rule.scope === "CUSTOM" && data.members.length && !rule.memberIds.length ? (
                    <p className="text-[12.5px] text-muted-foreground">{t("Nobody picked yet, so only the owner can.")}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        <DialogFooter className="border-t border-border px-5 py-4 sm:px-6">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}</Button>
          <Button onClick={save} disabled={!dirty || pending}>
            {pending ? t("Saving…") : t("Save sharing")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
