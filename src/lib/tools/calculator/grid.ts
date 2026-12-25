/** The view of a graph and the lines behind it. */
export type View = { xMin: number; xMax: number; yMin: number; yMax: number };
export const HOME: View = { xMin: -10, xMax: 10, yMin: -6, yMax: 6 };

/** Grid values 1, 2 or 5 times a power of ten apart, never more than `most`, however far out the view is. */
export function gridLines(from: number, to: number, most: number): { values: number[]; step: number } {
  const rough = (to - from) / Math.max(1, most);
  if (!(rough > 0) || !Number.isFinite(rough)) return { values: [], step: 0 };
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 5, 10].find((size) => size * power >= rough * (1 - 1e-9)) ?? 10);
  const first = Math.ceil(from / step - 1e-9);
  const last = Math.floor(to / step + 1e-9);
  return { values: Array.from({ length: Math.min(most + 1, Math.max(0, last - first + 1)) }, (_, i) => Number(((first + i) * step).toPrecision(12))), step };
}

const SMALLEST = 1e-9;
const LARGEST = 1e12;
/** Zoom about a point; the view never gets too small or too large for numbers. */
export function zoom(view: View, factor: number, x = (view.xMin + view.xMax) / 2, y = (view.yMin + view.yMax) / 2): View {
  const width = (view.xMax - view.xMin) * factor;
  if (width < SMALLEST || width > LARGEST) return view;
  return { xMin: x + (view.xMin - x) * factor, xMax: x + (view.xMax - x) * factor, yMin: y + (view.yMin - y) * factor, yMax: y + (view.yMax - y) * factor };
}
export function move(view: View, dx: number, dy: number): View {
  const next = { xMin: view.xMin + dx, xMax: view.xMax + dx, yMin: view.yMin + dy, yMax: view.yMax + dy };
  return Object.values(next).every((edge) => Math.abs(edge) < LARGEST) ? next : view;
}

/** The curve as separate strokes: a gap where there is no value and at a pole such as tan 90°. */
export function strokes(plot: (x: number) => number, view: View, count: number): [x: number, y: number][][] {
  const result: [number, number][][] = [];
  let open: [number, number][] | null = null;
  let last = 0;
  const height = view.yMax - view.yMin;
  const width = view.xMax - view.xMin;
  // Far outside is as good as anywhere outside, and canvas dislikes huge numbers.
  const inside = (y: number) => Math.min(view.yMax + height * 5, Math.max(view.yMin - height * 5, y));
  for (let i = 0; i <= count; i++) {
    const x = view.xMin + (width * i) / count;
    const y = plot(x);
    if (!Number.isFinite(y)) { open = null; continue; }
    if (open && Math.abs(y - last) > height) {
      // A steep but unbroken curve passes between its ends; a pole does not.
      const middle = plot(x - width / count / 2);
      if (!(middle >= Math.min(last, y) && middle <= Math.max(last, y))) open = null;
    }
    if (!open) result.push((open = []));
    open.push([x, inside(y)]);
    last = y;
  }
  return result;
}
