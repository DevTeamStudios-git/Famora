/** Notes to Markdown and back. Everything a note can hold survives as text. */
import { normalizeNoteContent, safeImageAddress, safeNoteLink, type NoteNode } from "@/lib/notebook";

type Options = {
  /** Leave Markdown that was typed as text as it is, to preview it. */
  raw?: boolean;
  /** The address of a stored picture. */
  picture?: (id: string) => string | undefined;
};
const WRAP: [string, string][] = [["bold", "**"], ["italic", "*"], ["strike", "~~"]];

export function noteToMarkdown(note: NoteNode, { raw = false, picture = () => undefined }: Options = {}): string {
  const footnotes: string[] = [];
  const escape = (text: string) => (raw ? text : text.replace(/[\\`*_[\]~<>]/g, "\\$&"));
  const lineStart = (text: string) => (raw ? text : text.replace(/^(\s*)([#+-]|\d+[.)])(?=\s|$)/, (_, space: string, sign: string) => `${space}${sign.length > 1 ? sign.replace(/[.)]$/, "\\$&") : `\\${sign}`}`));

  function inline(nodes: NoteNode[] = []) {
    return nodes.map((node) => {
      if (node.type === "hardBreak") return "\\\n";
      if (node.type === "wikiLink") return `[[${node.attrs?.label ?? ""}]]`;
      if (node.type === "footnote") return `[^${footnotes.push(String(node.attrs?.text ?? ""))}]`;
      const marks = new Map((node.marks ?? []).map((mark) => [mark.type, mark]));
      if (marks.has("deletion")) return "";
      const text = node.text ?? "";
      if (marks.has("code")) { const fence = text.includes("`") ? "``" : "`"; return `${fence}${text}${fence}`; }
      // Signs around spaces are not read as formatting.
      const [, before, words, after] = /^(\s*)([^]*?)(\s*)$/.exec(text)!;
      if (!words) return text;
      let out = escape(words);
      for (const [type, sign] of WRAP) if (marks.has(type)) out = `${sign}${out}${sign}`;
      for (const [type, tag] of [["underline", "u"], ["subscript", "sub"], ["superscript", "sup"], ["highlight", "mark"]]) if (marks.has(type)) out = `<${tag}>${out}</${tag}>`;
      const link = marks.get("link")?.attrs?.href;
      if (link) out = `[${out}](${link.replace(/[()\s]/g, encodeURIComponent)})`;
      return before + out + after;
    }).join("");
  }
  const indent = (text: string, by: string) => text.split("\n").map((row, index) => (index && row ? by + row : row)).join("\n");

  function block(node: NoteNode): string {
    switch (node.type) {
      case "paragraph": return lineStart(inline(node.content));
      case "heading": return `${"#".repeat(Number(node.attrs?.level ?? 2))} ${inline(node.content)}`;
      case "codeBlock": {
        const text = node.content?.map((part) => part.text ?? "").join("") ?? "";
        const fence = "`".repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((run) => run.length + 1)));
        return `${fence}${node.attrs?.language ?? ""}\n${text}\n${fence}`;
      }
      case "blockquote": case "textBox": return blocks(node.content).split("\n").map((row) => (row ? `> ${row}` : ">")).join("\n");
      case "bulletList": case "orderedList": case "taskList":
        return (node.content ?? []).map((item, index) => {
          const sign = node.type === "orderedList" ? `${Number(node.attrs?.start ?? 1) + index}. ` : node.type === "taskList" ? `- [${item.attrs?.checked ? "x" : " "}] ` : "- ";
          return sign + indent(blocks(item.content, true), node.type === "orderedList" ? "   " : "  ");
        }).join("\n");
      case "table": {
        const rows = (node.content ?? []).map((row) => (row.content ?? []).map((cell) => blocks(cell.content).replace(/\\?\n+/g, "<br>").replaceAll("|", "\\|")));
        const width = Math.max(1, ...rows.map((row) => row.length));
        const write = (row: string[]) => `| ${Array.from({ length: width }, (_, at) => row[at] ?? "").join(" | ")} |`;
        return [write(rows[0] ?? []), write(Array(width).fill("---")), ...rows.slice(1).map(write)].join("\n");
      }
      case "image": return `![${escape(String(node.attrs?.alt ?? ""))}](${node.attrs?.src ?? picture(String(node.attrs?.media)) ?? ""})`;
      case "horizontalRule": case "pageBreak": return "---";
      default: return inline([node]);
    }
  }
  function blocks(nodes: NoteNode[] = [], tight = false): string {
    // Blank lines between blocks; a list follows its item's own line directly.
    return nodes.map((node, index) => (index ? (tight && /List$/.test(node.type) ? "\n" : "\n\n") : "") + block(node)).join("");
  }
  const body = blocks(note.content);
  return `${body}${footnotes.map((text, index) => `${index ? "\n" : "\n\n"}[^${index + 1}]: ${text}`).join("")}\n`;
}

const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^( *)([-*+]|\d{1,4}[.)])(?: +|$)(.*)$/;
const DIVIDER = /^[\s|:-]*-[\s|:-]*$/;

export function markdownToNote(markdown: string): NoteNode {
  const notes = new Map<string, string>();
  const rows = markdown.replace(/\r\n?/g, "\n").split("\n").filter((row) => {
    const note = /^\[\^([^\]]+)\]:\s*(.*)$/.exec(row);
    if (note) notes.set(note[1], note[2]);
    return !note;
  });

  function inline(text: string, marks: NonNullable<NoteNode["marks"]> = []): NoteNode[] {
    const out: NoteNode[] = [];
    let plain = "";
    const write = () => { if (plain) out.push({ type: "text", text: plain, ...(marks.length ? { marks } : {}) }); plain = ""; };
    const wrap = (inside: string, mark: NonNullable<NoteNode["marks"]>[number]) => { write(); out.push(...inline(inside, marks.some((one) => one.type === mark.type) ? marks : [...marks, mark])); };
    // A sign with no partner further on has none for any later one either.
    const alone = new Set<string>();
    /** The words up to the partner of the sign at the start of `rest`, found in one walk. */
    const between = (rest: string, sign: string): string | null => {
      if (alone.has(sign) || !rest.startsWith(sign) || !/\S/.test(rest[sign.length] ?? "")) return null;
      for (let end = rest.indexOf(sign, sign.length + 1); end > 0; end = rest.indexOf(sign, end + 1)) {
        if (/\s/.test(rest[end - 1]) || rest[end - 1] === "\\") continue;
        // "*" must not take half of a "**".
        if (sign.length === 1 && (rest[end + 1] === sign || rest[end - 1] === sign)) { while (rest[end + 1] === sign) end++; if (!rest.slice(1, end).includes(sign.repeat(3))) continue; }
        else if (sign.length === 2 && rest[end + 2] === sign[0]) end++;
        return rest.slice(sign.length, end);
      }
      alone.add(sign);
      return null;
    };
    const paired = (rest: string): [inside: string, length: number, type: string] | null => {
      for (const [sign, type] of [["**", "bold"], ["__", "bold"], ["~~", "strike"], ["*", "italic"]]) {
        const inside = between(rest, sign);
        if (inside) return [inside, inside.length + 2 * sign.length, type];
      }
      return null;
    };
    for (let at = 0; at < text.length; ) {
      const rest = text.slice(at, at + 20_000);
      let match: RegExpExecArray | null;
      const pair = rest[0] === "*" || rest[0] === "_" || rest[0] === "~" ? paired(rest) : null;
      if (pair) { wrap(pair[0], { type: pair[2] }); at += pair[1]; continue; }
      if ((match = /^\\([\\`*_{}[\]()#+\-.!~<>|])/.exec(rest))) plain += match[1];
      else if ((match = /^(?:\\| {2,})?\n|^<br\s*\/?>/i.exec(rest))) { if (match[0] === "\n") plain += " "; else { write(); out.push({ type: "hardBreak" }); } }
      else if (rest[0] === "`" && (match = codeAt(rest))) { write(); out.push({ type: "text", text: match[2].replace(/\n/g, " "), marks: [...marks.filter((mark) => mark.type === "link"), { type: "code" }] }); }
      else if ((match = /^\[\^([^\]]+)\]/.exec(rest)) && notes.has(match[1])) { write(); out.push({ type: "footnote", attrs: { text: notes.get(match[1])! } }); }
      else if ((match = /^\[\[([^\]\n]{1,200})\]\]/.exec(rest))) { write(); out.push({ type: "wikiLink", attrs: { label: match[1] } }); }
      else if ((match = /^\[((?:\\.|[^\]\\])+)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/.exec(rest)) && safeNoteLink(match[2])) wrap(match[1], { type: "link", attrs: { href: match[2] } });
      else if (!/[\p{L}\p{N}]/u.test(text[at - 1] ?? "") && (match = /^_(?=\S)([^_]*?\S)_(?![\p{L}\p{N}])/u.exec(rest))) wrap(match[1], { type: "italic" });
      else if ((match = /^<(u|sub|sup|mark)>([^]*?)<\/\1>/i.exec(rest))) wrap(match[2], { type: { u: "underline", sub: "subscript", sup: "superscript", mark: "highlight" }[match[1].toLowerCase()]! });
      else if ((match = /^https?:\/\/[^\s<>)]+[^\s<>).,;:!?'"]/.exec(rest)) && !marks.some((mark) => mark.type === "link")) wrap(match[0].replace(/[\\`*_[\]~<>]/g, "\\$&"), { type: "link", attrs: { href: match[0] } });
      else { plain += text[at++]; continue; }
      at += match[0].length;
    }
    write();
    return out;
  }
  /** `code`, ``with ` in it``. */
  function codeAt(rest: string): RegExpExecArray | null {
    const fence = /^`+/.exec(rest)![0];
    if (fence.length > 8) return null;
    for (let end = rest.indexOf(fence, fence.length); end > 0; end = rest.indexOf(fence, end + 1)) {
      if (rest[end + fence.length] === "`" || rest[end - 1] === "`") { while (rest[end + 1] === "`") end++; continue; }
      const found = [rest.slice(0, end + fence.length), fence, rest.slice(fence.length, end)] as unknown as RegExpExecArray;
      return found;
    }
    return null;
  }
  const paragraph = (text: string): NoteNode => { const content = inline(text.trim()); return { type: "paragraph", ...(content.length ? { content } : {}) }; };
  const cells = (row: string) => row.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll("\\|", "|"));

  function blocks(lines: string[]): NoteNode[] {
    const out: NoteNode[] = [];
    for (let at = 0; at < lines.length; ) {
      const row = lines[at];
      if (!row.trim()) { at++; continue; }
      const fence = /^ {0,3}(`{3,}|~{3,})\s*([\w+#-]*)/.exec(row);
      if (fence) {
        const text: string[] = [];
        for (at++; at < lines.length && !lines[at].trimStart().startsWith(fence[1]); at++) text.push(lines[at]);
        at++;
        out.push({ type: "codeBlock", ...(fence[2] ? { attrs: { language: fence[2] } } : {}), ...(text.join("\n") ? { content: [{ type: "text", text: text.join("\n") }] } : {}) });
        continue;
      }
      const heading = /^ {0,3}(#{1,6})\s+(.*?)\s*#*$/.exec(row);
      if (heading) { const content = inline(heading[2]); out.push({ type: "heading", attrs: { level: Math.min(4, heading[1].length) }, ...(content.length ? { content } : {}) }); at++; continue; }
      if (RULE.test(row)) { out.push({ type: "horizontalRule" }); at++; continue; }
      const image = /^\s*!\[((?:\\.|[^\]\\])*)\]\(\s*([^\s)]+)[^)]*\)\s*$/.exec(row);
      if (image) {
        const alt = image[1].replace(/\\(.)/g, "$1");
        out.push(safeImageAddress(image[2]) ? { type: "image", attrs: { src: image[2], alt } } : { type: "paragraph", content: [{ type: "text", text: alt || "…" }] });
        at++;
        continue;
      }
      if (/^\s*>/.test(row)) {
        const inside: string[] = [];
        for (; at < lines.length && /^\s*>/.test(lines[at]); at++) inside.push(lines[at].replace(/^\s*> ?/, ""));
        const content = blocks(inside);
        out.push({ type: "blockquote", content: content.length ? content : [{ type: "paragraph" }] });
        continue;
      }
      if (row.includes("|") && DIVIDER.test(lines[at + 1] ?? "") && (lines[at + 1] ?? "").includes("-") && cells(lines[at + 1]).length === cells(row).length) {
        const table: NoteNode[] = [];
        for (let first = true; at < lines.length && lines[at].includes("|") && lines[at].trim(); at++) {
          table.push({ type: "tableRow", content: cells(lines[at]).map((cell) => ({ type: first ? "tableHeader" : "tableCell", content: [paragraph(cell)] })) });
          if (first) { at++; first = false; }
        }
        const width = table[0].content!.length;
        out.push({ type: "table", content: table.map((one) => ({ ...one, content: Array.from({ length: width }, (_, index) => one.content![index] ?? { type: "tableCell", content: [{ type: "paragraph" }] }) })) });
        continue;
      }
      const item = ITEM.exec(row);
      if (item) {
        const ordered = /\d/.test(item[2]);
        const items: NoteNode[] = [];
        let tasks = 0;
        for (let next = ITEM.exec(lines[at] ?? ""); next && /\d/.test(next[2]) === ordered && next[1].length <= item[1].length + 1 && !RULE.test(lines[at]); next = ITEM.exec(lines[at] ?? "")) {
          const inside = [next[3]];
          const depth = next[1].length + 2;
          for (at++; at < lines.length; at++) {
            const blank = !lines[at].trim();
            if (blank ? !/^ {2,}\S/.test(lines[at + 1] ?? "") : lines[at].search(/\S/) < depth) break;
            inside.push(lines[at].slice(Math.min(lines[at].search(/\S|$/), depth + (ordered ? 1 : 0))));
          }
          const box = /^\[([ xX])\](?:\s+|$)/.exec(inside[0]);
          if (box) { tasks++; inside[0] = inside[0].slice(box[0].length); }
          const content = blocks(inside);
          if (content[0]?.type !== "paragraph") content.unshift({ type: "paragraph" });
          items.push({ type: "listItem", attrs: { checked: Boolean(box && box[1] !== " ") }, content });
          // A checklist right after another list is a list of its own.
          const after = ITEM.exec(lines[at + 1] ?? "");
          if (at < lines.length && !lines[at].trim() && after && /^\[[ xX]\]/.test(after[3]) === Boolean(box)) at++;
        }
        const type = tasks ? "taskList" : ordered ? "orderedList" : "bulletList";
        out.push({ type, ...(ordered && !tasks ? { attrs: { start: parseInt(item[2], 10) } } : {}), content: items.map(({ attrs, content }) => (tasks ? { type: "taskItem", attrs, content } : { type: "listItem", content })) });
        continue;
      }
      const words = [row];
      for (at++; at < lines.length && lines[at].trim() && !/^ {0,3}(#{1,6}\s|`{3,}|~{3,}|>)/.test(lines[at]) && !RULE.test(lines[at]) && !ITEM.test(lines[at]) && !/^\s*!\[/.test(lines[at]); at++) words.push(lines[at]);
      out.push(paragraph(words.join("\n")));
    }
    return out;
  }
  const content = blocks(rows);
  return normalizeNoteContent({ type: "doc", content: content.length ? content : [{ type: "paragraph" }] });
}
