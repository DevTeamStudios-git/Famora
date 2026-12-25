"use client";

import * as React from "react";
import { DndContext, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { ArrowLeft, ArrowRight, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { readList } from "@/lib/tools/settings";
import { Button, IconButton } from "@/components/tools/ui";

type Options = readonly (readonly [value: string, label: string])[];
/**
 * An ordered choice out of many: drag an item, or select it and use the
 * buttons. `columns` shows the items as the grid they stand for.
 */
export function ListChoice({ label, value, options, min, columns, face, onChange }: {
  label: string; value: string; options: Options; min: number; columns?: number;
  face?: (value: string) => React.ReactNode; onChange: (value: string) => void;
}) {
  const t = useT();
  const [selected, setSelected] = React.useState<string | null>(null);
  const items = readList(value);
  const nameOf = (item: string) => t(options.find(([option]) => option === item)?.[1] ?? item);
  const at = selected === null ? -1 : items.indexOf(selected);
  const missing = options.filter(([option]) => !items.includes(option));
  const save = (next: string[]) => onChange(next.join(","));
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );
  return (
    <div className="t-group" style={{ width: "100%" }}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (over && over.id !== active.id) save(arrayMove(items, items.indexOf(String(active.id)), items.indexOf(String(over.id))));
        }}
      >
        <SortableContext items={items} strategy={rectSortingStrategy}>
          <div role="group" aria-label={label} className="t-list" style={columns ? { display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}>
            {items.map((item, index) => (
              <Item key={item} id={item} name={nameOf(item)} place={index + 1} on={item === selected} onSelect={() => setSelected(item === selected ? null : item)}>
                {face?.(item) ?? nameOf(item)}
              </Item>
            ))}
          </div>
        </SortableContext>
      </DndContext>
      <div className="t-actions">
        <IconButton label={t("Move earlier")} disabled={at < 1} onClick={() => save(arrayMove(items, at, at - 1))}><ArrowLeft size={18} /></IconButton>
        <IconButton label={t("Move later")} disabled={at < 0 || at === items.length - 1} onClick={() => save(arrayMove(items, at, at + 1))}><ArrowRight size={18} /></IconButton>
        <Button look="danger" disabled={at < 0 || items.length <= min} onClick={() => { save(items.filter((item) => item !== selected)); setSelected(null); }}><Trash2 size={18} />{t("Remove")}</Button>
        {missing.length > 0 && (
          <select className="t-field" style={{ width: "auto", maxWidth: "100%" }} value="" aria-label={t("Add")} onChange={(event) => {
            const added = event.target.value;
            save(at < 0 ? [...items, added] : [...items.slice(0, at + 1), added, ...items.slice(at + 1)]);
            setSelected(added);
          }}>
            <option value="" disabled>{t("Add…")}</option>
            {missing.map(([option, text]) => <option key={option} value={option}>{t(text)}</option>)}
          </select>
        )}
      </div>
      <p className="t-muted">{t("Drag to reorder, or select one and use the buttons.")}</p>
    </div>
  );
}

function Item({ id, name, place, on, onSelect, children }: { id: string; name: string; place: number; on: boolean; onSelect: () => void; children: React.ReactNode }) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <button
      ref={setNodeRef}
      type="button"
      aria-pressed={on}
      aria-label={`${place}. ${name}`}
      title={name}
      className={`t-btn${on ? " primary" : ""}`}
      style={{ transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined, transition: isDragging ? "none" : transition, zIndex: isDragging ? 2 : undefined, touchAction: "manipulation", minWidth: 0, padding: "4px 10px", overflow: "hidden" }}
      onClick={onSelect}
      {...listeners}
    >
      {children}
    </button>
  );
}
