/**
 * Lays a document out on pages. The text stays one whole; gaps are drawn
 * between the lines where a page is full, so adding or removing words moves
 * everything after them, as on real paper.
 */
import { Extension, type Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

/** A4 at 96 dots to the inch. */
const LONG = 1123;
const SHORT = 794;
const MARGIN = { narrow: 48, normal: 96, wide: 144 } as const;
const BETWEEN = 28;
export type PageLook = { margins: keyof typeof MARGIN; landscape: boolean; on: boolean; numbers: boolean; zoom: number; word: string };
export const pageSize = ({ margins, landscape }: Pick<PageLook, "margins" | "landscape">) =>
  ({ width: landscape ? LONG : SHORT, height: landscape ? SHORT : LONG, margin: MARGIN[margins] });

type Gap = { pos: number; height: number; inline: boolean };
type State = { look: PageLook | null; gaps: Gap[]; pages: number; marks: DecorationSet };
const key = new PluginKey<State>("pages");
export const pagesOf = (editor: Editor) => key.getState(editor.state)?.pages ?? 1;
export function pageOfCaret(editor: Editor) {
  const state = key.getState(editor.state);
  return state ? 1 + state.gaps.filter((gap) => gap.pos <= editor.state.selection.head).length : 1;
}
/** From where to where the page with the caret goes. */
export function pageRange(editor: Editor): { from: number; to: number } {
  const gaps = key.getState(editor.state)?.gaps ?? [];
  const page = pageOfCaret(editor);
  return { from: page > 1 ? gaps[page - 2].pos : 0, to: gaps[page - 1]?.pos ?? editor.state.doc.content.size };
}
export const setPages = (editor: Editor, look: PageLook) => editor.view.dispatch(editor.state.tr.setMeta(key, { look }).setMeta("addToHistory", false));

function gapElement({ height, inline }: Gap, page: number, look: PageLook) {
  const { margin } = pageSize(look);
  const gap = document.createElement(inline ? "span" : "div");
  gap.className = "n-gap";
  gap.style.height = `${height}px`;
  gap.style.setProperty("--n-margin", `${margin}px`);
  gap.style.setProperty("--n-between", `${BETWEEN}px`);
  gap.setAttribute("aria-hidden", "true");
  gap.contentEditable = "false";
  if (look.numbers) gap.dataset.page = `${look.word} ${page}`;
  return gap;
}

/** Where pages end. Blocks move to the next page whole; long paragraphs are divided between lines. */
function measure(view: EditorView, look: PageLook): { gaps: Gap[]; pages: number; last: number } {
  const { height, margin } = pageSize(look);
  const room = height - 2 * margin;
  const top = view.dom.getBoundingClientRect().top;
  const y = (value: number) => (value - top) / look.zoom;
  const gaps: Gap[] = [];
  let start = 0;
  let end = 0;
  const turn = (pos: number, at: number, inline = false) => {
    gaps.push({ pos, inline, height: Math.max(0, room - (at - start)) + 2 * margin + BETWEEN });
    start = at;
  };
  function lines(pos: number, node: Node, bottom: number) {
    for (let from = pos + 1, guard = 0; bottom - start > room + 1 && guard < 500; guard++) {
      // The first place on a line that no longer fits; lines only go down.
      let low = from;
      let high = pos + node.nodeSize - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (y(view.coordsAtPos(middle, 1).bottom) - start > room) high = middle; else low = middle + 1;
      }
      const at = y(view.coordsAtPos(low, 1).top);
      if (low <= from || at <= start || at >= bottom) return;
      turn(low, at, true);
      from = low;
    }
  }
  function block(node: Node, pos: number) {
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    const box = dom.getBoundingClientRect();
    const [from, to] = [y(box.top), y(box.bottom)];
    if (node.type.name === "pageBreak") { turn(pos + node.nodeSize, to); end = Math.max(end, to); return; }
    if (to - start > room + 1) {
      const whole = to - from <= room;
      if (whole && node.isTextblock && node.type.name === "paragraph" && to - from > 60 && start + room - from > 40) lines(pos, node, to);
      else if (/List$|blockquote|textBox/.test(node.type.name)) { node.forEach((child, offset) => /Item$/.test(child.type.name) ? inside(child, pos + 1 + offset) : block(child, pos + 1 + offset)); end = Math.max(end, to); return; }
      else {
        if (from > start) turn(pos, from);
        if (!whole && node.isTextblock) lines(pos, node, to);
        // Taller than a page and in one piece, such as a big table: it gets a long page.
        else if (!whole) start = Math.max(start, to - room);
      }
    }
    end = Math.max(end, to);
  }
  function inside(item: Node, pos: number) {
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    const box = dom.getBoundingClientRect();
    if (y(box.bottom) - start <= room + 1) return;
    if (y(box.bottom) - y(box.top) <= room) { if (y(box.top) > start) turn(pos, y(box.top)); }
    else item.forEach((child, offset) => block(child, pos + 1 + offset));
  }
  view.state.doc.forEach((node, pos) => block(node, pos));
  return { gaps, pages: gaps.length + 1, last: Math.max(0, room - (end - start)) };
}

export const Pages = Extension.create<{ onCount: (pages: number) => void }>({
  name: "notePages",
  addOptions: () => ({ onCount: () => {} }),
  addProseMirrorPlugins() {
    const { onCount } = this.options;
    return [new Plugin<State>({
      key,
      state: {
        init: () => ({ look: null, gaps: [], pages: 1, marks: DecorationSet.empty }),
        apply(tr, now) {
          const next: Partial<State> | undefined = tr.getMeta(key);
          if (!next) return tr.docChanged ? { ...now, marks: now.marks.map(tr.mapping, tr.doc), gaps: now.gaps.map((gap) => ({ ...gap, pos: tr.mapping.map(gap.pos) })) } : now;
          const state = { ...now, ...next };
          const { look } = state;
          state.marks = look?.on ? DecorationSet.create(tr.doc, state.gaps.map((gap, index) => Decoration.widget(gap.pos, () => gapElement(gap, index + 1, look), { side: -1, ignoreSelection: true, key: `${index}:${gap.pos}:${Math.round(gap.height)}:${look.numbers}:${look.word}:${look.margins}` }))) : DecorationSet.empty;
          return state;
        },
      },
      props: { decorations: (state) => key.getState(state)!.marks },
      view(view) {
        let timer: number | undefined;
        let shown = "";
        const layout = () => {
          timer = undefined;
          const { look } = key.getState(view.state)!;
          if (!look || view.isDestroyed || view.composing) return;
          let found = { gaps: [] as Gap[], pages: 1, last: 0 };
          if (look.on) {
            // Measured as if there were no pages, in one go, so nothing flickers.
            view.dom.classList.add("n-measuring");
            try { found = measure(view, look); } finally { view.dom.classList.remove("n-measuring"); }
          }
          view.dom.style.setProperty("--n-rest", `${Math.round(found.last)}px`);
          const now = JSON.stringify([look, found.gaps.map((gap) => [gap.pos, Math.round(gap.height)])]);
          if (now === shown) return;
          shown = now;
          view.dispatch(view.state.tr.setMeta(key, { gaps: found.gaps, pages: found.pages }).setMeta("addToHistory", false));
          onCount(found.pages);
        };
        const later = (wait: number) => { window.clearTimeout(timer); timer = window.setTimeout(layout, wait); };
        // Pictures and fonts arrive later and change the height.
        const observer = new ResizeObserver(() => later(80));
        observer.observe(view.dom);
        later(0);
        return {
          update(_, before) {
            const old = key.getState(before);
            const now = key.getState(view.state)!;
            if (old?.look !== now.look) later(0);
            else if (before.doc !== view.state.doc) { shown = ""; later(150); }
          },
          destroy() { window.clearTimeout(timer); observer.disconnect(); },
        };
      },
    })];
  },
});
