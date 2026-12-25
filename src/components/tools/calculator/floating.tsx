"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { GripHorizontal, X } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { STANDARD_PADS } from "@/lib/tools/calculator/keys";
import { IconButton } from "@/components/tools/ui";
import { Display } from "@/components/tools/calculator/display";
import { Keypad, usePad } from "@/components/tools/calculator/keypad";
import { useCalculator } from "@/components/tools/calculator/state";

type PictureWindows = { requestWindow(options: { width: number; height: number }): Promise<Window> };
const pictures = () => (window as { documentPictureInPicture?: PictureWindows }).documentPictureInPicture;
const SIZES = { small: [260, 380], medium: [320, 480], large: [420, 620] } as const;

/**
 * The calculator above everything else: in a window of its own where the
 * browser can do that, otherwise in a panel that can be dragged over the page.
 * It is the same calculator, drawn a second time, so both always agree.
 */
export function Floating({ onKey }: { onKey: (event: KeyboardEvent) => void }) {
  const { settings, setFloating } = useCalculator();
  const [place, setPlace] = React.useState<Window | "page" | null>(null);
  const [width, height] = SIZES[settings["calculator.pipSize"]];
  const first = React.useRef({ width, height });
  const close = React.useRef(() => setFloating(false));

  React.useEffect(() => {
    let own: Window | null = null;
    let ended = false;
    const open = async () => {
      const api = pictures();
      if (!api) return setPlace("page");
      try {
        own = await api.requestWindow(first.current);
      } catch {
        // Refused, for example because the click was too long ago.
        if (!ended) setPlace("page");
        return;
      }
      if (ended) return own.close();
      own.document.title = document.title;
      own.document.documentElement.lang = document.documentElement.lang;
      own.document.body.className = "c-window";
      for (const sheet of document.querySelectorAll('style, link[rel="stylesheet"]')) own.document.head.append(own.document.importNode(sheet, true));
      own.addEventListener("pagehide", () => close.current());
      setPlace(own);
    };
    void open();
    return () => { ended = true; own?.close(); };
  }, []);

  const latest = React.useRef(onKey);
  React.useEffect(() => { latest.current = onKey; });
  React.useEffect(() => {
    if (!place || place === "page") return;
    const listen = (event: KeyboardEvent) => latest.current(event);
    place.document.addEventListener("keydown", listen);
    return () => place.document.removeEventListener("keydown", listen);
  }, [place]);

  if (!place) return null;
  if (place === "page") return <Panel width={width} />;
  return createPortal(<Themed><Small /></Themed>, place.document.body);
}

/** The other window has none of the page around it, so it gets the same theme again. */
function Themed({ children }: { children: React.ReactNode }) {
  const holder = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const source = document.querySelector<HTMLElement>(".suite");
    const target = holder.current;
    if (!source || !target) return;
    const copy = () => {
      for (const { name, value } of [...source.attributes]) if (name === "style" || name.startsWith("data-")) target.setAttribute(name, value);
    };
    copy();
    const observer = new MutationObserver(copy);
    observer.observe(source, { attributes: true });
    return () => observer.disconnect();
  }, []);
  return <div ref={holder} className="suite"><div className="t-page c-float">{children}</div></div>;
}

function Small() {
  const { settings } = useCalculator();
  const same = usePad("standard");
  const keys = settings["calculator.pipKeys"];
  return <><Display small />{keys !== "none" && <Keypad pad={keys === "same" ? same : STANDARD_PADS.compact} memory={false} />}</>;
}

function Panel({ width }: { width: number }) {
  const t = useT();
  const { settings, setFloating } = useCalculator();
  const [at, setAt] = React.useState({ right: 16, bottom: 16 });
  const drag = React.useRef<{ x: number; y: number } | null>(null);
  const shift = (dx: number, dy: number) => setAt((now) => ({
    right: Math.min(window.innerWidth - 120, Math.max(0, now.right - dx)), bottom: Math.min(window.innerHeight - 160, Math.max(0, now.bottom - dy)),
  }));
  return (
    <section className="c-float c-panel" aria-label={t("Floating window")} style={{ ...at, width: `min(${width}px, calc(100% - 16px))`, opacity: settings["calculator.pipOpacity"] / 100 }}>
      <div className="c-panel-head">
        <button
          type="button" className="t-btn ghost" aria-label={t("Move with the arrow keys or drag")} style={{ flex: 1, touchAction: "none", cursor: "grab" }}
          onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY }; }}
          onPointerMove={(event) => { if (!drag.current) return; shift(event.clientX - drag.current.x, event.clientY - drag.current.y); drag.current = { x: event.clientX, y: event.clientY }; }}
          onPointerUp={() => { drag.current = null; }}
          onKeyDown={(event) => {
            const step = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[event.key];
            if (step) { event.preventDefault(); event.stopPropagation(); shift(step[0], step[1]); }
          }}
        ><GripHorizontal size={18} /></button>
        <IconButton look="ghost" label={t("Close")} onClick={() => setFloating(false)}><X size={18} /></IconButton>
      </div>
      <Small />
    </section>
  );
}
