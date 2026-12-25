"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { useTap } from "@/components/tools/provider";

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

type ButtonProps = React.ComponentProps<"button"> & { look?: "plain" | "primary" | "ghost" | "danger"; strong?: boolean };
/** A button with the member's tap sound and vibration. */
export function Button({ look = "plain", strong, className, onClick, ...props }: ButtonProps) {
  const tap = useTap();
  return (
    <button
      type="button"
      className={cx("t-btn", look !== "plain" && look, className)}
      onClick={(event) => { tap(strong ? "strong" : "light"); onClick?.(event); }}
      {...props}
    />
  );
}
export function IconButton({ label, className, ...props }: ButtonProps & { label: string }) {
  return <Button className={cx("icon", className)} aria-label={label} title={label} {...props} />;
}

/** One choice out of a few; the marked one slides to its new place. */
export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [value: T, label: string])[]; onChange: (value: T) => void;
}) {
  const name = React.useId();
  const tap = useTap();
  const group = React.useRef<HTMLDivElement>(null);
  const mark = React.useRef<HTMLSpanElement>(null);
  React.useLayoutEffect(() => {
    const place = () => {
      const chosen = group.current?.querySelector<HTMLElement>("label:has(:checked)");
      if (!chosen || !mark.current) return;
      const { offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height } = chosen;
      Object.assign(mark.current.style, { transform: `translate(${x}px, ${y}px)`, width: `${width}px`, height: `${height}px` });
    };
    place();
    // Not on the first paint, or it would fly in from the corner.
    const frame = requestAnimationFrame(() => { if (mark.current) mark.current.dataset.moves = ""; });
    const observer = new ResizeObserver(place);
    if (group.current) for (const element of [group.current, ...group.current.querySelectorAll("label")]) observer.observe(element);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [value, options]);
  return (
    <div ref={group} className="t-seg" role="radiogroup" aria-label={label}>
      <span ref={mark} aria-hidden />
      {options.map(([option, text]) => (
        <label key={option}>
          <input type="radio" name={name} value={option} checked={option === value} onChange={() => { tap(); onChange(option); }} />
          {text}
        </label>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, ...aria }: { checked: boolean; onChange: (value: boolean) => void; "aria-labelledby"?: string; "aria-label"?: string; "aria-describedby"?: string }) {
  const tap = useTap();
  return <button type="button" role="switch" aria-checked={checked} className="t-switch" onClick={() => { tap(); onChange(!checked); }} {...aria} />;
}

export function Range({ value, min, max, step, unit = "", onChange, ...aria }: {
  value: number; min: number; max: number; step: number; unit?: string; onChange: (value: number) => void; "aria-labelledby"?: string;
}) {
  return (
    <div className="t-range">
      <input type="range" value={value} min={min} max={max} step={step} aria-valuetext={`${value}${unit}`} onChange={(event) => onChange(event.target.valueAsNumber)} {...aria} />
      <output aria-hidden>{value}{unit}</output>
    </div>
  );
}

const RootContext = React.createContext<HTMLElement | null>(null);
export const SuiteRoot = RootContext.Provider;
/** Where menus go, so they wear the theme too. */
export const useSuiteRoot = () => React.useContext(RootContext);
/**
 * A dialog inside the tool, so it wears the member's theme too. Mark the field
 * to start in with data-autofocus, not autoFocus: that would move the focus
 * before the dialog knows where to send it back to.
 */
export function ToolDialog({ title, description, open, onClose, className, children }: {
  title: string; description?: string; open: boolean; onClose: () => void; className?: string; children: React.ReactNode;
}) {
  const t = useT();
  const root = React.useContext(RootContext);
  const opener = React.useRef<Element | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal container={root}>
        <Dialog.Overlay className="t-over" />
        <Dialog.Content
          className={cx("t-dialog", className)}
          onOpenAutoFocus={(event) => {
            opener.current = document.activeElement;
            const field = (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-autofocus]");
            if (!field) return;
            event.preventDefault();
            field.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current instanceof HTMLElement) opener.current.focus();
          }}
          {...(description ? {} : { "aria-describedby": undefined })}>
          <div className="t-head">
            <Dialog.Title asChild><h2>{title}</h2></Dialog.Title>
            <Dialog.Close asChild><IconButton look="ghost" label={t("Close")}><X size={20} /></IconButton></Dialog.Close>
          </div>
          {description && <Dialog.Description>{description}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
