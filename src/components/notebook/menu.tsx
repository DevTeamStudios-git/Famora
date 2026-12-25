"use client";

import * as React from "react";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight } from "lucide-react";
import { useSuiteRoot } from "@/components/tools/ui";

type Icon = React.ComponentType<{ size?: number | string; "aria-hidden"?: boolean }>;
export type MenuItem =
  | { label: string; run: () => void; icon?: Icon; keys?: string; on?: boolean; off?: boolean; danger?: boolean }
  | { label: string; items: MenuEntry[]; icon?: Icon; off?: boolean }
  /** Small choices side by side, such as symbols or colours. */
  | { label: string; grid: { label: string; show: React.ReactNode; on?: boolean; run: () => void }[] }
  | "line";
export type MenuEntry = MenuItem | false | null | undefined;

function Items({ entries, choose }: { entries: MenuEntry[]; choose: (run: () => void) => void }) {
  const root = useSuiteRoot();
  return entries.map((entry, index) => {
    if (!entry) return null;
    if (entry === "line") return <Dropdown.Separator key={index} className="n-menu-line" />;
    if ("grid" in entry)
      return (
        <Dropdown.Group key={index} className="n-menu-grid" aria-label={entry.label}>
          {entry.grid.map((cell) => (
            <Dropdown.Item key={cell.label} className="n-menu-cell" aria-label={cell.label} title={cell.label} data-on={cell.on ? "" : undefined} onSelect={() => choose(cell.run)}>{cell.show}</Dropdown.Item>
          ))}
        </Dropdown.Group>
      );
    const { icon: Icon, label } = entry;
    if ("items" in entry)
      return (
        <Dropdown.Sub key={index}>
          <Dropdown.SubTrigger className="n-menu-item" disabled={entry.off}>{Icon ? <Icon size={18} aria-hidden /> : <i />}<span>{label}</span><ChevronRight size={16} aria-hidden /></Dropdown.SubTrigger>
          <Dropdown.Portal container={root}>
            <Dropdown.SubContent className="n-menu" collisionPadding={8} collisionBoundary={root}><Items entries={entry.items} choose={choose} /></Dropdown.SubContent>
          </Dropdown.Portal>
        </Dropdown.Sub>
      );
    const inside = <>{Icon ? <Icon size={18} aria-hidden /> : entry.on ? <Check size={18} aria-hidden /> : <i />}<span>{label}</span>{Icon && entry.on ? <Check size={16} aria-hidden /> : entry.keys ? <kbd>{entry.keys}</kbd> : null}</>;
    const props = { className: `n-menu-item${entry.danger ? " danger" : ""}`, disabled: entry.off, onSelect: () => choose(entry.run) };
    return entry.on === undefined
      ? <Dropdown.Item key={index} {...props}>{inside}</Dropdown.Item>
      : <Dropdown.CheckboxItem key={index} checked={entry.on} {...props}>{inside}</Dropdown.CheckboxItem>;
  });
}

/** What was chosen runs once the menu is gone, so it can put the focus where it belongs. */
export function Menu({ label, className = "t-btn ghost icon", items, children, disabled }: { label: string; className?: string; items: MenuEntry[] | (() => MenuEntry[]); children: React.ReactNode; disabled?: boolean }) {
  const root = useSuiteRoot();
  const chosen = React.useRef<(() => void) | null>(null);
  const [open, setOpen] = React.useState(false);
  return (
    <Dropdown.Root open={open} onOpenChange={setOpen} modal={false}>
      <Dropdown.Trigger asChild><button type="button" className={className} aria-label={label} title={label} disabled={disabled}>{children}</button></Dropdown.Trigger>
      <Dropdown.Portal container={root}>
        <Dropdown.Content className="n-menu" align="start" sideOffset={4} collisionPadding={8} onCloseAutoFocus={(event) => {
          const run = chosen.current;
          chosen.current = null;
          if (!run) return;
          event.preventDefault();
          run();
        }}>
          {open && <Items entries={typeof items === "function" ? items() : items} choose={(run) => { chosen.current = run; }} />}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
