# Notebook: storage, sync, roles and locks

Family notes (`/notebook`) and personal notes (`/notebook/personal`) share one
store in the browser, one sync route and one set of rules.

## Where notes live

Notes stay in `notebook_pages`, as editor JSON checked by `normalizeNoteContent`.
They are not in `tool_records`: those are limited to 64 KB, belong to one member
and cannot be shared or read by the Android app.

In the browser, `NoteStore` (`src/lib/notes/store.ts`) keeps them in IndexedDB,
one database per member. Everything is read from and written there first.
Unsaved typing is kept there as a draft. A browser that refuses IndexedDB gets
the same store in memory, and the page says so.

## Sync

`POST /api/notebook/sync` takes changes and the stamps of the notes the device
has, and answers with every note whose stamp differs and the ids that are gone.
There is no cursor, so a note that starts or stops being shared is handled like
any other change. `rev` goes up with every update of a page through a database
trigger, so every way of writing a note is noticed.

An edit names the `rev` it grew from. When the note has moved on, the server
writes nothing and sends the newer note; the device joins the two and sends the
result. The rules, in `src/lib/notes/records.ts` and `merge.ts`:

- Different blocks, list items, words, tags and settings are joined.
- When both changed the same words, both versions stay, one after the other, and
  the note says so until the member has seen it.
- Throwing something away never wins from an edit.
- Work on a note the member may no longer change becomes a note of their own.
- What the server refuses stays on the device, with the reason.

We chose this over a CRDT such as Yjs because the stored format stays the one
installed Android apps read, and because locked notes can be joined on the
device without the server reading them. It is not made for typing in the same
line at the same moment: that gives two versions of the line.

## The Android app

It edits notes as plain text (`src/server/notes/text.ts`). `mergeNoteText` keeps
the formatting. Every note it loads carries `rev` in its values, which installed
versions send back, so a save never undoes what the web wrote meanwhile. Locked
notes are shown as locked and cannot be edited there.

## Roles

`owner`, `editor`, `commenter` and `viewer`, decided in
`src/server/notebook-access.ts` for every request. In the family notebook the
family's permissions decide. A note a member may not see gets the same answer as
one that does not exist. Only the owner shares, locks, pins, archives and trashes
a personal note. Its history is for those who can edit it.

## Locked notes

`src/lib/notes/seal.ts`: AES-256-GCM with a key from the passphrase (PBKDF2,
SHA-256, 600,000 rounds). Title, tags and text are encrypted in the browser. The
server, the search, the versions, IndexedDB and drafts only hold the result and
the name the member chose to show. The key is kept in memory while the note is
open and forgotten when it closes. A lost passphrase cannot be recovered.

Locking an existing note first encrypts all its earlier versions, then the note;
the server refuses the lock while a readable version is left. What this cannot
reach:

- database backups made before the note was locked, until they expire;
- another device that is offline, until it connects again. Edits waiting there
  stay readable on that device until the note is unlocked and they are joined.

Only personal notes that are not shared can be locked.

## Text from outside

Everything stored passes `normalizeNoteContent`, `noteTitleSchema` and
`noteTagsSchema`, in the browser and again on the server. Pasted HTML first goes
through `cleanHtml` (`src/lib/notes/html.ts`); use it for every import too. Never
put note text into the page as HTML.

`src/lib/csp.ts` holds the content security policy. The script rules are
enforced on every page. The rules for pictures, media, frames and connections
are report-only until they have been watched against the live services.

Keys of AI providers never go to the browser. No feature uses one yet.

## Database

Apply in this order, before deploying code that uses them. The first only adds.

1. `prisma/migrations/20261230090000_notebook_sync`
2. `supabase/migrations/20261230090100_notebook_server_only.sql`

## Tests

- `pnpm exec vitest run src/lib/notes`
- `NOTES_TEST_DATABASE_URL=… pnpm exec vitest run -c vitest.integration.config.ts src/integration/notebook.test.ts`
  against a throwaway Postgres with the Prisma migrations. Skipped without the variable.
- `e2e-auth/notebook.spec.ts`. The offline test skips itself on a development server.

## The editor

TipTap, one module per concern in `src/components/notebook/editor/`: nodes and
marks, pictures, code colors, pages, comments, suggestions, find and replace. A
`NoteSession` (`src/lib/notes/session.ts`) owns the open note: it keeps a draft
at least every 0.4 seconds (and a rescue copy in localStorage when the page goes
away, never for a locked note), saves after 1.2 seconds without typing (unless the member
turned that off), and joins changes that arrive meanwhile. Content the editor
cannot show in full is shown read-only and never written back.

Pages are only drawn. `pages.ts` measures the lines and puts the space between
two pages in as a decoration, so nothing about pages is stored in the text
except breaks the member adds. On narrow screens the text runs on.

One note is either a `document` or a `quick` note. Color, folder, reminder and
page layout live in `props`, joined key by key; keys a version does not know are
kept. Folders and label colors are in `notebook_groups`, comments in
`notebook_comments` (tied to the words they quote, not to a place in the text),
pictures in `notebook_media`, and who has a note open in `notebook_presence`.

Autosave does not make a version each time: one every five minutes, one before
much text disappears, one when somebody else takes over, and one when asked.

Reminders show while Famora is open. There is no push message yet.

## Import from NotePad Pro

`notepad-pro-export.ts` makes the code that reads the old app's storage. It has
to run where the old app does not: that app empties its first document whenever
it starts. It reads a fixed list of keys; the old AI key is not among them.
`notepad-pro.ts` turns the file into notes without trusting anything in it, and
`import.ts` adds them. Ids come from the old ids, so importing twice adds nothing
twice. Notes that had a PIN are encrypted with a new passphrase or left out.

Copies in the old app's cloud and in its desktop version are not read.

## Migrations

In this order, before the web app that needs them. They only add; the release
before this one keeps working on them. Run each SQL file under `supabase/` right
after the one above it, because until then its tables are not closed to clients.
The two for `tool_records` (`20261229090000` and `20261229090100`) come first.

1. `prisma/migrations/20261230090000_notebook_sync`
2. `supabase/migrations/20261230090100_notebook_server_only.sql`
3. `prisma/migrations/20261231090000_notebook_editor`
4. `supabase/migrations/20261231090100_notebook_editor_server_only.sql`
