import { documentText, textDocument } from "@/lib/workspace";
import type { NoteNode } from "@/lib/notebook";

/**
 * Puts an edit made on a note's plain text back into its formatted document.
 *
 * The Android app edits notes as text, one line for each top-level block (see
 * documentText). Saving that text as it is would throw away every heading,
 * list, checkbox and link. Blocks whose text did not change stay exactly as
 * they were; a changed paragraph or heading keeps its kind and loses only the
 * formatting inside that line; anything else new becomes a paragraph.
 */
export function mergeNoteText(content: unknown, text: string): NoteNode {
  const blocks = blocksOf(content);
  if (!blocks) return textDocument(text) as NoteNode;
  const before = blocks.map((block) => linesOf(documentText(block)));
  const after = linesOf(text);

  // Forms trim the text, so blank blocks at either end are not a deletion.
  const blank = (index: number) => before[index].every((line) => !line.trim());
  let first = 0;
  let last = blocks.length;
  while (first < last && blank(first)) first++;
  while (last > first && blank(last - 1)) last--;

  const kept = commonBlocks(before, first, last, after);
  const result: NoteNode[] = blocks.slice(0, first);
  let block = first;
  let line = 0;
  for (const [keptBlock, keptLine] of [...kept, [last, after.length] as const]) {
    result.push(...rewrite(blocks.slice(block, keptBlock), after.slice(line, keptLine)));
    if (keptBlock < last) {
      result.push(blocks[keptBlock]);
      block = keptBlock + 1;
      line = keptLine + before[keptBlock].length;
    }
  }
  result.push(...blocks.slice(last));
  return { type: "doc", content: result.length ? result : [{ type: "paragraph" }] };
}

/** Form uploads turn every line break into \r\n, and older notes have kept some. */
const linesOf = (text: string) => text.replace(/\r+(?=\n|$)/g, "").split(/\r|\n/);

function blocksOf(content: unknown): NoteNode[] | null {
  if (!content || typeof content !== "object") return null;
  const node = content as NoteNode;
  return node.type === "doc" && Array.isArray(node.content) ? node.content : null;
}

const paragraph = (text: string): NoteNode => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
});

/** Old blocks between two unchanged ones, and the lines now in their place. */
function rewrite(old: NoteNode[], lines: string[]): NoteNode[] {
  // One line for each block: the lines were edited, not moved.
  if (old.length === lines.length)
    return lines.map((text, index) => {
      const { type, attrs } = old[index];
      if (type !== "heading" && type !== "codeBlock") return paragraph(text);
      return { type, ...(attrs ? { attrs } : {}), ...(text ? { content: [{ type: "text", text }] } : {}) };
    });
  return lines.map(paragraph);
}

/** The longest run of blocks, in order, whose lines are all still there. */
function commonBlocks(before: string[][], first: number, last: number, after: string[]) {
  const matches = (block: number, line: number) =>
    before[block].every((text, offset) => after[line + offset] === text);
  // Same start and end cost nothing; only the middle needs comparing.
  const pairs: [number, number][] = [];
  let top = first;
  let line = 0;
  while (top < last && line < after.length && matches(top, line)) {
    pairs.push([top, line]);
    line += before[top++].length;
  }
  const tail: [number, number][] = [];
  let bottom = last;
  let end = after.length;
  while (bottom > top) {
    const start = end - before[bottom - 1].length;
    if (start < line || !matches(bottom - 1, start)) break;
    tail.unshift([--bottom, start]);
    end = start;
  }
  const rows = bottom - top;
  const columns = end - line;
  // A complete rewrite of a huge note: not worth a table this large.
  if (rows > 0 && columns > 0 && rows * columns <= 4_000_000) {
    const best = Array.from({ length: rows + 1 }, () => new Uint32Array(columns + 1));
    const fits = (row: number, column: number) =>
      column + before[top + row].length <= columns && matches(top + row, line + column);
    for (let row = rows - 1; row >= 0; row--)
      for (let column = columns - 1; column >= 0; column--) {
        best[row][column] = Math.max(best[row + 1][column], best[row][column + 1]);
        if (fits(row, column))
          best[row][column] = Math.max(best[row][column], 1 + best[row + 1][column + before[top + row].length]);
      }
    let row = 0;
    let column = 0;
    while (row < rows && column < columns) {
      if (fits(row, column) && best[row][column] === 1 + best[row + 1][column + before[top + row].length]) {
        pairs.push([top + row, line + column]);
        column += before[top + row].length;
        row++;
      } else if (best[row + 1][column] >= best[row][column + 1]) row++;
      else column++;
    }
  }
  return [...pairs, ...tail];
}
