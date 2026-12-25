/**
 * One open note: what is typed is kept on this device within half a second,
 * saved when the member stops typing (or presses Save), and joined with what
 * changes elsewhere meanwhile. The screen only shows what this says.
 */
import { noteContentSchema, noteTagsSchema, type NoteNode, type NotebookScope } from "@/lib/notebook";
import { sameValue } from "@/lib/notes/merge";
import { saveNoteEdit } from "@/lib/notes/locked";
import { dataOfBytes, preparePicture } from "@/lib/notes/pictures";
import type { NoteKind, NoteProps } from "@/lib/notes/props";
import { EMPTY_NOTE, asSecret, canEditNote, mergeSecrets, type LocalNote } from "@/lib/notes/records";
import { KeyRing, openBytes, sealBytes, sealNote, type NoteSecret, type Sealed } from "@/lib/notes/seal";
import { isSealed, mediaIn, type NoteStore } from "@/lib/notes/store";

export type SessionState = {
  title: string;
  tags: string[];
  /** Goes up when the content changed other than by typing. */
  shown: number;
  /** Typed and not in the saved note yet. */
  unsaved: boolean;
  saving: boolean;
  /** Typed earlier and never saved. */
  restored: boolean;
  problem: string | null;
  /** Locked elsewhere: its text cannot be read or saved without the passphrase. */
  shut: boolean;
  /** Both versions of a place had to be kept. */
  conflicts: number;
};
type Start = { id: string; scope: NotebookScope; kind: NoteKind; props: NoteProps; opened: NoteSecret; now: NoteSecret; note: LocalNote | null; keys?: KeyRing; restored: boolean };
export type SessionOptions = { autosave: boolean; untitled: string };
const KEEP_AFTER = 400;
const SAVE_AFTER = 1200;

export const newDraftKey = (scope: NotebookScope, kind: NoteKind, id: string) => `new:${scope}:${kind}:${id}`;
/** "new:personal" is a draft from before there were two kinds. */
export function readDraftKey(key: string): { scope: NotebookScope; kind: NoteKind; id: string | null } | null {
  const [, scope, kind, id] = /^new:(personal|family)(?::(document|quick):([0-9a-f-]{36}))?$/.exec(key) ?? [];
  return scope ? { scope: scope as NotebookScope, kind: (kind as NoteKind) ?? "document", id: id ?? null } : null;
}

export class NoteSession {
  readonly id: string;
  readonly scope: NotebookScope;
  readonly kind: NoteKind;
  readonly keys: KeyRing | undefined;
  state: SessionState;
  private listeners = new Set<() => void>();
  /** What the note said when `typed` was last joined with it. */
  private base: NoteSecret;
  private content: NoteNode;
  /** The editor's own document, read only when it is needed. */
  private reading: (() => NoteNode) | null = null;
  private props: NoteProps;
  private saved: LocalNote | null;
  private queue: Promise<unknown> = Promise.resolve();
  private keepTimer: ReturnType<typeof setTimeout> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private edits = 0;
  private ended = false;
  private forget: () => void;
  private addresses = new Map<string, Promise<string | null>>();
  private made: string[] = [];
  private draftKey: string;
  options: SessionOptions;
  /** As the screen laid it out, once it did. */
  pages: number | null = null;
  layOut(pages: number | null) { this.pages = pages; }
  setOptions(options: SessionOptions) {
    const begun = options.autosave && !this.options.autosave;
    this.options = options;
    if (begun && this.state.unsaved) this.touched();
  }

  constructor(private store: NoteStore, start: Start, options: SessionOptions, oldDraft?: string) {
    ({ id: this.id, scope: this.scope, kind: this.kind, props: this.props, keys: this.keys, note: this.saved, opened: this.base } = start);
    this.options = options;
    this.content = start.now.content;
    this.draftKey = oldDraft ?? (start.note ? start.id : newDraftKey(start.scope, start.kind, start.id));
    this.state = { title: start.now.title, tags: start.now.tags, shown: 0, unsaved: start.restored, saving: false, restored: start.restored, problem: null, shut: false, conflicts: 0 };
    this.forget = store.subscribe(() => this.follow());
    if (this.saved) this.follow();
  }

  /** Opens a note, going on from what was typed before when that was not saved. */
  static async open(store: NoteStore, note: LocalNote, secret: NoteSecret, keys: KeyRing | undefined, options: SessionOptions) {
    let [opened, now, restored] = [secret, secret, false];
    const draft = canEditNote(note.role) && note.readable ? await store.getDraft(note.id) : undefined;
    if (draft) {
      const read = async (value: NoteSecret | Sealed) => (isSealed(value) ? keys!.open(note.id, value) : value);
      try {
        now = await read(draft.now);
        opened = draft.opened ? await read(draft.opened) : secret;
        restored = true;
      } catch { /* Encrypted with an earlier passphrase: the saved note is all there is. */ }
    }
    const session = new NoteSession(store, { id: note.id, scope: note.scope, kind: note.data.kind, props: note.data.props, opened, now, note, keys, restored }, options);
    // Nobody may type again before leaving: save it like anything else that was typed.
    if (restored) session.touched();
    return session;
  }
  static async draft(store: NoteStore, key: string, options: SessionOptions) {
    const place = readDraftKey(key);
    const draft = await store.getDraft(key);
    if (!place || !draft || isSealed(draft.now)) return null;
    const empty: NoteSecret = { title: "", tags: [], content: EMPTY_NOTE };
    const session = new NoteSession(store, { ...place, id: place.id ?? crypto.randomUUID(), props: {}, opened: empty, now: draft.now, note: null, restored: true }, options, key);
    session.touched();
    return session;
  }
  /** A new note is not in the notebook before something is written in it. */
  static fresh(store: NoteStore, { scope, kind, props = {}, title = "", tags = [], content = EMPTY_NOTE }: { scope: NotebookScope; kind: NoteKind; props?: NoteProps; title?: string; tags?: string[]; content?: NoteNode }, options: SessionOptions) {
    const now: NoteSecret = { title, tags, content };
    const session = new NoteSession(store, { id: crypto.randomUUID(), scope, kind, props, opened: { title: "", tags: [], content: EMPTY_NOTE }, now, note: null, restored: false }, options);
    // Started from a template or a file: that is already worth keeping.
    if (content !== EMPTY_NOTE) session.touched();
    return session;
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => void this.listeners.delete(listener); };
  private set(change: Partial<SessionState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  get isNew() { return !this.saved; }
  get canEdit() { return !this.saved || (canEditNote(this.saved.role) && this.saved.readable && !this.state.shut); }
  getContent() {
    if (this.reading) { this.content = this.reading(); this.reading = null; }
    return this.content;
  }
  private typed = (): NoteSecret => ({ title: this.state.title, tags: this.state.tags, content: this.getContent() });

  /** The member typed in the text; `read` gives all of it. */
  write(read: () => NoteNode) { this.reading = read; this.touched(); }
  setTitle(title: string) { this.set({ title }); this.touched(); }
  setTags(tags: string[]) { this.set({ tags }); this.touched(); }
  /** For a note that is not saved yet; a saved one is changed in the store. */
  setProps(props: NoteProps) { this.props = props; this.set({}); this.touched(); }
  getProps = () => this.saved?.data.props ?? this.props;

  private touched() {
    if (!this.canEdit) return;
    this.edits++;
    if (!this.state.unsaved || this.state.problem) this.set({ unsaved: true, problem: null });
    // Not put off by the next key: someone who types without a pause is kept too.
    this.keepTimer ??= setTimeout(() => void this.keep(), KEEP_AFTER);
    if (!this.options.autosave) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.save(), SAVE_AFTER);
  }
  private run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => {});
    return next;
  }

  /** Keeps what is typed on this device, encrypted when the note is. */
  keep = () => {
    clearTimeout(this.keepTimer);
    this.keepTimer = undefined;
    if (!this.state.unsaved) return this.queue;
    const [now, opened] = [this.typed(), this.base];
    return this.run(async () => {
      // Saved while this waited for its turn.
      if (!this.state.unsaved) return;
      const seal = this.saved?.data.sealed;
      const key = seal && this.keys?.get(seal);
      // A lock only opens onto a valid note, so half-typed parts are made to fit.
      const fit = { content: now.content, title: now.title.trim().slice(0, 200) || opened.title || this.options.untitled, tags: now.tags };
      await this.store.setDraft(this.draftKey, key ? { opened: await sealNote(key, this.id, opened), now: await sealNote(key, this.id, fit) } : { opened, now });
    }).catch(() => this.set({ problem: "Your change could not be saved on this device." }));
  };
  /** Before the page goes away: there is no time to wait for anything. */
  leave = () => {
    if (!this.state.unsaved) return;
    const key = this.draftKey;
    if (!this.saved?.data.sealed) this.store.rescue(key, { opened: this.base, now: this.typed() });
    // Still here after all, as when only another tab was opened.
    void this.keep().then(() => { if (!this.state.problem) this.store.rescue(key, null); });
  };

  /** Saves what is typed. False when it could not be; it is still kept. */
  save = async ({ version = false }: { version?: boolean } = {}): Promise<boolean> => {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.state.unsaved && this.canEdit) {
      this.set({ saving: true });
      const done = await this.run(() => this.commit()).catch((error: unknown) => {
        this.set({ problem: messageOf(error) });
        void this.keep();
        return false;
      });
      this.set({ saving: false });
      if (!done) return false;
    }
    if (version && this.saved) await this.store.run({ op: "version", pageId: this.id, name: null });
    return true;
  };
  private async commit() {
    const edits = this.edits;
    const typed = this.typed();
    let content = noteContentSchema.parse(typed.content);
    const tags = noteTagsSchema.parse(typed.tags);
    // An emptied title is somebody about to type a new one.
    const title = typed.title.trim() || this.base.title || this.options.untitled;
    content = await this.adopt(content);
    const at: NoteSecret = { title, tags, content };
    if (this.saved) {
      const conflicts = await saveNoteEdit(this.store, this.id, this.base, at, this.keys, { quiet: true });
      if (conflicts) this.set({ conflicts: this.state.conflicts + conflicts });
    } else {
      this.saved = await this.store.create(this.scope, { ...at, sealed: null, status: "ACTIVE", isPinned: false, isFavorite: false, kind: this.kind, props: this.props }, { id: this.id });
    }
    this.base = at;
    if (edits === this.edits) {
      clearTimeout(this.keepTimer);
      this.keepTimer = undefined;
      this.set({ unsaved: false, restored: false });
      await this.store.setDraft(this.draftKey, null);
    }
    if (this.draftKey !== this.id) {
      await this.store.setDraft(this.draftKey, null);
      this.draftKey = this.id;
    }
    await this.join();
    return true;
  }
  /** Pictures that came along from another note get a copy of their own. */
  private async adopt(content: NoteNode) {
    const own = await this.store.ownMedia(this.id, content);
    if (!own.media.length) return content;
    const key = this.key();
    for (const media of own.media) await this.store.addMedia(key ? { ...media, ...(await sealBytes(key, this.id, media.bytes)) } : media);
    this.content = own.content;
    this.set({ shown: this.state.shown + 1 });
    return own.content;
  }
  private key = () => { const sealed = this.saved?.data.sealed; return sealed ? this.keys?.get(sealed) : undefined; };

  /** The note may have changed in another tab or on another device. */
  private follow() {
    const next = this.store.snapshot.notes.find((note) => note.id === this.id);
    if (!next || next === this.saved || this.ended) return;
    if (this.saved && next.edit === this.saved.edit && next.rev === this.saved.rev && next.stamp === this.saved.stamp && next.role === this.saved.role) return;
    void this.run(() => this.join()).catch(() => {});
  }
  private async join() {
    const note = await this.store.get(this.id);
    if (!note || this.ended) return;
    const may = this.canEdit;
    this.saved = note;
    // What the member may do can change while the note is open.
    if (this.canEdit !== may) this.set({});
    const sealed = note.data.sealed;
    if ((sealed && !this.keys?.get(sealed)) || note.blocked) { if (!this.state.shut) this.set({ shut: true }); return; }
    const now = sealed ? await this.keys!.open(this.id, sealed) : asSecret(note.data);
    if (this.state.shut) this.set({ shut: false });
    if (sameValue(now, this.base)) return;
    // From here on nothing waits, so no keystroke can fall in between.
    let typed = this.typed();
    try { typed = { ...typed, content: noteContentSchema.parse(typed.content), title: typed.title.trim() || this.base.title }; } catch { /* Too large to save now; joined as it is. */ }
    const { value, conflicts } = this.state.unsaved ? mergeSecrets(this.base, typed, now) : { value: now, conflicts: 0 };
    this.base = now;
    const fresh = !sameValue(value.content, typed.content);
    if (fresh) { this.content = value.content; this.reading = null; }
    this.set({
      title: value.title === typed.title ? this.state.title : value.title, tags: value.tags,
      shown: this.state.shown + (fresh ? 1 : 0), conflicts: this.state.conflicts + conflicts, unsaved: this.state.unsaved && !sameValue(value, now),
    });
  }

  /** Throws away what was typed and not saved. */
  async discard() {
    clearTimeout(this.keepTimer);
    this.keepTimer = undefined;
    clearTimeout(this.saveTimer);
    await this.run(async () => {
      await this.store.setDraft(this.draftKey, null);
      const note = this.saved && (await this.store.get(this.id));
      if (note) this.base = note.data.sealed ? await this.keys!.open(this.id, note.data.sealed) : asSecret(note.data);
      this.content = this.base.content;
      this.reading = null;
      this.set({ title: this.base.title, tags: this.base.tags, unsaved: false, restored: false, problem: null, shown: this.state.shown + 1 });
    });
  }
  /** Leaves the note. Saves first, or keeps what was typed when saving is not automatic. */
  async close() {
    if (this.state.unsaved) await (this.options.autosave ? this.save() : this.keep());
    await this.queue;
    this.ended = true;
    clearTimeout(this.keepTimer);
    clearTimeout(this.saveTimer);
    this.forget();
    this.listeners.clear();
    for (const address of this.made) URL.revokeObjectURL(address);
  }

  /* ---------------------------------------------------------- pictures */
  private async bytesOf(id: string) {
    const media = await this.store.getMedia(this.id, id);
    if (!media) return null;
    if (!media.lock) return media;
    const key = this.keys?.get(media.lock);
    return key ? { ...media, bytes: await openBytes(key, this.id, media.lock, media.bytes) } : null;
  }
  /** The address to show a picture with. It lives as long as this session. */
  picture = (id: string): Promise<string | null> => {
    const known = this.addresses.get(id);
    if (known) return known;
    const address = this.bytesOf(id).catch(() => null).then((media) => {
      if (!media || this.ended) { this.addresses.delete(id); return null; }
      const url = URL.createObjectURL(new Blob([media.bytes], { type: media.mime }));
      this.made.push(url);
      return url;
    });
    this.addresses.set(id, address);
    return address;
  };
  /** Every picture as text, for a file that has to stand on its own. */
  async pictures(content: NoteNode): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const id of new Set(mediaIn(content))) {
      const media = await this.bytesOf(id).catch(() => null);
      if (media) found.set(id, dataOfBytes({ mime: media.mime as "image/webp", bytes: media.bytes }));
    }
    return found;
  }
  /** Stores a picture and gives the id to show it by. */
  addPicture(source: Uint8Array<ArrayBuffer>, id = crypto.randomUUID() as string): Promise<string> {
    const stored = (async () => {
      const { mime, bytes } = await preparePicture(source);
      const key = this.key();
      if (this.saved?.data.sealed && !key) throw new Error("This note was locked on another device. Close it and open it with the passphrase; what you typed is kept.");
      await this.store.addMedia({ id, pageId: this.id, mime, ...(key ? await sealBytes(key, this.id, bytes) : { bytes, lock: null }) });
      return id;
    })();
    // Shown as soon as it is stored, not looked for before.
    const shown = stored.then(() => { this.addresses.delete(id); return this.picture(id); }, () => { this.addresses.delete(id); return null; });
    this.addresses.set(id, shown);
    return stored;
  }
  /** A picture pasted from another note: a copy under a new id, or null. */
  async copyPicture(from: string, id: string) {
    const place = this.store.ownMedia(this.id, { type: "image", attrs: { media: from } }).then(async ({ media: [other] }) => {
      const media = other ?? (await this.bytesOf(from).catch(() => null));
      if (!media) return null;
      await this.addPicture(media.bytes, id);
      return this.picture(id);
    });
    this.addresses.set(id, place.catch(() => null));
    await place;
  }
}

export const messageOf = (error: unknown) => {
  const issue = (error as { issues?: { message: string }[] } | null)?.issues?.[0];
  return issue?.message ?? (error instanceof Error ? error.message : "Something went wrong. Please try again.");
};
