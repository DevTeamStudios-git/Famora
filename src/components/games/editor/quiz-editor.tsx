"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Eye, Rocket, Save, Share2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { isChoice, type SlideType } from "@/lib/games/builder/slides";
import { publishIssues, translateIssue, type PublishIssue } from "@/lib/validation/games";
import { cn } from "@/lib/utils";
import { saveQuiz, type SaveQuizIntent } from "@/server/actions/games";
import {
  changeType,
  duplicateQuestion,
  leaderboardLast,
  newQuestion,
  toDraft,
  type EditorQuestion,
  type EditorQuiz,
} from "@/components/games/editor/model";
import { AddSlideMenu } from "@/components/games/editor/add-slide-menu";
import { QuestionNavigator } from "@/components/games/editor/question-navigator";
import { QuestionContent, QuestionSettings } from "@/components/games/editor/question-panels";
import { QuizDetails } from "@/components/games/editor/quiz-details";
import { SlidePanel } from "@/components/games/editor/slide-panels";
import { SlidePreviewDialog } from "@/components/games/editor/slide-preview";
import { slideLabel } from "@/components/games/editor/slide-meta";
import { QuizoraMark } from "@/components/games/visuals";
import { QuizSharingDialog } from "@/components/games/quiz-sharing";
import { useT } from "@/lib/i18n/client";

type Status = "DRAFT" | "PUBLISHED";
type SaveState = { kind: "idle" | "saving" | "saved" | "error"; at?: Date; message?: string };

const AUTOSAVE_MS = 2500;

export function QuizEditor({
  quizId: initialId,
  initial,
  initialStatus,
  categories,
  allowMultipleSelect = true,
  canManage = true,
}: {
  quizId: string | null;
  initial: EditorQuiz;
  initialStatus: Status;
  categories: { key: string; label: string }[];
  allowMultipleSelect?: boolean;
  /** May open Sharing & permissions (the creator of a new quiz always can). */
  canManage?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [sharing, setSharing] = useState(false);
  const [quizId, setQuizId] = useState(initialId);
  const [status, setStatus] = useState<Status>(initialStatus);
  const [quiz, setQuiz] = useState<EditorQuiz>(initial);
  const [selected, setSelected] = useState<string>(initial.questions[0]?.key ?? "details");
  const [previewing, setPreviewing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [showIssues, setShowIssues] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [pending, start] = useTransition();
  const revision = useRef(0);

  const issues = useMemo(() => publishIssues(toDraft(quiz), { allowMultipleSelect }), [quiz, allowMultipleSelect]);
  const issuesByKey = useMemo(() => {
    const map = new Map<string, PublishIssue[]>();
    for (const issue of issues) {
      if (issue.questionIndex === null) continue;
      const key = quiz.questions[issue.questionIndex]?.key;
      if (key) map.set(key, [...(map.get(key) ?? []), issue]);
    }
    return map;
  }, [issues, quiz.questions]);
  const quizIssues = issues.filter((i) => i.questionIndex === null);

  const update = useCallback((next: EditorQuiz | ((current: EditorQuiz) => EditorQuiz)) => {
    setQuiz(next);
    setDirty(true);
    revision.current += 1;
  }, []);

  const setQuestion = (key: string, next: EditorQuestion) =>
    update((current) => ({ ...current, questions: current.questions.map((q) => (q.key === key ? next : q)) }));

  const persist = useCallback(
    (intent: SaveQuizIntent, opts: { quiet?: boolean } = {}) =>
      new Promise<boolean>((resolve) => {
        const atRevision = revision.current;
        const keys = quiz.questions.map((q) => q.key);
        setSave({ kind: "saving" });
        start(async () => {
          const result = await saveQuiz(quizId, toDraft(quiz), intent);
          if (!result.ok) {
            const message = t(result.error);
            setSave({ kind: "error", message });
            if (!opts.quiet) {
              toast.error(message);
              if (result.issues?.length) setShowIssues(true);
            }
            return resolve(false);
          }
          const ids = new Map(keys.map((key, i) => [key, result.data.questionIds[i]]));
          setQuiz((current) => ({
            ...current,
            questions: current.questions.map((q) => (ids.get(q.key) ? { ...q, id: ids.get(q.key) } : q)),
          }));
          setStatus(result.data.status);
          if (revision.current === atRevision) setDirty(false);
          setSave({ kind: "saved", at: new Date() });
          if (!quizId) {
            setQuizId(result.data.id);
            router.replace(`/games/${result.data.id}/edit`, { scroll: false });
          }
          resolve(true);
        });
      }),
    [quiz, quizId, router, t],
  );

  // Autosave existing quizzes. A published quiz only autosaves while valid,
  // so it never silently drops out of the library.
  useEffect(() => {
    if (!dirty || !quizId || pending) return;
    if (status === "PUBLISHED" && issues.length) return;
    const handle = setTimeout(() => void persist("save", { quiet: true }), AUTOSAVE_MS);
    return () => clearTimeout(handle);
  }, [dirty, quizId, pending, status, issues.length, persist]);

  // Unsaved-changes guard for tab close / reload.
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const addQuestion = (type: SlideType) => {
    const last = quiz.questions.findLast((q) => q.type !== "LEADERBOARD");
    const question = newQuestion(type, quiz.meta.language, { timeLimitSeconds: last?.timeLimitSeconds });
    update((current) => ({ ...current, questions: leaderboardLast([...current.questions, question]) }));
    setSelected(question.key);
  };

  const index = quiz.questions.findIndex((q) => q.key === selected);
  const question = index >= 0 ? quiz.questions[index] : null;

  const publish = async () => {
    if (issues.length) {
      setShowIssues(true);
      toast.error(
        t("Fix {count} issue(s) before publishing.", { count: issues.length }),
      );
      return;
    }
    if (await persist("publish")) toast.success(t("Published. Your family can play it now."));
  };

  const saveLabel =
    save.kind === "saving"
      ? t("Saving…")
      : dirty
        ? status === "PUBLISHED" && issues.length
          ? t("Unsaved — fix issues to keep it published")
          : t("Unsaved changes")
        : save.kind === "saved"
          ? t("Saved {time}", {
              time: save.at!.toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
              }),
            })
          : quizId
            ? t("All changes saved")
            : t("Not saved yet");

  return (
    <div className="space-y-4">
      <header className="sticky top-[var(--topbar-height)] z-20 -mx-1 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-background/95 px-2 py-2 backdrop-blur sm:gap-3 sm:px-3">
        <Button
          variant="ghost"
          size="iconSm"
          aria-label={t("Back to the library")}
          onClick={() => (dirty ? setLeaving(true) : router.push(quizId ? `/games/${quizId}` : "/games"))}
        >
          <ArrowLeft aria-hidden />
        </Button>
        <QuizoraMark compact className="max-sm:hidden" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14.5px] font-semibold">{quiz.meta.title || t("Untitled quiz")}</p>
          <p className="truncate text-[12px] text-muted-foreground" aria-live="polite">
            {saveLabel}
          </p>
        </div>
        <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-end sm:gap-3">
          <Badge variant={status === "PUBLISHED" ? "success" : "warning"}>{status === "PUBLISHED" ? t("Published") : t("Draft")}</Badge>
          {quizId && canManage ? (
            <Button variant="ghost" size="sm" onClick={() => setSharing(true)} aria-label={t("Sharing and permissions")}>
              <Share2 aria-hidden /> <span className="max-sm:sr-only">{t("Share")}</span>
            </Button>
          ) : null}
          {sharing && quizId ? (
            <QuizSharingDialog quizId={quizId} title={quiz.meta.title || t("Untitled quiz")} open onOpenChange={setSharing} />
          ) : null}
          {status === "PUBLISHED" ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => void persist("draft")} disabled={pending}>
                {t("Move to drafts")}</Button>
              <Button size="sm" onClick={() => void persist("save")} loading={pending} disabled={!dirty}>
                {pending ? null : <Save aria-hidden />} {" "}{t("Save changes")}</Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" onClick={() => void persist("draft")} loading={pending && save.kind === "saving"}>
                {pending ? null : <Save aria-hidden />} {" "}{t("Save draft")}</Button>
              <Button size="sm" onClick={() => void publish()} disabled={pending}>
                <Rocket aria-hidden /> {" "}{t("Publish")}</Button>
            </>
          )}
        </div>
      </header>

      {showIssues && issues.length ? (
        <div role="alert" className="flex gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-[14px] font-medium">{t("Before publishing")}</p>
            <ul className="space-y-1 text-[13px]">
              {issues.map((issue, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className="text-left hover:underline"
                    onClick={() => {
                      setSelected(issue.questionIndex === null ? "details" : quiz.questions[issue.questionIndex].key);
                    }}
                  >
                    {translateIssue(issue, t)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setShowIssues(false)}>
            {t("Hide")}</Button>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)_290px] lg:items-start">
        <aside className="lg:sticky lg:top-[calc(var(--topbar-height)+80px)] lg:max-h-[calc(100dvh-var(--topbar-height)-100px)] lg:overflow-y-auto">
          <QuestionNavigator
            questions={quiz.questions}
            selected={selected}
            issueKeys={new Set(issuesByKey.keys())}
            detailsHasIssues={quizIssues.some((i) => i.field === "title")}
            onSelect={setSelected}
            onReorder={(questions) => update((current) => ({ ...current, questions: leaderboardLast(questions) }))}
            onAdd={addQuestion}
          />
        </aside>

        <section className={cn("min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-6", !question && "lg:col-span-2")}>
          {question ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[17px] font-semibold">
                  {isChoice(question.type) ? t("Slide {number}", { number: index + 1 }) : slideLabel(question.type, t)}
                </h2>
                <Button variant="outline" size="sm" onClick={() => setPreviewing(true)}>
                  <Eye aria-hidden /> {t("Preview")}
                </Button>
              </div>
              {isChoice(question.type) ? (
                <QuestionContent
                  question={question}
                  index={index}
                  issues={issuesByKey.get(question.key) ?? []}
                  onChange={(next) => setQuestion(question.key, next)}
                />
              ) : (
                <SlidePanel key={question.key} question={question} issues={issuesByKey.get(question.key) ?? []} onChange={(next) => setQuestion(question.key, next)} />
              )}
              {previewing ? <SlidePreviewDialog quiz={quiz} index={index} open onOpenChange={setPreviewing} /> : null}
            </div>
          ) : quiz.questions.length === 0 && selected !== "details" ? null : (
            <div className="space-y-6">
              <div>
                <h2 className="text-[17px] font-semibold">{t("Quiz details")}</h2>
                <p className="text-[13px] text-muted-foreground">{t("What families see on the library card and in the waiting room.")}</p>
              </div>
              <QuizDetails
                meta={quiz.meta}
                categories={categories}
                issues={quizIssues}
                onChange={(meta) => update((current) => ({ ...current, meta }))}
              />
              {quiz.questions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-6 text-center">
                  <p className="text-[14px] font-medium">{t("Add your first slide")}</p>
                  <p className="mt-1 text-[13px] text-muted-foreground">{t("Questions, polls, pictures, videos and more.")}</p>
                  <AddSlideMenu onAdd={addQuestion} hasLeaderboard={false}>
                    <Button className="mt-3" size="sm">
                      {t("Add a slide")}
                    </Button>
                  </AddSlideMenu>
                </div>
              ) : null}
            </div>
          )}
        </section>

        {question ? (
          <aside className="rounded-2xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-[calc(var(--topbar-height)+80px)]">
            <h2 className="mb-4 text-[14px] font-semibold">{t("Slide settings")}</h2>
            <QuestionSettings
              question={question}
              allowMultipleSelect={allowMultipleSelect}
              canDelete={quiz.questions.length > 0}
              onChange={(next) => setQuestion(question.key, next)}
              onTypeChange={(type) => setQuestion(question.key, changeType(question, type, quiz.meta.language))}
              onDuplicate={() => {
                const copy = duplicateQuestion(question);
                update((current) => {
                  const questions = [...current.questions];
                  questions.splice(index + 1, 0, copy);
                  return { ...current, questions };
                });
                setSelected(copy.key);
              }}
              onDelete={() => {
                const neighbour = quiz.questions[index + 1] ?? quiz.questions[index - 1];
                update((current) => ({ ...current, questions: current.questions.filter((q) => q.key !== question.key) }));
                setSelected(neighbour?.key ?? "details");
              }}
            />
          </aside>
        ) : null}
      </div>

      <AlertDialog open={leaving} onOpenChange={setLeaving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Leave without saving?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {issues.length && status === "PUBLISHED"
                ? t("Your latest edits can't be saved while the quiz has problems, so they will be lost.")
                : t("You have changes that haven't been saved yet.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Keep editing")}</AlertDialogCancel>
            {!(issues.length && status === "PUBLISHED") ? (
              <Button
                variant="outline"
                onClick={async () => {
                  if (await persist(status === "PUBLISHED" ? "save" : "draft")) router.push(quizId ? `/games/${quizId}` : "/games");
                }}
              >
                {t("Save and leave")}</Button>
            ) : null}
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                setDirty(false);
                router.push(quizId ? `/games/${quizId}` : "/games");
              }}
            >
              {t("Discard changes")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p className="sr-only">
        <Link href="/games">{t("Playroom")}</Link>
      </p>
    </div>
  );
}
