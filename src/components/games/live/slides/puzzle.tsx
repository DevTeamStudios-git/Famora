"use client";

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, Check, GripVertical, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { answerAccent } from "@/components/games/live/ui";
import type { QuestionView } from "@/lib/games/projections";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type Item = QuestionView["options"][number];

/** A piece's name for people who can't see its picture. */
export const itemName = (item: Pick<Item, "text" | "label">, t: (key: string, vars?: Record<string, string | number>) => string) =>
  item.text || t("Picture {label}", { label: item.label });

function Piece({ item, index, url, children, className }: { item: Item; index: number; url?: string; children?: React.ReactNode; className?: string }) {
  const t = useT();
  return (
    // The colour belongs to the piece, not its place, so it can be followed as it moves.
    <div data-accent={answerAccent(item.label.charCodeAt(0) - 65)} className={cn("flex min-h-16 items-center gap-3 rounded-2xl border-2 border-transparent bg-[var(--pa-soft)] p-2.5 text-foreground", className)}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--pa)] font-semibold tabular-nums text-white dark:text-[#141c29]" aria-hidden>
        {index + 1}
      </span>
      {item.hasImage ? (
        url ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
          <img src={url} alt={item.text ? "" : itemName(item, t)} className="size-16 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="size-16 shrink-0 rounded-xl bg-black/10" />
        )
      ) : null}
      <span className="min-w-0 flex-1">
        {item.text ? <span className="block text-[16px] font-medium leading-snug">{item.text}</span> : null}
        {item.description ? <span className="block text-[13px] text-muted-foreground">{item.description}</span> : null}
      </span>
      {children}
    </div>
  );
}

function SortablePiece({ item, index, count, url, onMove, disabled }: { item: Item; index: number; count: number; url?: string; onMove: (to: number) => void; disabled?: boolean }) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled });
  const name = itemName(item, t);
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("relative", isDragging && "z-10 opacity-90")}>
      <Piece item={item} index={index} url={url}>
        <span className="flex shrink-0 items-center">
          <Button type="button" variant="ghost" className="size-11 p-0" disabled={disabled || index === 0} onClick={() => onMove(index - 1)} aria-label={t("Move {name} up", { name })}>
            <ArrowUp aria-hidden />
          </Button>
          <Button type="button" variant="ghost" className="size-11 p-0" disabled={disabled || index === count - 1} onClick={() => onMove(index + 1)} aria-label={t("Move {name} down", { name })}>
            <ArrowDown aria-hidden />
          </Button>
          <button type="button" className="flex h-11 w-9 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing" aria-label={t("Drag {name}", { name })} {...attributes} {...listeners}>
            <GripVertical className="size-5" aria-hidden />
          </button>
        </span>
      </Piece>
    </li>
  );
}

/** Put the pieces in order: drag them, or use the arrows. */
export function PuzzleInput({
  items,
  order,
  urls,
  onChange,
  disabled,
}: {
  items: Item[];
  order: string[];
  urls: Record<string, string>;
  onChange: (order: string[]) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const move = (from: number, to: number) => onChange(arrayMove(order, from, to));
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) move(order.indexOf(String(active.id)), order.indexOf(String(over.id)));
      }}
    >
      <SortableContext items={order} strategy={verticalListSortingStrategy}>
        <ol className="space-y-2.5" aria-label={t("Items to put in order")}>
          {order.map((id, index) => (
            <SortablePiece key={id} item={items.find((o) => o.id === id)!} index={index} count={order.length} url={urls[id]} disabled={disabled} onMove={(to) => move(index, to)} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

/** The pieces in a fixed order; with `answer`, each one is marked right or wrong. */
export function PuzzleOrder({ items, order, urls, answer, columns }: { items: Item[]; order: string[]; urls: Record<string, string>; answer?: string[]; columns?: boolean }) {
  const t = useT();
  return (
    <ol className={cn("grid gap-2.5", columns && order.length > 3 && "sm:grid-flow-col sm:grid-cols-2 sm:[grid-template-rows:repeat(var(--rows),auto)]")}
      style={{ "--rows": Math.ceil(order.length / 2) } as React.CSSProperties}>
      {order.map((id, index) => {
        const item = items.find((o) => o.id === id);
        if (!item) return null;
        const right = answer ? answer[index] === id : undefined;
        return (
          <li key={id}>
            <Piece item={item} index={index} url={urls[id]} className={right === false ? "border-[var(--play-coral)]/60" : right ? "border-[var(--play-green)]" : undefined}>
              {right === undefined ? null : right ? (
                <Check className="mr-1 size-5 text-[var(--play-green)]" aria-label={t("Right place")} />
              ) : (
                <X className="mr-1 size-5 text-[var(--play-coral)]" aria-label={t("Wrong place")} />
              )}
            </Piece>
          </li>
        );
      })}
    </ol>
  );
}
