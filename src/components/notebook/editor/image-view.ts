/** A picture in the text: loaded from this device, resized by its corners. */
import type { NodeViewRenderer } from "@tiptap/core";

/** The address of a picture, or null when it cannot be had right now. */
export type LoadPicture = (media: string) => Promise<string | null>;
export const PICTURE_MIN = 40;
export const PICTURE_MAX = 2000;

export const turnOf = ({ rotate, flipX, flipY }: { rotate?: unknown; flipX?: unknown; flipY?: unknown }) =>
  [rotate ? `rotate(${rotate}deg)` : "", flipX ? "scaleX(-1)" : "", flipY ? "scaleY(-1)" : ""].filter(Boolean).join(" ");

export const imageView = (load: LoadPicture): NodeViewRenderer => ({ node, editor, getPos }) => {
  let current = node;
  const dom = document.createElement("div");
  dom.className = "n-image";
  const image = document.createElement("img");
  image.draggable = false;
  image.referrerPolicy = "no-referrer";
  image.decoding = "async";
  dom.append(image);
  let shown = "";
  let ended = false;
  let retry: number | undefined;

  function show(attempt = 0) {
    const { media, src, alt, width } = current.attrs;
    image.alt = alt || "";
    image.style.width = width ? `${width}px` : "";
    image.style.transform = turnOf(current.attrs);
    const wanted = media ?? src ?? "";
    if (wanted === shown) return;
    dom.classList.add("n-waiting");
    if (!media) { shown = wanted; image.src = src; dom.classList.remove("n-waiting"); return; }
    void load(media).then((address) => {
      if (ended || (current.attrs.media ?? "") !== media) return;
      if (address) { shown = wanted; image.src = address; dom.classList.remove("n-waiting"); }
      // Written on another device: the picture arrives a little after its text.
      else if (attempt < 6) retry = window.setTimeout(() => show(attempt + 1), 2000 * (attempt + 1));
    });
  }
  show();

  for (const corner of ["nw", "ne", "sw", "se"]) {
    const handle = document.createElement("span");
    handle.className = `n-corner ${corner}`;
    handle.addEventListener("pointerdown", (event) => {
      if (!editor.isEditable) return;
      event.preventDefault();
      event.stopPropagation();
      handle.setPointerCapture(event.pointerId);
      const start = event.clientX;
      const scale = image.getBoundingClientRect().width / (image.offsetWidth || 1) || 1;
      const from = image.offsetWidth;
      const side = corner.endsWith("e") ? 1 : -1;
      let width = from;
      const move = (moved: PointerEvent) => {
        width = Math.round(Math.max(PICTURE_MIN, Math.min(PICTURE_MAX, from + (side * (moved.clientX - start)) / scale)));
        image.style.width = `${width}px`;
      };
      const done = () => {
        handle.removeEventListener("pointermove", move);
        const at = getPos();
        if (width !== from && at !== undefined) editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "width", width));
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", done, { once: true });
      handle.addEventListener("pointercancel", done, { once: true });
    });
    dom.append(handle);
  }
  return {
    dom,
    update(next) { if (next.type !== current.type) return false; current = next; show(); return true; },
    ignoreMutation: () => true,
    stopEvent: (event) => event.target instanceof HTMLElement && event.target.classList.contains("n-corner"),
    destroy() { ended = true; window.clearTimeout(retry); },
  };
};
