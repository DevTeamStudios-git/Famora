"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlertCircle, GripVertical, Plus, Settings2 } from "lucide-react";

import { AddSlideMenu } from "@/components/games/editor/add-slide-menu";
import { SLIDE_ICONS, slideLabel } from "@/components/games/editor/slide-meta";
import { slideSeconds, takesAnswers, type SlideType } from "@/lib/games/builder/slides";
import { cn } from "@/lib/utils";
import type { EditorQuestion } from "@/components/games/editor/model";
import { useT } from "@/lib/i18n/client";

function Row({
  question,
  index,
  selected,
  hasIssues,
  onSelect,
}: {
  question: EditorQuestion;
  index: number;
  selected: boolean;
  hasIssues: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: question.key });
  const Icon = SLIDE_ICONS[question.type];
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("relative", isDragging && "z-10 opacity-90")}
    >
      <div
        className={cn(
          "flex items-center gap-1 rounded-xl border bg-card pr-2 transition-colors",
          selected ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted/60",
        )}
      >
        <button
          type="button"
          className="flex h-12 w-7 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"
          aria-label={t("Reorder question {number}", { number: index + 1 })}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
        <button type="button" onClick={onSelect} aria-current={selected ? "true" : undefined} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left">
          <span className="w-5 shrink-0 text-[12px] font-semibold tabular-nums text-muted-foreground">{index + 1}</span>
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-[13px]", !question.prompt && "italic text-muted-foreground")}>
              {question.prompt || (takesAnswers(question.type) ? t("Untitled question") : slideLabel(question.type, t))}
            </span>
            <span className="flex items-center gap-1 text-[11.5px] text-muted-foreground">
              <Icon className="size-3" aria-hidden /> {slideLabel(question.type, t)}
              {takesAnswers(question.type) || question.type === "VIDEO" ? <> · {t("{seconds}s", { seconds: takesAnswers(question.type) ? question.timeLimitSeconds : Math.round(slideSeconds(question) - 5) })}</> : null}</span>
          </span>
          {hasIssues ? (
            <AlertCircle className="size-4 shrink-0 text-warning" aria-label={t("Needs attention")} />
          ) : null}
        </button>
      </div>
    </li>
  );
}

export function QuestionNavigator({
  questions,
  selected,
  issueKeys,
  onSelect,
  onReorder,
  onAdd,
  detailsHasIssues,
}: {
  questions: EditorQuestion[];
  selected: string;
  issueKeys: Set<string>;
  onSelect: (key: string) => void;
  onReorder: (questions: EditorQuestion[]) => void;
  onAdd: (type: SlideType) => void;
  detailsHasIssues: boolean;
}) {
  const t = useT();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const positionOf = (id: string | number) => questions.findIndex((q) => q.key === id) + 1;
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = questions.findIndex((q) => q.key === active.id);
    const to = questions.findIndex((q) => q.key === over.id);
    onReorder(arrayMove(questions, from, to));
  };
  return (
    <nav aria-label={t("Slides")} className="space-y-2">
      <button
        type="button"
        onClick={() => onSelect("details")}
        aria-current={selected === "details" ? "true" : undefined}
        className={cn(
          "flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-[13px] font-medium transition-colors",
          selected === "details" ? "border-primary ring-1 ring-primary" : "border-border bg-card hover:bg-muted/60",
        )}
      >
        <Settings2 className="size-4 text-muted-foreground" aria-hidden />
        <span className="flex-1">{t("Quiz details")}</span>
        {detailsHasIssues ? <AlertCircle className="size-4 text-warning" aria-label={t("Needs attention")} /> : null}
      </button>
      <p className="px-1 pt-2 text-[12px] font-medium text-muted-foreground">
        {questions.length === 1 ? t("1 slide") : t("{count} slides", { count: questions.length })}
      </p>
      <DndContext
        id="quiz-slides"
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={{
          screenReaderInstructions: {
            draggable: t(
              "To move a question, press space. Use the arrow keys to move it, then press space again to drop it or escape to cancel.",
            ),
          },
          announcements: {
            onDragStart: ({ active }) =>
              t("Picked up question {number}.", { number: positionOf(active.id) }),
            onDragOver: ({ active, over }) =>
              over
                ? t("Question {number} is over position {position}.", { number: positionOf(active.id), position: positionOf(over.id) })
                : t("Question {number} is no longer over a position.", { number: positionOf(active.id) }),
            onDragEnd: ({ active, over }) =>
              over
                ? t("Question {number} was dropped at position {position}.", { number: positionOf(active.id), position: positionOf(over.id) })
                : t("Question {number} was dropped.", { number: positionOf(active.id) }),
            onDragCancel: ({ active }) =>
              t("Moving question {number} was cancelled.", { number: positionOf(active.id) }),
          },
        }}
      >
        <SortableContext items={questions.map((q) => q.key)} strategy={verticalListSortingStrategy}>
          <ol className="space-y-1.5">
            {questions.map((question, index) => (
              <Row
                key={question.key}
                question={question}
                index={index}
                selected={selected === question.key}
                hasIssues={issueKeys.has(question.key)}
                onSelect={() => onSelect(question.key)}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <AddSlideMenu onAdd={onAdd} hasLeaderboard={questions.some((q) => q.type === "LEADERBOARD")}>
        <button
          type="button"
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-input py-2.5 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Plus className="size-4" aria-hidden /> {t("Add a slide")}
        </button>
      </AddSlideMenu>
    </nav>
  );
}
