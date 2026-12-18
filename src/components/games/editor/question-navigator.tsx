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
import { AlertCircle, CircleDot, GripVertical, ListChecks, Plus, Settings2, ToggleLeft } from "lucide-react";

import type { QuestionType } from "@/lib/games/constants";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { EditorQuestion } from "@/components/games/editor/model";

export const TYPE_META: Record<QuestionType, { label: string; icon: typeof CircleDot }> = {
  SINGLE_CHOICE: { label: "Single choice", icon: CircleDot },
  TRUE_FALSE: { label: "True or false", icon: ToggleLeft },
  MULTIPLE_SELECT: { label: "Multiple select", icon: ListChecks },
};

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
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: question.key });
  const Icon = TYPE_META[question.type].icon;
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
          aria-label={`Reorder question ${index + 1}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
        <button type="button" onClick={onSelect} aria-current={selected ? "true" : undefined} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left">
          <span className="w-5 shrink-0 text-[12px] font-semibold tabular-nums text-muted-foreground">{index + 1}</span>
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-[13px]", !question.prompt && "italic text-muted-foreground")}>
              {question.prompt || "Untitled question"}
            </span>
            <span className="flex items-center gap-1 text-[11.5px] text-muted-foreground">
              <Icon className="size-3" aria-hidden /> {TYPE_META[question.type].label} · {question.timeLimitSeconds}s
            </span>
          </span>
          {hasIssues ? (
            <AlertCircle className="size-4 shrink-0 text-warning" aria-label="Needs attention" />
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
  onAdd: (type: QuestionType) => void;
  detailsHasIssues: boolean;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = questions.findIndex((q) => q.key === active.id);
    const to = questions.findIndex((q) => q.key === over.id);
    onReorder(arrayMove(questions, from, to));
  };
  return (
    <nav aria-label="Questions" className="space-y-2">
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
        <span className="flex-1">Quiz details</span>
        {detailsHasIssues ? <AlertCircle className="size-4 text-warning" aria-label="Needs attention" /> : null}
      </button>
      <p className="px-1 pt-2 text-[12px] font-medium text-muted-foreground">
        {questions.length} question{questions.length === 1 ? "" : "s"}
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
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
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-input py-2.5 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Plus className="size-4" aria-hidden /> Add question
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          {(Object.keys(TYPE_META) as QuestionType[]).map((type) => {
            const Icon = TYPE_META[type].icon;
            return (
              <DropdownMenuItem key={type} onSelect={() => onAdd(type)}>
                <Icon aria-hidden /> {TYPE_META[type].label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}
