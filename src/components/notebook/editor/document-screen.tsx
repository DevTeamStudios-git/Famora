"use client";

import * as React from "react";
import { EditorContent, useEditorState } from "@tiptap/react";
import { BookOpenText, FilePlus2, FileText, FolderOpen, GitPullRequestArrow, Keyboard, List, Maximize, MessageSquare, Minimize, Minus, Plus, Printer, Save, SearchCheck, Target, Timer } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/lib/i18n/client";
import type { NoteNode } from "@/lib/notebook";
import { markdownToNote, noteToMarkdown } from "@/lib/notes/markdown";
import { MARGINS, SPACINGS, readProps } from "@/lib/notes/props";
import type { LocalNote } from "@/lib/notes/records";
import type { NoteSession } from "@/lib/notes/session";
import { countText, plainText } from "@/lib/notes/text";
import { printNote } from "@/components/notebook/files";
import { Menu, type MenuEntry } from "@/components/notebook/menu";
import { useNoteEntries } from "@/components/notebook/note-menu";
import { NoteView } from "@/components/notebook/note-view";
import { PomodoroTimer } from "@/components/notebook/pomodoro";
import { SaveState, SessionNotices } from "@/components/notebook/session-bits";
import { useNotebook, useSession } from "@/components/notebook/context";
import { InsertDialog, type Insert } from "@/components/notebook/editor/dialogs";
import { Changes, Comments, FindBar, Outline, useCommentMarks, useComments } from "@/components/notebook/editor/panels";
import { pageOfCaret, pageSize, setPages } from "@/components/notebook/editor/pages";
import { Toolbar } from "@/components/notebook/editor/toolbar";
import { setTracking, suggestionsIn } from "@/components/notebook/editor/track-changes";
import { useNoteEditor } from "@/components/notebook/editor/use-editor";
import { Button, IconButton } from "@/components/tools/ui";

const MEDIA = "https://picture.invalid/";
/** What Markdown signs in the text would look like. The note itself stays as it is. */
function previewOf(content: NoteNode): NoteNode {
  const back = (node: NoteNode): NoteNode => {
    const src = String(node.attrs?.src ?? "");
    return { ...node, ...(src.startsWith(MEDIA) ? { attrs: { ...node.attrs, src: "", media: src.slice(MEDIA.length) } } : {}), ...(node.content ? { content: node.content.map(back) } : {}) };
  };
  return back(markdownToNote(noteToMarkdown(content, { raw: true, picture: (id) => MEDIA + id })));
}
export const pageLook = (session: NoteSession) => readProps(session.getProps());
export const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export type Mode = "write" | "read" | "markdown";
export type ScreenCalls = { find: () => void; print: () => void; zoom: (step: 1 | -1 | 0) => void; link: () => void };

export function DocumentScreen({ session, note, bare, setBare, register, onOpenFile }: {
  session: NoteSession; note: LocalNote | null;
  /** Full screen: without Famora's own bars around it. */
  bare: boolean; setBare: (bare: boolean) => void;
  /** For the keyboard shortcuts of the whole notebook. */
  register: (calls: ScreenCalls | null) => void; onOpenFile: () => void;
}) {
  const t = useT();
  const nb = useNotebook();
  const { settings, setSetting, ask, keepAs } = nb;
  const state = useSession(session)!;
  const props = readProps(note?.data.props ?? session.getProps());
  const [mode, setMode] = React.useState<Mode>("write");
  const [panel, setPanel] = React.useState<"outline" | "comments" | "changes" | null>(null);
  const [finding, setFinding] = React.useState(false);
  const [insert, setInsert] = React.useState<Insert | null>(null);
  const [active, setActive] = React.useState<string | null>(null);
  const [zoom, setZoom] = React.useState<number | null>(null);
  const [timer, setTimer] = React.useState(false);
  const [preview, setPreview] = React.useState<NoteNode | null>(null);
  const desk = React.useRef<HTMLDivElement>(null);
  const [room, setRoom] = React.useState(0);
  const entries = useNoteEntries();

  const { editor, editable, whole, pages } = useNoteEditor(session, {
    placeholder: t("Start writing…"),
    onComment: (id) => { setActive(id); setPanel("comments"); },
    onLink: ({ id, label }) => {
      const target = nb.notes.find((one) => one.id === id && one.data.status !== "TRASHED") ?? nb.notes.find((one) => one.scope === session.scope && one.data.title === label && one.data.status !== "TRASHED");
      if (target) nb.open(target.id);
      else toast.info(t("The note “{name}” does not exist.", { name: label }), nb.canCreate ? { action: { label: t("Create it"), onClick: () => nb.begin("document", { title: label }) } } : undefined);
    },
    onFootnote: (at, text) => { if (session.canEdit) setInsert({ footnote: at, text }); else toast.info(text); },
  });
  const comments = useComments(note, session.keys);
  useCommentMarks(editor, comments, active, state.shown);
  const facts = useEditorState({ editor, selector: ({ editor: now }) => {
    if (!now) return null;
    const { empty, from, to } = now.state.selection;
    return { text: plainText(now.getJSON() as NoteNode), chosen: empty ? "" : now.state.doc.textBetween(from, to, "\n"), page: pageOfCaret(now), changes: suggestionsIn(now.state.doc).length };
  } });
  const count = React.useMemo(() => countText(facts?.text ?? ""), [facts?.text]);
  const chosen = React.useMemo(() => countText(facts?.chosen ?? ""), [facts?.chosen]);

  React.useEffect(() => {
    if (!desk.current) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    observer.observe(desk.current);
    return () => observer.disconnect();
  }, []);
  // On a phone a whole page would be too small to write on.
  const narrow = room > 0 && room < 700;
  const paged = settings.notebookPages && !narrow && !props.code;
  const size = pageSize(props);
  const fit = paged && room ? Math.min(1, (room - 32) / size.width) : 1;
  const scale = zoom ?? Math.max(0.5, Math.round(fit * 100) / 100);
  const numbers = settings.notebookPageNumbers;
  React.useEffect(() => { session.layOut(paged ? pages : null); }, [session, paged, pages]);
  React.useEffect(() => {
    if (editor && !editor.isDestroyed) setPages(editor, { margins: props.margins, landscape: props.landscape, on: paged, numbers, zoom: scale, word: t("Page") });
  }, [editor, props.margins, props.landscape, paged, numbers, scale, t]);
  React.useEffect(() => {
    if (editor && !editor.isDestroyed) setTracking(editor, { on: props.track && editable, by: nb.info?.me ?? "" });
  }, [editor, props.track, editable, nb.info?.me]);

  // Once, when the goal is reached and not each time it is opened again.
  const before = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (facts === null) return;
    if (props.goal && before.current !== null && before.current < props.goal && count.words >= props.goal) toast.success(t("Word goal reached!"));
    before.current = count.words;
  }, [count.words, props.goal, facts, t]);

  const step = (by: 1 | -1 | 0) => setZoom(by === 0 ? 1 : by > 0 ? (ZOOMS.find((one) => one > scale + 0.01) ?? 3) : ([...ZOOMS].reverse().find((one) => one < scale - 0.01) ?? 0.5));
  const print = async () => printNote({ title: state.title || t("Untitled"), content: session.getContent(), settings: props, pictures: await session.pictures(session.getContent()) });
  React.useEffect(() => {
    register({ find: () => { setMode("write"); setFinding(true); }, print: () => void print(), zoom: step, link: () => { if (editable) setInsert("link"); } });
    return () => register(null);
  });
  const change = (next: Mode) => {
    if (next === "markdown") { try { setPreview(previewOf(session.getContent())); } catch { return void toast.error(t("This text is too long to preview.")); } }
    setMode(next === mode ? "write" : next);
  };
  const open = (which: typeof panel) => setPanel(panel === which ? null : which);

  const file: MenuEntry[] = [
    nb.canCreate && { label: t("New document"), icon: FilePlus2, keys: "Alt+N", run: () => nb.begin("document") },
    nb.canCreate && { label: t("Open a file"), icon: FolderOpen, keys: "Ctrl+O", run: onOpenFile },
    editable && { label: t("Save and keep a version"), icon: Save, keys: "Ctrl+S", run: () => void session.save({ version: true }) },
    { label: t("Print or save as PDF"), icon: Printer, keys: "Ctrl+P", run: () => void print() },
    "line",
    ...(note ? entries(note, session) : [{ label: t("Export"), run: () => ask({ type: "export-open", session }) }]),
  ];
  const layout: MenuEntry[] = [
    { label: t("Margins"), items: MARGINS.map(([margins, name]) => ({ label: t(name), on: props.margins === margins, run: () => keepAs(note ?? session, { margins }) })) },
    { label: t("Orientation"), items: [false, true].map((landscape) => ({ label: landscape ? t("Landscape") : t("Portrait"), on: props.landscape === landscape, run: () => keepAs(note ?? session, { landscape }) })) },
    { label: t("Line spacing"), items: SPACINGS.map((spacing) => ({ label: spacing.toLocaleString(), on: props.spacing === spacing, run: () => keepAs(note ?? session, { spacing }) })) },
  ];
  const view: MenuEntry[] = [
    { label: t("Outline"), icon: List, on: panel === "outline", run: () => open("outline") },
    { label: t("Find and replace"), icon: SearchCheck, keys: "Ctrl+F", run: () => { setMode("write"); setFinding(true); } },
    "line",
    { label: t("Show as pages"), on: settings.notebookPages, off: narrow, run: () => setSetting("notebookPages", !settings.notebookPages) },
    { label: t("Page numbers"), on: numbers, off: !paged, run: () => setSetting("notebookPageNumbers", !numbers) },
    { label: t("Check spelling"), on: settings.notebookSpelling, run: () => setSetting("notebookSpelling", !settings.notebookSpelling) },
    editable && { label: t("Code mode"), on: props.code, run: () => keepAs(note ?? session, { code: !props.code }) },
    "line",
    { label: t("Reading mode"), icon: BookOpenText, on: mode === "read", run: () => change("read") },
    { label: t("Markdown preview"), icon: FileText, on: mode === "markdown", run: () => change("markdown") },
    { label: t("Full screen"), icon: Maximize, on: bare, run: () => setBare(!bare) },
    "line",
    { label: t("Focus timer"), icon: Timer, on: timer, run: () => setTimer(!timer) },
    { label: t("Keyboard shortcuts"), icon: Keyboard, keys: "?", run: () => ask({ type: "shortcuts" }) },
  ];
  const review: MenuEntry[] = [
    editable && { label: t("Track Changes"), icon: GitPullRequestArrow, on: props.track, run: () => keepAs(note ?? session, { track: !props.track }) },
    { label: t("Suggested changes"), on: panel === "changes", run: () => open("changes") },
    note !== null && { label: t("Comments"), icon: MessageSquare, on: panel === "comments", run: () => open("comments") },
    editable && { label: t("Word goal"), icon: Target, run: () => setInsert("goal") },
  ];
  const unresolved = comments.filter((comment) => !comment.parentId && !comment.resolved).length;
  const reading = mode !== "write";
  return (
    <section className="n-doc" aria-label={state.title || t("Untitled")} data-mode={mode}>
      {!(reading && bare) && (
        <header className="n-dochead">
          <input className="n-title" aria-label={t("Title")} placeholder={t("Untitled")} maxLength={200} value={state.title} readOnly={!editable} onChange={(event) => session.setTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); editor?.commands.focus("start"); } }} />
          <SaveState session={session} />
          <nav className="n-menus" aria-label={t("Document menus")}>
            <Menu label={t("File")} className="n-menu-word" items={file}>{t("File")}</Menu>
            {editable && <Menu label={t("Layout")} className="n-menu-word" items={layout}>{t("Layout")}</Menu>}
            <Menu label={t("View")} className="n-menu-word" items={view}>{t("View")}</Menu>
            <Menu label={t("Review")} className="n-menu-word" items={review}>{t("Review")}</Menu>
            {note && <IconButton look="ghost" label={unresolved ? t("Comments: {count}", { count: unresolved }) : t("Comments")} onClick={() => open("comments")} aria-pressed={panel === "comments"}><MessageSquare size={18} />{unresolved > 0 && <b className="n-count">{unresolved}</b>}</IconButton>}
          </nav>
        </header>
      )}
      <SessionNotices session={session} note={note} whole={whole} />
      {reading
        ? <div className="n-modebar"><span className="t-muted">{mode === "read" ? t("Reading mode") : t("Markdown preview. Your note is not changed.")}</span><Button onClick={() => { setMode("write"); }}>{t("Back to writing")}</Button></div>
        : editor && editable && <Toolbar editor={editor} session={session} paged={paged} insert={setInsert} />}
      {finding && editor && !reading && <FindBar editor={editor} onClose={() => setFinding(false)} />}
      <div className="n-work">
        <div className="n-desk" ref={desk} onKeyDown={(event) => { if (event.key === "Escape" && reading) setMode("write"); }}>
          {/* The editor stays alive behind the preview, so nothing typed can get lost. */}
          <div hidden={mode === "markdown"} className={`n-paper${paged ? " paged" : ""}${props.code ? " n-code" : ""}`}
            style={{ zoom: scale, "--n-line": props.spacing, ...(paged ? { width: size.width, minHeight: size.height, padding: size.margin } : {}) } as React.CSSProperties}>
            {whole ? <EditorContent editor={editor} /> : <NoteView content={session.getContent()} picture={session.picture} />}
            {paged && numbers && <span className="n-lastpage" aria-hidden>{t("Page")} {pages}</span>}
          </div>
          {mode === "markdown" && <div className="n-paper" style={{ zoom: scale, "--n-line": props.spacing } as React.CSSProperties}><NoteView content={preview} picture={session.picture} /></div>}
        </div>
        {editor && panel === "outline" && <Outline editor={editor} onClose={() => setPanel(null)} />}
        {editor && panel === "changes" && <Changes editor={editor} editable={editable} onClose={() => setPanel(null)} />}
        {editor && note && panel === "comments" && <Comments editor={editor} note={note} comments={comments} keys={session.keys} active={active} setActive={setActive} onClose={() => setPanel(null)} />}
      </div>
      <footer className="n-status">
        <span className="t-num" data-testid="word-count" title={t("{count} characters · {sentences} sentences · {paragraphs} paragraphs · {minutes} min to read", { count: count.characters, sentences: count.sentences, paragraphs: count.paragraphs, minutes: count.minutes })}>
          {chosen.words ? t("{part} of {count} words", { part: chosen.words, count: count.words }) : t("{count} words", { count: count.words })}<span className="n-wide"> · {t("{count} characters", { count: count.characters })}</span>
        </span>
        {props.goal > 0 && <span className="n-goal"><progress max={props.goal} value={Math.min(count.words, props.goal)} aria-label={t("Word goal")} /><span className="t-num">{Math.min(100, Math.floor((count.words / props.goal) * 100))}%</span></span>}
        {paged && <span className="t-num" data-testid="page-count">{t("Page {page} of {pages}", { page: Math.min(facts?.page ?? 1, pages), pages })}</span>}
        {Boolean(facts?.changes) && <button type="button" className="n-link" onClick={() => open("changes")}>{t("Suggested changes")}: {facts!.changes}</button>}
        {timer && <PomodoroTimer />}
        <span className="n-zoom" role="group" aria-label={t("Zoom")}>
          <IconButton look="ghost" label={t("Zoom out")} onClick={() => step(-1)}><Minus size={16} /></IconButton>
          <Menu label={t("Zoom")} className="n-menu-word t-num" items={[{ label: t("Fit the width"), on: zoom === null, run: () => setZoom(null) }, ...[0.5, 0.8, 1, 1.25, 1.5, 2].map((one) => ({ label: `${Math.round(one * 100)}%`, on: zoom === one, run: () => setZoom(one) }))]}>{Math.round(scale * 100)}%</Menu>
          <IconButton look="ghost" label={t("Zoom in")} onClick={() => step(1)}><Plus size={16} /></IconButton>
        </span>
        {bare && <IconButton look="ghost" label={t("Leave full screen")} onClick={() => setBare(false)}><Minimize size={16} /></IconButton>}
      </footer>
      {insert && editor && <InsertDialog what={insert} editor={editor} goal={props.goal} onGoal={(goal) => keepAs(note ?? session, { goal })} onClose={() => setInsert(null)} />}
    </section>
  );
}
