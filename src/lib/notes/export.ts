/** Notes as files. Everything the member wrote is escaped; nothing is run. */
import type { NoteNode } from "@/lib/notebook";
import { noteToMarkdown } from "@/lib/notes/markdown";
import type { NoteSettings } from "@/lib/notes/props";
import { countText, plainText } from "@/lib/notes/text";

export const EXPORTS = [["html", "Web page (HTML)"], ["txt", "Plain text"], ["doc", "Word (DOC)"], ["md", "Markdown"]] as const;
export type ExportFormat = (typeof EXPORTS)[number][0];
/** Where to find a stored picture, as a data: address. */
export type Pictures = ReadonlyMap<string, string>;

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
const TAGS: Record<string, string> = { bulletList: "ul", listItem: "li", blockquote: "blockquote", table: "table", tableRow: "tr", tableCell: "td", tableHeader: "th", taskList: "ul" };
const MARKS: Record<string, string> = { bold: "strong", italic: "em", underline: "u", strike: "s", code: "code", subscript: "sub", superscript: "sup" };

/** Suggestions are written as if they were accepted. */
export function noteToHtml(note: NoteNode, pictures: Pictures = new Map()): string {
  const footnotes: string[] = [];
  const attr = (name: string, value: string) => ` ${name}="${escapeHtml(value)}"`;
  function render(node: NoteNode): string {
    const { attrs = {} } = node;
    if (node.type === "text") {
      if (node.marks?.some((mark) => mark.type === "deletion")) return "";
      let body = escapeHtml(node.text ?? "");
      for (const mark of node.marks ?? []) {
        const given = mark.attrs ?? {};
        if (MARKS[mark.type]) body = `<${MARKS[mark.type]}>${body}</${MARKS[mark.type]}>`;
        else if (mark.type === "link") body = `<a${attr("href", given.href)} rel="noopener noreferrer">${body}</a>`;
        else if (mark.type === "highlight") body = `<mark${attr("style", `background-color: ${given.color}`)}>${body}</mark>`;
        else if (mark.type === "textStyle") body = `<span${attr("style", [given.color && `color: ${given.color}`, given.fontFamily && `font-family: '${given.fontFamily}'`, given.fontSize && `font-size: ${given.fontSize}`].filter(Boolean).join("; "))}>${body}</span>`;
      }
      return body;
    }
    const inside = (node.content ?? []).map(render).join("");
    const style = [attrs.textAlign && `text-align: ${attrs.textAlign}`, attrs.indent && `margin-left: ${Number(attrs.indent) * 2}em`].filter(Boolean).join("; ");
    const look = style ? attr("style", style) : "";
    switch (node.type) {
      case "doc": return inside;
      case "paragraph": return `<p${look}>${inside || "<br>"}</p>`;
      case "heading": return `<h${attrs.level}${look}>${inside}</h${attrs.level}>`;
      case "orderedList": return `<ol${attrs.start && attrs.start !== 1 ? attr("start", String(attrs.start)) : ""}>${inside}</ol>`;
      case "taskItem": return `<li style="list-style: none">${attrs.checked ? "☑" : "☐"} ${inside.replace(/^<p>([^]*?)<\/p>/, "$1")}</li>`;
      case "codeBlock": return `<pre><code${attrs.language ? attr("class", `language-${attrs.language}`) : ""}>${inside}</code></pre>`;
      case "textBox": return `<div style="border: 2px solid #777; border-radius: 6px; padding: 12px; margin: 10px 0">${inside}</div>`;
      case "hardBreak": return "<br>";
      case "horizontalRule": return "<hr>";
      case "pageBreak": return `<div style="page-break-after: always"></div>`;
      case "wikiLink": return escapeHtml(`[[${attrs.label ?? ""}]]`);
      case "footnote": return `<sup>${footnotes.push(String(attrs.text ?? ""))}</sup>`;
      case "image": {
        const src = attrs.src ? String(attrs.src) : pictures.get(String(attrs.media));
        if (!src) return attrs.alt ? `<p>${escapeHtml(String(attrs.alt))}</p>` : "";
        const turn = [attrs.rotate && `rotate(${attrs.rotate}deg)`, attrs.flipX && "scaleX(-1)", attrs.flipY && "scaleY(-1)"].filter(Boolean).join(" ");
        return `<p><img${attr("src", src)}${attr("alt", String(attrs.alt ?? ""))}${attrs.width ? attr("width", String(attrs.width)) : ""}${attr("style", `max-width: 100%${turn ? `; transform: ${turn}` : ""}`)}></p>`;
      }
      case "tableCell": case "tableHeader": {
        const tag = TAGS[node.type];
        return `<${tag}${attrs.colspan ? attr("colspan", String(attrs.colspan)) : ""}${attrs.rowspan ? attr("rowspan", String(attrs.rowspan)) : ""}>${inside}</${tag}>`;
      }
      default: return TAGS[node.type] ? `<${TAGS[node.type]}>${inside}</${TAGS[node.type]}>` : inside;
    }
  }
  const body = render(note);
  return footnotes.length ? `${body}<hr><ol>${footnotes.map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ol>` : body;
}

const PADDING = { narrow: "48px", normal: "96px", wide: "144px" };
export type ExportNote = { title: string; content: NoteNode; settings: Pick<NoteSettings, "margins" | "landscape" | "spacing">; pictures: Pictures };
export function exportNote(format: ExportFormat, { title, content, settings, pictures }: ExportNote): { text: string; mime: string; extension: string } {
  const heading = `<h1>${escapeHtml(title)}</h1>`;
  const css = `body{font-family:Calibri,Arial,sans-serif;font-size:11pt;line-height:${settings.spacing}}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}pre{background:#f3f3f3;padding:10px;white-space:pre-wrap}blockquote{border-left:4px solid #bbb;margin-left:0;padding-left:1em}`;
  switch (format) {
    case "html":
      return { mime: "text/html", extension: ".html", text: `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>${css}body{box-sizing:border-box;max-width:${settings.landscape ? 1123 : 850}px;margin:0 auto;padding:${PADDING[settings.margins]}}@media(max-width:700px){body{padding:20px}}@page{size:A4 ${settings.landscape ? "landscape" : "portrait"};margin:${PADDING[settings.margins]}}@media print{body{padding:0;max-width:none}}pre,table,img,blockquote{break-inside:avoid}h1,h2,h3,h4{break-after:avoid}</style></head><body>${heading}${noteToHtml(content, pictures)}</body></html>\n` };
    case "doc":
      // Word reads HTML that says it is a Word document.
      return { mime: "application/msword", extension: ".doc", text: `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>@page Section1{size:${settings.landscape ? "841.9pt 595.3pt;mso-page-orientation:landscape" : "595.3pt 841.9pt"};margin:${parseInt(PADDING[settings.margins], 10) * 0.75}pt}div.Section1{page:Section1}${css}</style></head><body><div class="Section1">${heading}${noteToHtml(content, pictures)}</div></body></html>` };
    case "md": return { mime: "text/markdown", extension: ".md", text: `# ${title}\n\n${noteToMarkdown(content, { picture: (id) => pictures.get(id) })}` };
    case "txt": return { mime: "text/plain", extension: ".txt", text: `${title}\n${"=".repeat([...title].length)}\n\n${plainText(content)}\n` };
  }
}

export const TEMPLATE_WORDS = ["TITLE", "CONTENT", "DATE", "WORD_COUNT", "PAGE_COUNT", "AUTHOR"] as const;
/** Replaced in one go, so {{TITLE}} inside the text itself stays as it is. */
export function fillTemplate(template: string, values: Record<(typeof TEMPLATE_WORDS)[number], string>) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (whole, word: string) => (Object.hasOwn(values, word) ? values[word as keyof typeof values] : whole));
}
export const templateValues = (title: string, content: NoteNode, date: string, pages: number, author: string) => {
  const text = plainText(content);
  return { TITLE: title, CONTENT: text, DATE: date, WORD_COUNT: String(countText(text).words), PAGE_COUNT: String(pages), AUTHOR: author };
};

/** A name every system accepts. */
export const fileName = (title: string, extension: string) =>
  `${title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/[. ]+$/, "").trim().slice(0, 120) || "note"}${extension}`;
export const safeExtension = (value: string) => { const plain = value.trim().replace(/^\.+/, ""); return /^[A-Za-z0-9]{1,10}$/.test(plain) ? `.${plain}` : ".txt"; };
