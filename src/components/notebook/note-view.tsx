"use client";

import * as React from "react";
import { safeNoteLink, type NoteNode } from "@/lib/notebook";
import { turnOf } from "@/components/notebook/editor/image-view";
import { useT } from "@/lib/i18n/client";

export type FindPicture = (media: string) => Promise<string | null>;
type Look = { picture?: FindPicture; /** Without links, for a card that is one big button. */ flat?: boolean };

function Picture({ attrs = {}, find }: { attrs?: NoteNode["attrs"]; find?: FindPicture }) {
  const [address, setAddress] = React.useState<string | null>(attrs.src ? String(attrs.src) : null);
  const media = attrs.media ? String(attrs.media) : null;
  const place = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    if (!media || !find || !place.current) return;
    let current = true;
    // Only fetched once it comes near the screen.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void find(media).then((found) => { if (current && found) setAddress(found); });
    }, { rootMargin: "300px" });
    observer.observe(place.current);
    return () => { current = false; observer.disconnect(); };
  }, [media, find]);
  return (
    <span ref={place} className={`n-image${address ? "" : " n-waiting"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture kept on this device */}
      {address && <img src={address} alt={String(attrs.alt ?? "")} referrerPolicy="no-referrer" loading="lazy" style={{ width: attrs.width ? `${attrs.width}px` : undefined, transform: turnOf(attrs) || undefined }} />}
    </span>
  );
}

const TAGS: Record<string, string> = { bulletList: "ul", listItem: "li", blockquote: "blockquote", tableRow: "tr", bold: "strong", italic: "em", underline: "u", strike: "s", code: "code", subscript: "sub", superscript: "sup" };

/** Shows a note without the editor. Everything goes through React as text; no HTML is ever put in the page. */
export function NoteView({ content, picture, flat, limit }: { content: NoteNode | null; limit?: number } & Look) {
  const t = useT();
  const show = (node: NoteNode, key: string | number): React.ReactNode => {
    const { attrs = {} } = node;
    if (node.type === "text")
      return (node.marks ?? []).reduce<React.ReactNode>((body, mark, index) => {
        const given = mark.attrs ?? {};
        const own = { key: `${key}.${index}` };
        if (TAGS[mark.type]) return React.createElement(TAGS[mark.type], own, body);
        if (mark.type === "link") return flat || !safeNoteLink(given.href) ? <span {...own} className="n-link">{body}</span> : <a {...own} href={given.href} target="_blank" rel="noopener noreferrer">{body}</a>;
        if (mark.type === "highlight") return <mark {...own} style={{ backgroundColor: given.color }}>{body}</mark>;
        if (mark.type === "textStyle") return <span {...own} style={{ color: given.color, fontFamily: given.fontFamily, fontSize: flat ? undefined : given.fontSize }}>{body}</span>;
        if (mark.type === "insertion") return <ins {...own}>{body}</ins>;
        if (mark.type === "deletion") return <del {...own}>{body}</del>;
        return body;
      }, node.text ?? "");
    const inside = node.content?.map(show);
    const style: React.CSSProperties = { textAlign: attrs.textAlign as React.CSSProperties["textAlign"], marginInlineStart: attrs.indent ? `${Number(attrs.indent) * 2}em` : undefined };
    switch (node.type) {
      case "paragraph": return <p key={key} style={style}>{inside ?? <br />}</p>;
      // One level lower than in the note: the note's title is above it.
      case "heading": return React.createElement(`h${Math.min(6, Number(attrs.level ?? 2) + 1)}`, { key, style, "data-level": attrs.level }, inside);
      case "orderedList": return <ol key={key} start={Number(attrs.start ?? 1)}>{inside}</ol>;
      case "taskList": return <ul key={key} data-type="taskList">{inside}</ul>;
      case "taskItem": return <li key={key} data-type="taskItem" data-checked={attrs.checked === true}><label><span className="n-box" role="img" aria-label={attrs.checked ? t("Done") : t("Not done")} /></label><div>{inside}</div></li>;
      case "codeBlock": return <pre key={key}><code>{inside}</code></pre>;
      case "table": return <div key={key} className="tableWrapper"><table><tbody>{inside}</tbody></table></div>;
      case "tableCell": case "tableHeader": return React.createElement(node.type === "tableHeader" ? "th" : "td", { key, colSpan: attrs.colspan, rowSpan: attrs.rowspan }, inside);
      case "textBox": return <div key={key} data-box="true">{inside}</div>;
      // A list must not call on other websites for notes nobody opened.
      case "image": return flat && !attrs.media ? <p key={key} className="t-muted">{String(attrs.alt || t("Picture from the web"))}</p> : <Picture key={`${key}${attrs.media ?? attrs.src}`} attrs={attrs} find={picture} />;
      case "hardBreak": return <br key={key} />;
      case "horizontalRule": return <hr key={key} />;
      case "pageBreak": return <hr key={key} className="n-break" />;
      case "footnote": return <sup key={key} data-footnote="" title={String(attrs.text ?? "")} />;
      case "wikiLink": return <span key={key} data-wiki="">{`[[${attrs.label ?? ""}]]`}</span>;
      default: return TAGS[node.type] ? React.createElement(TAGS[node.type], { key }, inside) : <React.Fragment key={key}>{inside}</React.Fragment>;
    }
  };
  return <div className="n-text">{(limit ? content?.content?.slice(0, limit) : content?.content)?.map(show)}</div>;
}
