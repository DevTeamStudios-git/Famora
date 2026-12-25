"use client";

import * as React from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { ArrowDown, ArrowUp, Check, CornerDownRight, Replace, ReplaceAll, RotateCcw, Trash2, X } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n/client";
import type { NoteNode } from "@/lib/notebook";
import type { KeyRing } from "@/lib/notes/seal";
import { COMMENT_CHARS, commentsAfter, openComment, sealComment, type CommentAnchor, type CommentText, type NoteComment } from "@/lib/notes/organise";
import { canEditNote, type LocalNote } from "@/lib/notes/records";
import { outlineOf } from "@/lib/notes/text";
import { anchorOf, placesOf, showComments } from "@/components/notebook/editor/comment-marks";
import { goTo, replaceMatches, search, searchOf } from "@/components/notebook/editor/find";
import { decide, suggestionsIn, type Suggestion } from "@/components/notebook/editor/track-changes";
import { useNotebook } from "@/components/notebook/context";
import { Button, IconButton } from "@/components/tools/ui";

export function FindBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = React.useState(() => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ").slice(0, 200));
  const [words, setWords] = React.useState("");
  const [exact, setExact] = React.useState(false);
  const [said, setSaid] = React.useState("");
  const field = React.useRef<HTMLInputElement>(null);
  const { matches, at } = useEditorState({ editor, selector: ({ editor: active }) => searchOf(active) });
  React.useEffect(() => { search(editor, query, exact); }, [editor, query, exact]);
  React.useEffect(() => { field.current?.select(); return () => { if (!editor.isDestroyed) search(editor, "", false); }; }, [editor]);
  const close = () => { onClose(); editor.commands.focus(); };
  const replace = (all: boolean) => {
    const count = replaceMatches(editor, words, all);
    if (all) setSaid(t("Replaced: {count}.", { count }));
    else goTo(editor, 0);
  };
  return (
    <form className="n-find" role="search" onSubmit={(event) => { event.preventDefault(); goTo(editor, 1); }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
      <input ref={field} className="t-field" aria-label={t("Find")} placeholder={t("Find")} value={query} onChange={(event) => { setQuery(event.target.value); setSaid(""); }} autoFocus />
      <span className="t-muted t-num" role="status">{said || (query ? (matches.length ? `${at + 1} / ${matches.length}` : t("Nothing found")) : "")}</span>
      <IconButton look="ghost" label={t("Previous")} disabled={!matches.length} onClick={() => goTo(editor, -1)}><ArrowUp size={18} /></IconButton>
      <IconButton look="ghost" label={t("Next")} disabled={!matches.length} onClick={() => goTo(editor, 1)}><ArrowDown size={18} /></IconButton>
      <label className="n-check"><input type="checkbox" checked={exact} onChange={(event) => setExact(event.target.checked)} />{t("Match capitals")}</label>
      {editor.isEditable && <>
        <input className="t-field" aria-label={t("Replace with")} placeholder={t("Replace with")} value={words} onChange={(event) => setWords(event.target.value)} />
        <IconButton look="ghost" label={t("Replace")} disabled={!matches.length} onClick={() => replace(false)}><Replace size={18} /></IconButton>
        <IconButton look="ghost" label={t("Replace all")} disabled={!matches.length} onClick={() => replace(true)}><ReplaceAll size={18} /></IconButton>
      </>}
      <IconButton look="ghost" label={t("Close")} onClick={close}><X size={18} /></IconButton>
    </form>
  );
}

export function Side({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  return (
    <aside className="n-side" aria-label={title}>
      <div className="t-head"><h2>{title}</h2><IconButton look="ghost" label={t("Close")} onClick={onClose}><X size={18} /></IconButton></div>
      {children}
    </aside>
  );
}
function jump(editor: Editor, from: number, to = from) {
  editor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
}

export function Outline({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const t = useT();
  const entries = useEditorState({ editor, selector: ({ editor: active }) => outlineOf(active.getJSON() as NoteNode) });
  const go = (index: number) => {
    let count = 0;
    editor.state.doc.descendants((node, at) => { if (node.type.name === "heading" && count++ === index) jump(editor, at + 1); return true; });
  };
  return (
    <Side title={t("Outline")} onClose={onClose}>
      {entries.length ? (
        <ul className="n-picks">{entries.map((entry) => <li key={entry.index} style={{ paddingInlineStart: `${(entry.level - 1) * 14}px` }}><button type="button" onClick={() => go(entry.index)}>{entry.text || t("Empty heading")}</button></li>)}</ul>
      ) : <p className="t-muted">{t("Headings in the text show up here.")}</p>}
    </Side>
  );
}

export function Changes({ editor, editable, onClose }: { editor: Editor; editable: boolean; onClose: () => void }) {
  const t = useT();
  const when = useWhen();
  const found = useEditorState({ editor, selector: ({ editor: active }) => suggestionsIn(active.state.doc) });
  const answer = (accept: boolean, which?: Suggestion[]) => decide(editor, accept, which);
  return (
    <Side title={t("Suggested changes")} onClose={onClose}>
      {!found.length && <p className="t-muted">{t("Nothing to decide. With Track Changes on, new and removed words wait here for a decision.")}</p>}
      {found.length > 0 && editable && <div className="t-actions"><Button onClick={() => answer(true)}>{t("Accept all")}</Button><Button onClick={() => answer(false)}>{t("Reject all")}</Button></div>}
      <ul className="n-notes">
        {found.map((one) => (
          <li key={`${one.type}${one.from}`}>
            <button type="button" className="n-quote" onClick={() => jump(editor, one.from, one.to)}>{one.type === "insertion" ? <ins>{one.text.slice(0, 200) || t("Picture")}</ins> : <del>{one.text.slice(0, 200) || t("Picture")}</del>}</button>
            <p className="t-muted">{one.type === "insertion" ? t("Added") : t("Removed")}{one.by && ` · ${one.by}`}{one.at && ` · ${when(one.at)}`}</p>
            {editable && <div className="t-actions">
              <IconButton look="ghost" label={t("Accept")} onClick={() => answer(true, [one])}><Check size={18} /></IconButton>
              <IconButton look="ghost" label={t("Reject")} onClick={() => answer(false, [one])}><X size={18} /></IconButton>
            </div>}
          </li>
        ))}
      </ul>
    </Side>
  );
}

export function useWhen() {
  const locale = useLocale();
  return React.useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
    return (value: string | number) => { const date = new Date(typeof value === "string" && value.length === 16 ? `${value}Z` : value); return Number.isNaN(date.getTime()) ? "" : format.format(date); };
  }, [locale]);
}

/** The comments of a note, readable also when it is locked and open. */
export function useComments(note: LocalNote | null, keys?: KeyRing) {
  const { ops, info } = useNotebook();
  const all = React.useMemo(() => (note ? commentsAfter(note.id, note.comments, ops, info?.me ?? "") : []), [note, ops, info]);
  const [opened, setOpened] = React.useState<Record<string, CommentText>>({});
  React.useEffect(() => {
    let current = true;
    const closed = all.filter((comment) => comment.sealed);
    if (!note || !closed.length) return;
    void Promise.all(closed.map(async ({ id, sealed }) => { const key = keys?.get(sealed!); return key ? [id, await openComment(key, note.id, sealed!).catch(() => null)] as const : null; }))
      .then((found) => { if (current) setOpened(Object.fromEntries(found.filter((entry): entry is [string, CommentText] => Boolean(entry?.[1])))); });
    return () => { current = false; };
  }, [all, note, keys]);
  return React.useMemo(() => all.map((comment) => ({ ...comment, text: comment.text ?? opened[comment.id] ?? null })), [all, opened]);
}

export function Comments({ editor, note, comments, keys, active, setActive, onClose }: {
  editor: Editor; note: LocalNote; comments: NoteComment[]; keys?: KeyRing; active: string | null; setActive: (id: string | null) => void; onClose: () => void;
}) {
  const t = useT();
  const when = useWhen();
  const { store, perform } = useNotebook();
  const [resolved, setResolved] = React.useState(false);
  const [body, setBody] = React.useState("");
  const [reply, setReply] = React.useState("");
  const field = React.useId();
  const may = note.role !== "viewer";
  const picked = useEditorState({ editor, selector: ({ editor: now }) => (now.state.selection.empty ? "" : now.state.doc.textBetween(now.state.selection.from, now.state.selection.to, " ").slice(0, 120)) });
  const threads = comments.filter((comment) => !comment.parentId && comment.resolved === resolved);

  const say = async (text: string, anchor: CommentAnchor | null, parentId: string | null) => {
    const key = note.data.sealed && keys?.get(note.data.sealed);
    if (note.data.sealed && !key) return;
    const words = { body: text.trim(), anchor };
    const id = crypto.randomUUID();
    await perform(async () => store.run({ op: "comment", id, pageId: note.id, parentId, text: key ? null : words, sealed: key ? await sealComment(key, note.id, words) : null }));
    if (!parentId) setActive(id);
  };
  const change = (id: string, state: { resolved?: boolean; removed?: true }) => void perform(() => store.run({ op: "comment-state", id, pageId: note.id, ...state }));
  const show = (comment: NoteComment) => {
    setActive(comment.id);
    const place = placesOf(editor).find((one) => one.id === comment.id);
    if (place) jump(editor, place.from, place.to);
  };
  const line = (comment: NoteComment) => (
    <>
      <p className="t-muted"><b>{comment.name || t("Former member")}</b> · {when(comment.createdAt)}</p>
      <p className="n-said">{comment.text?.body ?? t("Encrypted")}</p>
    </>
  );
  return (
    <Side title={t("Comments")} onClose={onClose}>
      {may && (
        <form className="t-group" onSubmit={(event) => {
          event.preventDefault();
          if (!body.trim()) return;
          const { from, to } = editor.state.selection;
          void say(body, from < to ? anchorOf(editor.state.doc, from, to) : null, null);
          setBody("");
        }}>
          <label htmlFor={field} className="t-muted">{picked ? t("About “{words}”", { words: picked }) : t("Select words first to comment on them, or write about the whole note.")}</label>
          <textarea id={field} className="t-field" rows={3} maxLength={COMMENT_CHARS} value={body} placeholder={t("Write a comment…")} onChange={(event) => setBody(event.target.value)} />
          <Button look="primary" type="submit" disabled={!body.trim()}>{t("Comment")}</Button>
        </form>
      )}
      <label className="n-check"><input type="checkbox" checked={resolved} onChange={(event) => setResolved(event.target.checked)} />{t("Show resolved ones")}</label>
      {!threads.length && <p className="t-muted">{resolved ? t("No resolved comments.") : t("No comments yet.")}</p>}
      <ul className="n-notes">
        {threads.map((comment) => (
          <li key={comment.id} data-active={comment.id === active ? "" : undefined}>
            {comment.text?.anchor && <button type="button" className="n-quote" onClick={() => show(comment)}>{comment.text.anchor.quote.slice(0, 160)}</button>}
            {line(comment)}
            {comments.filter((one) => one.parentId === comment.id).map((one) => (
              <div key={one.id} className="n-reply">{line(one)}{(one.mine || note.canDelete) && <IconButton look="ghost" label={t("Delete comment")} onClick={() => change(one.id, { removed: true })}><Trash2 size={16} /></IconButton>}</div>
            ))}
            {may && comment.id === active && !comment.resolved && (
              <form className="n-reply" onSubmit={(event) => { event.preventDefault(); if (!reply.trim()) return; void say(reply, null, comment.id); setReply(""); }}>
                <input className="t-field" aria-label={t("Reply")} placeholder={t("Reply")} maxLength={COMMENT_CHARS} value={reply} onChange={(event) => setReply(event.target.value)} />
              </form>
            )}
            <div className="t-actions">
              {may && !comment.resolved && comment.id !== active && <IconButton look="ghost" label={t("Reply")} onClick={() => { setReply(""); setActive(comment.id); }}><CornerDownRight size={18} /></IconButton>}
              {(comment.mine || canEditNote(note.role)) && <IconButton look="ghost" label={comment.resolved ? t("Open again") : t("Resolve")} onClick={() => change(comment.id, { resolved: !comment.resolved })}>{comment.resolved ? <RotateCcw size={18} /> : <Check size={18} />}</IconButton>}
              {(comment.mine || note.canDelete) && <IconButton look="ghost" label={t("Delete comment")} onClick={() => change(comment.id, { removed: true })}><Trash2 size={18} /></IconButton>}
            </div>
          </li>
        ))}
      </ul>
    </Side>
  );
}

/** Marks the commented words, looked up again whenever the typing rests. */
export function useCommentMarks(editor: Editor | null, comments: NoteComment[], active: string | null, version: number) {
  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const open = comments.flatMap(({ id, resolved, text }) => (!resolved && text?.anchor ? [{ id, anchor: text.anchor }] : []));
    const show = () => { if (!editor.isDestroyed) showComments(editor, open, active); };
    show();
    if (!open.length) return;
    let timer: number | undefined;
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(show, 800); };
    editor.on("update", later);
    return () => { window.clearTimeout(timer); editor.off("update", later); };
  }, [editor, comments, active, version]);
}
