import { Fragment, type ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "@/lib/shared/markdown";

/** Markdown as React elements. No HTML from the file is ever used. */
export function Markdown({ source }: { source: string }) {
  return <div className="space-y-4 break-words text-[15px] leading-relaxed">{renderBlocks(parseMarkdown(source))}</div>;
}

const HEADINGS = ["text-2xl", "text-xl", "text-lg", "text-base", "text-[15px]", "text-sm"];

const renderBlocks = (blocks: Block[]): ReactNode => blocks.map((block, i) => <Fragment key={i}>{renderBlock(block)}</Fragment>);

function renderBlock(block: Block): ReactNode {
  switch (block.type) {
    case "heading":
      // The page has its own h1, so the file's headings start one level down.
      return (
        <div role="heading" aria-level={Math.min(block.level + 1, 6)} className={`font-medium leading-snug ${HEADINGS[block.level - 1]}`}>
          {renderInline(block.children)}
        </div>
      );
    case "paragraph":
      return <p className="whitespace-pre-line">{renderInline(block.children)}</p>;
    case "code":
      return (
        <pre className="overflow-x-auto rounded-xl bg-muted p-4 font-mono text-[13px] leading-relaxed">
          <code>{block.text}</code>
        </pre>
      );
    case "quote":
      return <blockquote className="space-y-3 border-l-2 border-input pl-4 text-muted-foreground">{renderBlocks(block.blocks)}</blockquote>;
    case "rule":
      return <hr />;
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {block.head.map((cell, i) => (
                  <th key={i} className="border px-3 py-2 text-left font-medium">
                    {renderInline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j} className="border px-3 py-2 align-top">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "list": {
      const items = block.items.map((item, i) => (
        <li key={i} className={item.checked === null ? "space-y-2" : "flex list-none gap-2.5"}>
          {item.checked === null ? (
            renderBlocks(item.blocks)
          ) : (
            <>
              <input type="checkbox" checked={item.checked} readOnly disabled className="mt-1.5 size-4 shrink-0" />
              <div className="min-w-0 space-y-2">{renderBlocks(item.blocks)}</div>
            </>
          )}
        </li>
      ));
      return block.ordered ? (
        <ol start={block.start} className="list-decimal space-y-1.5 pl-6">
          {items}
        </ol>
      ) : (
        <ul className="list-disc space-y-1.5 pl-6">{items}</ul>
      );
    }
  }
}

const renderInline = (parts: Inline[]): ReactNode =>
  parts.map((part, i) => {
    switch (part.type) {
      case "text":
        return part.text;
      case "code":
        return (
          <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
            {part.text}
          </code>
        );
      case "strong":
        return (
          <strong key={i} className="font-semibold">
            {renderInline(part.children)}
          </strong>
        );
      case "em":
        return <em key={i}>{renderInline(part.children)}</em>;
      case "del":
        return <del key={i}>{renderInline(part.children)}</del>;
      case "link":
        return (
          <a key={i} href={part.url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
            {renderInline(part.children)}
          </a>
        );
    }
  });
