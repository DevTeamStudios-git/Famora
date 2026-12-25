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
