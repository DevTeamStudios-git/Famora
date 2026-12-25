"use client";

import * as React from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { attempt } from "@/lib/tools/calculator/errors";
import { gridLines, HOME, move, strokes, zoom, type View } from "@/lib/tools/calculator/grid";
import { readExpression } from "@/lib/tools/calculator/input";
import { compilePlot } from "@/lib/tools/calculator/plot";
import { Button, IconButton } from "@/components/tools/ui";
import { useCalculator, useKept } from "@/components/tools/calculator/state";

const PRESETS = ["sin(x)", "cos(x)", "x^2", "x^3", "1/x", "√(x)", "tan(x)", "log(x)", "abs(x)", "e^x"];

export function Graph() {
  const t = useT();
  const { scope, decimal, showText, explain } = useCalculator();
  const [text, setText] = useKept("graph.text", () => "sin(x)");
  const [view, setView] = useKept<View>("graph.view", () => HOME);
  const [at, setAt] = React.useState<number | null>(null);
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const drag = React.useRef<{ x: number; y: number } | null>(null);
  const error = React.useId();

  // Curves are drawn in radians, as everywhere in mathematics.
  const plot = React.useMemo(() => attempt(() => compilePlot(text, { ...scope, angle: "rad" })), [text, scope]);
  const draw = plot.ok ? plot.value : null;

  React.useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    // Not through React: the page must not scroll or zoom along.
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      setView((now) => zoom(now, event.deltaY > 0 ? 1.15 : 1 / 1.15,
        now.xMin + ((event.clientX - box.left) / box.width) * (now.xMax - now.xMin), now.yMax - ((event.clientY - box.top) / box.height) * (now.yMax - now.yMin)));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => { observer.disconnect(); element.removeEventListener("wheel", wheel); };
  }, [setView]);

  React.useEffect(() => {
    const element = canvas.current;
    const pen = element?.getContext("2d");
    if (!element || !pen || !size.width) return;
    const { width, height } = size;
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    const css = getComputedStyle(element);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const left = (x: number) => ((x - view.xMin) / (view.xMax - view.xMin)) * width;
    const top = (y: number) => ((view.yMax - y) / (view.yMax - view.yMin)) * height;
    const line = (x1: number, y1: number, x2: number, y2: number) => { pen.beginPath(); pen.moveTo(x1, y1); pen.lineTo(x2, y2); pen.stroke(); };
    pen.clearRect(0, 0, width, height);
    pen.font = `12px ${css.fontFamily}`;
    const across = gridLines(view.xMin, view.xMax, Math.max(3, Math.floor(width / 70)));
    const up = gridLines(view.yMin, view.yMax, Math.max(3, Math.floor(height / 50)));
    pen.lineWidth = 1;
    pen.strokeStyle = color("--t-line");
    for (const x of across.values) line(left(x), 0, left(x), height);
    for (const y of up.values) line(0, top(y), width, top(y));
    pen.strokeStyle = color("--t-muted");
    pen.lineWidth = 1.5;
    if (view.xMin < 0 && view.xMax > 0) line(left(0), 0, left(0), height);
    if (view.yMin < 0 && view.yMax > 0) line(0, top(0), width, top(0));
    pen.fillStyle = color("--t-muted");
    const label = (value: number) => showText(String(value));
    const axisY = Math.min(height - 6, Math.max(14, top(0) + 14));
    pen.textAlign = "center";
    for (const x of across.values) if (x !== 0 && left(x) > 14 && left(x) < width - 14) pen.fillText(label(x), left(x), axisY);
    const axisX = Math.min(width - 6, Math.max(6, left(0) - 6));
    pen.textAlign = axisX < 40 ? "left" : "right";
    for (const y of up.values) if (y !== 0 && top(y) > 10 && top(y) < height - 8) pen.fillText(label(y), axisX, top(y) + 4);
    if (!draw) return;
    pen.strokeStyle = color("--t-accent-text");
    pen.lineWidth = 2.5;
    pen.lineJoin = "round";
    for (const stroke of strokes(draw, view, Math.ceil(width * 1.5))) {
      pen.beginPath();
      stroke.forEach(([x, y], index) => (index ? pen.lineTo(left(x), top(y)) : pen.moveTo(left(x), top(y))));
      pen.stroke();
    }
    if (at !== null && Number.isFinite(draw(at))) {
      pen.fillStyle = color("--t-accent-text");
      pen.beginPath();
      pen.arc(left(at), top(draw(at)), 5, 0, Math.PI * 2);
      pen.fill();
    }
  });

  const near = (value: number) => (Number.isFinite(value) ? showText(String(Number(value.toPrecision(6)))) : "–");
  const step = (view.xMax - view.xMin) / 20;
  const rise = (view.yMax - view.yMin) / 20;
  const keys: Record<string, () => void> = {
    ArrowLeft: () => setView(move(view, -step, 0)), ArrowRight: () => setView(move(view, step, 0)),
    ArrowUp: () => setView(move(view, 0, rise)), ArrowDown: () => setView(move(view, 0, -rise)),
    "+": () => setView(zoom(view, 0.8)), "=": () => setView(zoom(view, 0.8)), "-": () => setView(zoom(view, 1.25)), "0": () => setView(HOME),
  };
  return (
    <div className="c-stack c-graph">
      <label className="c-formula t-field"><span>y =</span>
        <input type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} value={showText(text)} aria-label={t("Function of x")} aria-invalid={!plot.ok} aria-describedby={plot.ok ? undefined : error} onChange={(event) => setText(readExpression(event.target.value, decimal))} />
      </label>
      {!plot.ok && <p className="c-error" id={error} role="status">{explain(plot.error)}</p>}
      <div className="c-chips" role="group" aria-label={t("Examples")}>
        {PRESETS.map((preset) => <Button key={preset} aria-pressed={preset === text} look={preset === text ? "primary" : "plain"} onClick={() => setText(preset)}>{preset}</Button>)}
      </div>
      <div className="c-plot t-card">
        <canvas
          ref={canvas} tabIndex={0} role="img"
          aria-label={t("Graph of {formula}, x from {from} to {to}. Arrow keys move it, plus and minus zoom.", { formula: showText(text), from: near(view.xMin), to: near(view.xMax) })}
          onKeyDown={(event) => { const act = keys[event.key]; if (act && !event.ctrlKey && !event.altKey && !event.metaKey) { event.preventDefault(); act(); } }}
          onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY }; }}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setAt(view.xMin + ((event.clientX - box.left) / box.width) * (view.xMax - view.xMin));
            if (!drag.current) return;
            const [dx, dy] = [event.clientX - drag.current.x, event.clientY - drag.current.y];
            drag.current = { x: event.clientX, y: event.clientY };
            setView((now) => move(now, (-dx / box.width) * (now.xMax - now.xMin), (dy / box.height) * (now.yMax - now.yMin)));
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onPointerLeave={() => setAt(null)}
        />
        <div className="c-zoom">
          <IconButton label={t("Zoom in")} onClick={() => setView(zoom(view, 0.7))}><Plus size={18} /></IconButton>
          <IconButton label={t("Zoom out")} onClick={() => setView(zoom(view, 1 / 0.7))}><Minus size={18} /></IconButton>
          <IconButton label={t("Reset the view")} onClick={() => setView(HOME)}><RotateCcw size={18} /></IconButton>
        </div>
      </div>
      <p className="t-num t-muted c-readout">
        <span>x: {at === null ? "–" : near(at)}</span><span>y: {at === null || !draw ? "–" : near(draw(at))}</span><span>[{near(view.xMin)}{decimal === "," ? ";" : ","} {near(view.xMax)}]</span><span>{t("Angles in radians")}</span>
      </p>
    </div>
  );
}
