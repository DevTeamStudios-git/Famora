"use client";

// Everything Tempo draws on top of the page: dialogs, menus and the palette.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Search, X } from "lucide-react";
import { useTempo } from "./context";

export const Layer = ({ children }: { children: ReactNode }) =>
  createPortal(<div className="tempo tempo-layer">{children}</div>, document.body);

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex="0"]';

/** Moves focus in, keeps it there, and gives it back on closing. */
function useFocusInside() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    const box = ref.current;
    (box?.querySelector<HTMLElement>("[data-autofocus]") ??
      box?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return ref;
}

export function Dialog({
  title,
  label = title,
  onClose,
  className = "dlg",
  children,
}: {
  /** Shown as the heading. Leave out when the content has its own. */
  title?: string;
  label?: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useTempo();
  const ref = useFocusInside();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
    if (event.key !== "Tab" || !ref.current) return;
    const stops = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (stop) => stop.offsetParent,
    );
    const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
  };
  return (
    <Layer>
      <div
        className="ov"
        onMouseDown={(event) => event.target === event.currentTarget && onClose()}
        onKeyDown={onKeyDown}
      >
        <div ref={ref} className={className} role="dialog" aria-modal="true" aria-label={label}>
          {title && (
            <div className="dialog-heading">
              <h2>{title}</h2>
              <button type="button" className="icon" aria-label={t("Close")} onClick={onClose}>
                <X size={20} />
              </button>
            </div>
          )}
          {children}
        </div>
      </div>
    </Layer>
  );
}

export type MenuItem = {
  label: string;
  icon?: ReactNode;
  action: () => void;
  danger?: boolean;
  disabled?: boolean;
};
export function ContextMenu({
  x,
  y,
  sections,
  onClose,
}: {
  x: number;
  y: number;
  sections: MenuItem[][];
  onClose: () => void;
}) {
  const ref = useFocusInside();
  const [place, setPlace] = useState({ left: x, top: y });
  useEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (box)
      setPlace({
        left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)),
        top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)),
      });
  }, [ref, x, y]);
  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") onClose();
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!by || !ref.current) return;
    event.preventDefault();
    const items = [...ref.current.querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + by + items.length) % items.length]?.focus();
  };
  return (
    <Layer>
      <div
        style={{ position: "absolute", inset: 0 }}
        onMouseDown={(event) => event.target === event.currentTarget && onClose()}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={onKeyDown}
      >
        <div
          ref={ref}
          className="ctx"
          role="menu"
          style={{ position: "absolute", maxHeight: "90%", overflow: "auto", ...place }}
        >
          {sections.map((items, index) => (
            <div key={index} className="ctx-sec">
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className={`ctx-item${item.danger ? " danger" : ""}`}
                  disabled={item.disabled}
                  onClick={() => {
                    onClose();
                    item.action();
                  }}
                >
                  {item.icon && <span className="ctx-icon">{item.icon}</span>}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </Layer>
  );
}

export type Command = {
  label: string;
  hint?: string;
  icon: ReactNode;
  action: () => void;
};
export function CommandPalette({
  commands,
  onClose,
}: {
  commands: Command[];
  onClose: () => void;
}) {
  const { t } = useTempo();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const found = commands.filter((command) =>
    `${command.label} ${command.hint ?? ""}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const pick = (command?: Command) => {
    onClose();
    command?.action();
  };
  return (
    <Dialog label={t("Command palette")} className="cmd" onClose={onClose}>
      <div className="cmd-head">
        <Search size={16} />
        <input
          data-autofocus
          aria-label={t("What do you want to do?")}
          placeholder={t("What do you want to do?")}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") pick(found[active]);
            const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (!by || !found.length) return;
            event.preventDefault();
            setActive((active + by + found.length) % found.length);
          }}
        />
      </div>
      <div className="cmd-list">
        {!found.length && <div className="cmd-empty">{t("No matching commands.")}</div>}
        {found.map((command, index) => (
          <button
            key={command.label}
            type="button"
            className={`cmd-row${index === active ? " active" : ""}`}
            onMouseEnter={() => setActive(index)}
            onClick={() => pick(command)}
          >
            {command.icon}
            <span style={{ flex: 1 }}>{command.label}</span>
            {command.hint && <span className="cmd-hint">{command.hint}</span>}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
