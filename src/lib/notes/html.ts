/**
 * Makes HTML from outside (a paste, an old file) harmless before anything
 * reads it. Only the elements a note can hold survive, with only the few
 * attributes they need; the editor's schema or `htmlToNote` then takes what it
 * knows. Browser only: DOMParser documents are inert, nothing in them runs or
 * loads. The result is parsed again, never put into the page.
 */
import { NOTE_FONTS, NOTE_INDENTS, normalizeNoteContent, safeImageAddress, safeNoteLink, type NoteNode } from "@/lib/notebook";

const KEPT = new Set([
  "p", "div", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code",
  "strong", "b", "em", "i", "u", "s", "strike", "del", "a", "span", "section", "article", "label", "input",
  "table", "thead", "tbody", "tfoot", "tr", "td", "th", "img", "sub", "sup", "mark", "font",
]);
/** Gone with everything inside; any other unknown element leaves its words. */
const DROPPED =
  "script, style, noscript, template, iframe, frame, frameset, object, embed, applet, portal, svg, math, link, meta, base, title, head, audio, video, canvas, textarea, select, button, del[data-by]";
const PICTURE = /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;
export const isPictureData = (value: string) => PICTURE.test(value);
const whole = (value: string) => /^\d{1,4}$/.test(value);
const flag = (value: string) => value === "true";
const cell = (element: Element) => element.localName === "td" || element.localName === "th";
const ATTRIBUTES: Record<string, (value: string, element: Element) => boolean> = {
  href: (value, element) => element.localName === "a" && value.length <= 2000 && safeNoteLink(value),
  src: (value, element) => element.localName === "img" && (safeImageAddress(value) || isPictureData(value)),
  alt: (value, element) => element.localName === "img" && value.length <= 500,
  start: (value, element) => element.localName === "ol" && whole(value),
  type: (value, element) => element.localName === "input" && value === "checkbox",
  checked: (_, element) => element.localName === "input",
  colspan: (value, element) => cell(element) && whole(value),
  rowspan: (value, element) => cell(element) && whole(value),
  class: (value, element) => element.localName === "code" && /^language-[\w+#-]{1,30}$/.test(value),
  // How the editor marks its own parts and slices on the clipboard.
  "data-type": (value) => value === "taskList" || value === "taskItem",
  "data-checked": (value) => value === "true" || value === "false",
  "data-pm-slice": (value) => value.length <= 2000,
  "data-media": (value, element) => element.localName === "img" && /^[0-9a-f-]{36}$/i.test(value),
  "data-width": whole, "data-rotate": whole, "data-indent": whole, "data-flip-x": flag, "data-flip-y": flag, "data-box": flag, "data-page-break": flag,
  "data-footnote": (value) => value.length <= 2000,
  "data-wiki": (value) => value === "" || /^[0-9a-f-]{36}$/i.test(value),
};
export const PASTE_CHARS = 2_000_000;
/** An old document may hold whole photographs. */
export const FILE_CHARS = 60_000_000;

const NAMES: Record<string, string> = { red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", purple: "#800080", pink: "#ffc0cb", brown: "#a52a2a", teal: "#008080", navy: "#000080", maroon: "#800000", olive: "#808000", lime: "#00ff00", aqua: "#00ffff", cyan: "#00ffff", fuchsia: "#ff00ff", magenta: "#ff00ff" };
/** As #rrggbb; null for greys, which are usually just the other page's own ink. */
function colorOf(value: string): string | null {
  const text = value.trim().toLowerCase();
  let parts: number[] | null = null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(NAMES[text] ?? text)?.[1];
  if (hex) parts = (hex.length === 3 ? [...hex].map((digit) => digit + digit) : hex.match(/../g)!).map((pair) => parseInt(pair, 16));
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/.exec(text);
  if (rgb && Number(rgb[4] ?? 1) > 0) parts = rgb.slice(1, 4).map((part) => Math.min(255, Number(part)));
  if (!parts || Math.max(...parts) - Math.min(...parts) < 16) return null;
  return `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}
function sizeOf(value: string) {
  const [, amount, unit] = /^([\d.]{1,8})(pt|px)$/.exec(value.trim()) ?? [];
  const points = Math.round(Number(amount) * (unit === "px" ? 0.75 : 1));
  return points >= 6 && points <= 96 ? `${points}pt` : null;
}
const fontOf = (value: string) => {
  const first = value.split(",")[0].trim().replace(/^["']|["']$/g, "").toLowerCase();
  return NOTE_FONTS.find((font) => font.toLowerCase() === first) ?? null;
};
type Look = { color?: string; back?: string; font?: string; size?: string; bold?: boolean; italic?: boolean; under?: boolean; strike?: boolean; align?: string };
function lookOf(element: Element): Look {
  const style = (element as HTMLElement).style;
  if (!style?.length) return {};
  const line = `${style.textDecoration} ${style.getPropertyValue("text-decoration-line")}`;
  const weight = style.fontWeight;
  const look: Look = {
    color: colorOf(style.color) ?? undefined, back: colorOf(style.backgroundColor) ?? undefined, font: fontOf(style.fontFamily) ?? undefined, size: sizeOf(style.fontSize) ?? undefined,
    bold: weight ? weight === "bold" || Number(weight) >= 600 : undefined, italic: style.fontStyle ? style.fontStyle === "italic" : undefined,
    under: line.includes("underline") || undefined, strike: line.includes("line-through") || undefined,
    align: ["center", "right", "justify"].find((align) => align === style.textAlign),
  };
  return look;
}
const styleText = (look: Look) => [
  look.color && `color: ${look.color}`, look.back && `background-color: ${look.back}`, look.font && `font-family: "${look.font}"`, look.size && `font-size: ${look.size}`,
  look.bold !== undefined && `font-weight: ${look.bold ? "bold" : "normal"}`, look.italic !== undefined && `font-style: ${look.italic ? "italic" : "normal"}`,
  (look.under || look.strike) && `text-decoration: ${[look.under && "underline", look.strike && "line-through"].filter(Boolean).join(" ")}`,
  look.align && `text-align: ${look.align}`,
].filter(Boolean).join("; ");

export function cleanHtml(html: string, limit = PASTE_CHARS): string {
  if (html.length > limit) return "";
  const page = new DOMParser().parseFromString(html, "text/html");
  for (const element of page.querySelectorAll(DROPPED)) if (element !== page.head) element.remove();
  // Comments can hide markup from one parser that the next one sees.
  const comments = page.createTreeWalker(page.body, NodeFilter.SHOW_COMMENT);
  const found: Node[] = [];
  while (comments.nextNode()) found.push(comments.currentNode);
  for (const comment of found) comment.parentNode?.removeChild(comment);
  for (const element of [...page.body.querySelectorAll("*")]) {
    if (!KEPT.has(element.localName) || element.namespaceURI !== "http://www.w3.org/1999/xhtml") {
      element.replaceWith(...element.childNodes);
      continue;
    }
    const style = styleText(lookOf(element));
    if (element.localName === "font") {
      const span = page.createElement("span");
      const size = { "1": "8pt", "2": "10pt", "4": "12pt", "5": "14pt", "6": "18pt", "7": "24pt" }[element.getAttribute("size") ?? ""];
      const own = styleText({ color: colorOf(element.getAttribute("color") ?? "") ?? undefined, font: fontOf(element.getAttribute("face") ?? "") ?? undefined, size });
      const both = [own, style].filter(Boolean).join("; ");
      if (both) span.setAttribute("style", both);
      span.append(...element.childNodes);
      element.replaceWith(span);
      continue;
    }
    for (const { name, value } of [...element.attributes])
      if (!Object.hasOwn(ATTRIBUTES, name.toLowerCase()) || !ATTRIBUTES[name.toLowerCase()](value, element)) element.removeAttribute(name);
    if (style) element.setAttribute("style", style);
    if (element.localName === "input" && element.getAttribute("type") !== "checkbox") element.remove();
    if (element.localName === "img" && !element.hasAttribute("src") && !element.hasAttribute("data-media")) element.remove();
  }
  return page.body.innerHTML;
}

/* ------------------------------------------------------- HTML to a note */
export type FoundPicture = { id: string; data: string };
type Marks = NonNullable<NoteNode["marks"]>;
const BLOCKS = new Set(["p", "div", "section", "article", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "hr", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "img"]);
const isBlock = (node: Node): node is Element => node.nodeType === 1 && BLOCKS.has((node as Element).localName);
const holdsBlock = (element: Element): boolean => [...element.childNodes].some((child) => isBlock(child) || (child.nodeType === 1 && holdsBlock(child as Element)));
const CHECK = /^\s*(?:\[([ xX]?)\]|([☐☑]))\s?/;

/**
 * Reads HTML into a note. `lines`: line breaks in the text count, as in
 * NotePad Pro. `any`: also when it is too long for one note; the caller then
 * has to check the parts it makes of it. Pictures inside the file come back apart, to be stored.
 */
export function htmlToNote(html: string, { lines = false, any = false }: { lines?: boolean; any?: boolean } = {}): { content: NoteNode; pictures: FoundPicture[] } {
  const page = new DOMParser().parseFromString(cleanHtml(html, FILE_CHARS), "text/html");
  const pictures: FoundPicture[] = [];
  const withMark = (marks: Marks, mark: Marks[number] | null) => (mark && !marks.some((one) => one.type === mark.type && mark.type !== "textStyle") ? [...marks.filter((one) => one.type !== mark.type), { ...mark, ...(mark.type === "textStyle" ? { attrs: { ...marks.find((one) => one.type === "textStyle")?.attrs, ...mark.attrs } } : {}) }] : marks);

  function marksOf(element: Element, marks: Marks): Marks {
    const look = lookOf(element);
    const type = ({ strong: "bold", b: "bold", em: "italic", i: "italic", u: "underline", s: "strike", strike: "strike", del: "strike", code: "code", sub: "subscript", sup: "superscript" } as Record<string, string>)[element.localName];
    let next = type ? withMark(marks, { type }) : marks;
    for (const [on, name] of [[look.bold, "bold"], [look.italic, "italic"]] as const) next = on ? withMark(next, { type: name }) : on === false ? next.filter((mark) => mark.type !== name) : next;
    if (look.under) next = withMark(next, { type: "underline" });
    if (look.strike) next = withMark(next, { type: "strike" });
    if (look.back || element.localName === "mark") next = withMark(next, { type: "highlight", attrs: { color: look.back ?? "#ffeb3b" } });
    if (look.color || look.font || look.size) next = withMark(next, { type: "textStyle", attrs: { ...(look.color ? { color: look.color } : {}), ...(look.font ? { fontFamily: look.font } : {}), ...(look.size ? { fontSize: look.size } : {}) } });
    if (element.localName === "a" && element.hasAttribute("href")) next = withMark(next, { type: "link", attrs: { href: element.getAttribute("href")! } });
    return next;
  }

  /** Words and breaks; "\n" as a node of its own is a line break. */
  function inline(node: Node, marks: Marks, out: NoteNode[], keep: boolean) {
    if (node.nodeType === 3) {
      const raw = (node.nodeValue ?? "").replace(/\u00a0/g, " ");
      const parts = keep ? raw.split("\n") : [raw.replace(/\s+/g, " ")];
      parts.forEach((text, index) => {
        if (index) out.push({ type: "hardBreak" });
        if (text) out.push({ type: "text", text, ...(marks.length ? { marks } : {}) });
      });
      return;
    }
    if (node.nodeType !== 1) return;
    const element = node as Element;
    if (element.localName === "br") return void out.push({ type: "hardBreak" });
    if (element.localName === "input") return void out.push({ type: "text", text: element.hasAttribute("checked") ? "[x] " : "[ ] " });
    if (element.hasAttribute("data-footnote")) return void out.push({ type: "footnote", attrs: { text: element.getAttribute("data-footnote")! } });
    if (element.hasAttribute("data-wiki")) return void out.push({ type: "wikiLink", attrs: { label: (element.textContent ?? "").replace(/^\[\[|\]\]$/g, ""), id: element.getAttribute("data-wiki")! } });
    const own = marksOf(element, marks);
    for (const child of element.childNodes) inline(child, own, out, keep);
  }
  const trimmed = (parts: NoteNode[]) => {
    const next = [...parts];
    while (next.at(-1)?.type === "hardBreak") next.pop();
    if (next[0]?.type === "text") next[0] = { ...next[0], text: next[0].text!.replace(/^[ \t]+/, "") };
    const last = next.at(-1);
    if (last?.type === "text") next[next.length - 1] = { ...last, text: last.text!.replace(/[ \t]+$/, "") };
    return next.filter((part) => part.type !== "text" || part.text);
  };
  const line = (type: string, parts: NoteNode[], attrs?: NoteNode["attrs"]): NoteNode => ({ type, ...(attrs && Object.keys(attrs).length ? { attrs } : {}), ...(parts.length ? { content: parts } : {}) });

  function picture(element: Element): NoteNode | null {
    const number = (name: string) => Number(element.getAttribute(name)) || undefined;
    const attrs: Record<string, string | number | boolean | undefined> = {
      alt: element.getAttribute("alt") || undefined, width: number("data-width"), rotate: number("data-rotate"),
      flipX: element.hasAttribute("data-flip-x") || undefined, flipY: element.hasAttribute("data-flip-y") || undefined,
    };
    const src = element.getAttribute("src") ?? "";
    if (isPictureData(src)) {
      const id = crypto.randomUUID();
      pictures.push({ id, data: src });
      attrs.media = id;
    } else if (element.hasAttribute("data-media")) attrs.media = element.getAttribute("data-media")!;
    else attrs.src = src;
    return { type: "image", attrs: Object.fromEntries(Object.entries(attrs).filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)) };
  }

  /** The blocks inside `parent`. Loose words between blocks become paragraphs, one for each line. */
  function blocks(parent: Element, marks: Marks = [], align?: string): NoteNode[] {
    const out: NoteNode[] = [];
    let run: NoteNode[] = [];
    const flush = () => {
      if (!run.length) return;
      const rows: NoteNode[][] = [[]];
      for (const part of run) if (part.type === "hardBreak") rows.push([]); else rows.at(-1)!.push(part);
      // The last break only ends its line.
      if (rows.length > 1 && !rows.at(-1)!.length) rows.pop();
      const loose = rows.map(lines ? (row) => row : trimmed);
      if (lines || loose.some((row) => row.length)) out.push(...loose.map((row) => line("paragraph", row, align ? { textAlign: align } : undefined)));
      run = [];
    };
    for (const child of parent.childNodes) {
      if (isBlock(child)) { flush(); out.push(...block(child, marks, align)); }
      else if (child.nodeType === 1 && holdsBlock(child as Element)) { flush(); out.push(...blocks(child as Element, marksOf(child as Element, marks), align)); }
      else inline(child, marks, run, lines);
    }
    flush();
    return out;
  }
  function item(element: Element): { checked: boolean | null; content: NoteNode[] } {
    let content = blocks(element);
    if (content[0]?.type !== "paragraph") content = [line("paragraph", []), ...content];
    const first = content[0].content?.[0];
    const box = first?.type === "text" ? CHECK.exec(first.text!) : null;
    const state = element.getAttribute("data-checked");
    if (box) {
      const rest = first!.text!.slice(box[0].length);
      content[0] = line("paragraph", [...(rest ? [{ ...first!, text: rest }] : []), ...content[0].content!.slice(1)], content[0].attrs);
    }
    return { checked: box ? box[1]?.toLowerCase() === "x" || box[2] === "☑" : state === null ? null : state === "true", content };
  }
  function block(element: Element, marks: Marks, from?: string): NoteNode[] {
    const name = element.localName;
    const align = lookOf(element).align ?? from;
    if (name === "img") { const image = picture(element); return image ? [image] : []; }
    if (name === "hr") return [{ type: "horizontalRule" }];
    if (element.hasAttribute("data-page-break")) return [{ type: "pageBreak" }];
    if (name === "ul" || name === "ol") {
      // Browsers put a nested list next to its item instead of inside it.
      const items: ReturnType<typeof item>[] = [];
      for (const child of element.childNodes) {
        if (child.nodeType === 1 && (child as Element).localName === "li") items.push(item(child as Element));
        else if (child.nodeType === 1 || child.nodeValue?.trim()) {
          const wrap = page.createElement("div");
          wrap.append(child.cloneNode(true));
          const inside = blocks(wrap);
          if (items.length) items.at(-1)!.content.push(...inside);
          else items.push({ checked: null, content: inside[0]?.type === "paragraph" ? inside : [line("paragraph", []), ...inside] });
        }
      }
      if (!items.length) return [];
      if (items.some(({ checked }) => checked !== null)) return [{ type: "taskList", content: items.map(({ checked, content }) => ({ type: "taskItem", attrs: { checked: checked === true }, content })) }];
      return [{ type: name === "ol" ? "orderedList" : "bulletList", ...(name === "ol" ? { attrs: { start: Number(element.getAttribute("start")) || 1 } } : {}), content: items.map(({ content }) => ({ type: "listItem", content })) }];
    }
    if (name === "pre") {
      const code = element.querySelector("code");
      const language = /language-(.+)/.exec(code?.className ?? "")?.[1];
      for (const br of element.querySelectorAll("br")) br.replaceWith("\n");
      const text = (element.textContent ?? "").replace(/\n$/, "");
      return [{ type: "codeBlock", ...(language ? { attrs: { language } } : {}), ...(text ? { content: [{ type: "text", text }] } : {}) }];
    }
    if (name === "blockquote" || element.hasAttribute("data-box")) {
      const content = blocks(element, marks);
      return [{ type: name === "blockquote" ? "blockquote" : "textBox", content: content.length ? content : [line("paragraph", [])] }];
    }
    if (name === "table") {
      const rows = [...element.querySelectorAll("tr")].filter((row) => row.closest("table") === element).map((row) => ({
        type: "tableRow",
        content: [...row.children].filter(cell).map((one) => {
          const content = blocks(one);
          const span = (attribute: string) => { const value = Number(one.getAttribute(attribute)); return value > 1 ? { [attribute]: value } : {}; };
          return { type: one.localName === "th" ? "tableHeader" : "tableCell", attrs: { ...span("colspan"), ...span("rowspan") }, content: content.length ? content : [line("paragraph", [])] };
        }),
      })).filter((row) => row.content.length);
      return rows.length ? [{ type: "table", content: rows }] : [];
    }
    if (["thead", "tbody", "tfoot", "tr", "td", "th", "li"].includes(name)) return blocks(element, marks, align);
    const heading = /^h([1-6])$/.exec(name);
    const indent = Math.min(NOTE_INDENTS, Number(element.getAttribute("data-indent")) || 0);
    const attrs = { ...(heading ? { level: Math.min(4, Number(heading[1])) } : {}), ...(align ? { textAlign: align } : {}), ...(indent ? { indent } : {}) };
    if (holdsBlock(element)) return blocks(element, marks, align);
    if (name === "p" || heading) {
      const parts: NoteNode[] = [];
      for (const child of element.childNodes) inline(child, marksOf(element, marks), parts, lines);
      return [line(heading ? "heading" : "paragraph", lines ? trimBreaks(parts) : trimmed(parts), attrs)];
    }
    // A line typed in an editor is often a <div>.
    const inside = blocks(element, marksOf(element, marks), align);
    return inside.length ? inside : lines ? [line("paragraph", [])] : [];
  }
  const trimBreaks = (parts: NoteNode[]) => { const next = [...parts]; if (next.at(-1)?.type === "hardBreak") next.pop(); return next; };

  const content = blocks(page.body);
  const note: NoteNode = { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
  return { content: any ? note : normalizeNoteContent(note), pictures };
}
