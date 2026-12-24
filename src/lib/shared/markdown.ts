// A small Markdown reader. It returns plain data, which each app turns into its
// own elements, so nothing in a family member's file can ever become HTML.
// Raw HTML stays visible as text and images become links: a note can't load
// anything from another site just by being opened.

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong" | "em" | "del"; children: Inline[] }
  | { type: "link"; url: string; children: Inline[] };

export type Block =
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "quote"; blocks: Block[] }
  | { type: "list"; ordered: boolean; start: number; items: { checked: boolean | null; blocks: Block[] }[] }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | { type: "rule" };

const MAX_DEPTH = 6;
/** Longer runs of text are shown as they are, so no file can stall the page. */
const MAX_INLINE = 5000;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)/;
const TABLE_LINE = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

export function parseMarkdown(source: string): Block[] {
  return blocks(source.replace(/\r\n?/g, "\n").split("\n"), 0);
}

function blocks(lines: string[], depth: number): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      const code: string[] = [];
      for (i++; i < lines.length && !isClosing(lines[i], fence); i++) code.push(lines[i]);
      i++;
      out.push({ type: "code", text: code.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      out.push({ type: "heading", level: heading[1].length, children: inline(stripClosingHashes(heading[2])) });
      i++;
      continue;
    }
    if (line.length < 200 && RULE.test(line)) {
      out.push({ type: "rule" });
      i++;
      continue;
    }
    if (depth < MAX_DEPTH && QUOTE.test(line)) {
      const quoted: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) quoted.push(lines[i].replace(QUOTE, ""));
      out.push({ type: "quote", blocks: blocks(quoted, depth + 1) });
      continue;
    }
    if (depth < MAX_DEPTH && ITEM.test(line)) {
      const [list, next] = readList(lines, i, depth);
      out.push(list);
      i = next;
      continue;
    }
    if (line.includes("|") && isTableLine(lines[i + 1])) {
      const head = cells(line);
      const rows: Inline[][][] = [];
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes("|"); i++) {
        const row = cells(lines[i]);
        rows.push(head.map((_, column) => row[column] ?? []));
      }
      out.push({ type: "table", head, rows });
      continue;
    }
    const text = [line.trim()];
    for (i++; i < lines.length && lines[i].trim() && !startsBlock(lines[i], depth); i++) text.push(lines[i].trim());
    out.push({ type: "paragraph", children: inline(text.join("\n")) });
  }
  return out;
}

const isClosing = (line: string, fence: string) => {
  const text = line.trim();
  return text.length >= fence.length && text[0] === fence[0] && [...text].every((c) => c === fence[0]);
};
const isTableLine = (line: string | undefined) =>
  line !== undefined && line.length < 1000 && line.includes("-") && line.includes("|") && TABLE_LINE.test(line);
const startsBlock = (line: string, depth: number) =>
  FENCE.test(line) ||
  HEADING.test(line) ||
  (line.length < 200 && RULE.test(line)) ||
  (depth < MAX_DEPTH && (QUOTE.test(line) || ITEM.test(line)));
const stripClosingHashes = (text: string) => {
  const trimmed = text.trim();
  let end = trimmed.length;
  while (end > 0 && trimmed[end - 1] === "#") end--;
  return end < trimmed.length && (end === 0 || trimmed[end - 1] === " ") ? trimmed.slice(0, end).trimEnd() : trimmed;
};

function readList(lines: string[], from: number, depth: number): [Block, number] {
  const first = ITEM.exec(lines[from])!;
  const ordered = /\d/.test(first[2]);
  const items: { checked: boolean | null; blocks: Block[] }[] = [];
  let i = from;
  while (i < lines.length) {
    const marker = ITEM.exec(lines[i]);
    if (!marker || /\d/.test(marker[2]) !== ordered || (lines[i].length < 200 && RULE.test(lines[i]))) break;
    const indent = marker[1].length + marker[2].length + 1;
    const content = [lines[i].slice(marker[0].length)];
    for (i++; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) {
        // A blank line belongs to the item only if indented text follows.
        const next = lines[i + 1];
        if (next === undefined || !next.trim() || leading(next) < Math.min(indent, 2)) break;
        content.push("");
      } else if (leading(line) >= Math.min(indent, 2)) content.push(line.replace(/^[ \t]+/, (s) => s.slice(Math.min(indent, s.length))));
      else if (startsBlock(line, depth)) break;
      else content.push(line);
    }
    const task = /^\[([ xX])\][ \t]+/.exec(content[0]);
    if (task) content[0] = content[0].slice(task[0].length);
    items.push({ checked: task ? task[1] !== " " : null, blocks: blocks(content, depth + 1) });
    // One blank line between two items keeps them in the same list.
    if (i + 1 < lines.length && !lines[i].trim() && ITEM.test(lines[i + 1])) i++;
  }
  return [{ type: "list", ordered, start: ordered ? parseInt(first[2], 10) : 1, items }, i];
}
const leading = (line: string) => /^[ \t]*/.exec(line)![0].replace(/\t/g, "    ").length;

const cells = (line: string): Inline[][] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .slice(0, 30)
    .map((cell) => inline(cell.trim()));

// Every repeat is bounded, which keeps matching fast on hostile input.
const TOKEN = new RegExp(
  [
    /\\([!-/:-@[-`{-~])/, // 1 escaped character
    /`([^`\n]{1,500})`/, // 2 code
    /!?\[([^[\]]{0,300})\]\(<?([^\s()<>]{1,2000})>?(?:[ \t]+"[^"\n]{0,200}")?\)/, // 3, 4 link or image
    /<?(https?:\/\/[^\s<>]{1,2000})>?/, // 5 plain address
    /\*\*([^\n]{1,500}?)\*\*/, // 6
    /__([^\n]{1,500}?)__(?!\w)/, // 7
    /~~([^\n]{1,500}?)~~/, // 8
    /\*([^\s*][^*\n]{0,500}?)\*/, // 9
    /(?<!\w)_([^\s_][^_\n]{0,500}?)_(?!\w)/, // 10
  ]
    .map((part) => part.source)
    .join("|"),
  "g",
);

export function inline(source: string, depth = 0): Inline[] {
  if (source.length > MAX_INLINE || depth > 4) return source ? [{ type: "text", text: source }] : [];
  const out: Inline[] = [];
  const text = (value: string) => {
    const last = out.at(-1);
    if (!value) return;
    if (last?.type === "text") last.text += value;
    else out.push({ type: "text", text: value });
  };
  let at = 0;
  for (const m of source.matchAll(TOKEN)) {
    text(source.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1] !== undefined) text(m[1]);
    else if (m[2] !== undefined) out.push({ type: "code", text: m[2] });
    else if (m[4] !== undefined) {
      const url = safeUrl(m[4]);
      if (url) out.push({ type: "link", url, children: m[3] ? inline(m[3], depth + 1) : [{ type: "text", text: m[4] }] });
      else text(m[3]);
    } else if (m[5] !== undefined) {
      const trailing = /[.,;:!?)\]'"*_]{0,5}$/.exec(m[5])![0];
      const address = m[5].slice(0, m[5].length - trailing.length);
      const url = safeUrl(address);
      if (url) out.push({ type: "link", url, children: [{ type: "text", text: address }] });
      else text(address);
      text(trailing);
    } else if (m[6] ?? m[7]) out.push({ type: "strong", children: inline(m[6] ?? m[7], depth + 1) });
    else if (m[8]) out.push({ type: "del", children: inline(m[8], depth + 1) });
    else out.push({ type: "em", children: inline(m[9] ?? m[10], depth + 1) });
  }
  text(source.slice(at));
  return out;
}

/** Only addresses that open a web page or an email. */
export function safeUrl(address: string): string | null {
  try {
    const url = new URL(address);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export type PreviewLine = { text: string; heading: boolean };

/** The first lines as they read once formatted, for a post's card. */
export function markdownPreview(source: string, max = 8): PreviewLine[] {
  const out: PreviewLine[] = [];
  const add = (text: string, heading = false) => {
    for (const line of text.split("\n")) if (line.trim()) out.push({ text: line, heading });
  };
  const walk = (list: Block[], indent: string) => {
    for (const block of list) {
      if (out.length >= max) return;
      if (block.type === "heading") add(indent + plainText(block.children), true);
      else if (block.type === "paragraph") add(indent + plainText(block.children));
      else if (block.type === "code") add(block.text);
      else if (block.type === "quote") walk(block.blocks, indent);
      else if (block.type === "table") for (const row of [block.head, ...block.rows]) add(row.map(plainText).join(" · "));
      else if (block.type === "list")
        block.items.forEach((item, i) => {
          const mark = item.checked !== null ? (item.checked ? "☑" : "☐") : block.ordered ? `${block.start + i}.` : "•";
          const [first, ...rest] = item.blocks;
          if (first?.type === "paragraph") {
            add(`${indent}${mark} ${plainText(first.children)}`);
            walk(rest, `${indent}   `);
          } else walk(item.blocks, indent);
        });
    }
  };
  walk(blocks(source.replace(/\r\n?/g, "\n").split("\n"), 0), "");
  return out.slice(0, max);
}
const plainText = (parts: Inline[]): string =>
  parts.map((part) => ("children" in part ? plainText(part.children) : part.text)).join("");
