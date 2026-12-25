/**
 * Makes HTML from outside (a paste, an old file) harmless before anything
 * reads it. Only the elements a note can hold survive, with only the few
 * attributes they need; the editor's schema then takes what it knows.
 * Browser only: DOMParser documents are inert, nothing in them runs or loads.
 */
import { safeNoteLink } from "@/lib/notebook";

const KEPT = new Set([
  "p", "div", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code",
  "strong", "b", "em", "i", "u", "s", "strike", "del", "a", "span", "section", "article", "label", "input",
  "table", "thead", "tbody", "tfoot", "tr", "td", "th",
]);
/** Gone with everything inside; any other unknown element leaves its words. */
const DROPPED =
  "script, style, noscript, template, iframe, frame, frameset, object, embed, applet, portal, svg, math, link, meta, base, title, head, audio, video, canvas, textarea, select, button";
const ATTRIBUTES: Record<string, (value: string, element: Element) => boolean> = {
  href: (value, element) => element.localName === "a" && value.length <= 2000 && safeNoteLink(value),
  start: (value, element) => element.localName === "ol" && /^\d{1,4}$/.test(value),
  type: (value, element) => element.localName === "input" && value === "checkbox",
  checked: (_, element) => element.localName === "input",
  class: (value, element) => element.localName === "code" && /^language-[\w+#-]{1,30}$/.test(value),
  // How the editor marks its own lists and slices on the clipboard.
  "data-type": (value) => value === "taskList" || value === "taskItem",
  "data-checked": (value) => value === "true" || value === "false",
  "data-pm-slice": (value) => value.length <= 2000,
};
export const PASTE_CHARS = 2_000_000;

export function cleanHtml(html: string): string {
  if (html.length > PASTE_CHARS) return "";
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
    for (const { name, value } of [...element.attributes])
      if (!ATTRIBUTES[name.toLowerCase()]?.(value, element)) element.removeAttribute(name);
    if (element.localName === "input" && element.getAttribute("type") !== "checkbox") element.remove();
  }
  return page.body.innerHTML;
}
