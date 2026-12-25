# Personal tools (Calculator, Clock and what they share)

The tools live under `/tools/*` in `src/app/(family)/tools/(personal)`. They belong
to one member, work without a connection, and follow the member to other devices.

## Adding a tool

1. Set `ready: true` in `src/lib/tools/catalog.ts` when it is finished. Until then
   it is not listed. A new path also goes in `TOOL_PATHS` in `public/sw.js`
   (a test compares the two lists).
2. Wrap the page in `<ToolSurface title=…>` from `src/components/tools/surface.tsx`;
   use the controls in `ui.tsx` and the `--t-*` tokens in `suite.css`.
3. Describe its settings like `SUITE_SETTINGS` in `src/lib/tools/settings.ts`, with
   keys such as `clock.face`, and add them to `SETTING_GROUPS`. Search, reset,
   profiles, undo and backups then work by themselves. Read them with
   `useToolSettings(defs)`.
4. Keep content in records: `useToolRecords(tool, kind)` to read,
   `useToolStore().edit([...])` to write. Check data when reading it: it may come
   from an imported file or a newer version.
5. Load lazy parts once while idle, or they are missing offline.
6. Calculations go in modules without browser code, with tests.

## Saving and syncing

Changes go to IndexedDB first and wait there until `POST /api/tools/sync` has taken
them. `src/lib/tools/records.ts` holds the rules both sides follow: edits to
different fields are joined, the later edit wins a shared field, and a deletion
never beats an edit. The server numbers each member's changes (`tool_records.rev`)
one device at a time, so a device never misses one. Records are at most 64 KB.

Signing out ends on `/login`, which removes the data and kept pages from the
browser. Changes that were never sent stay for the same member's next sign-in.

## Database

`prisma/migrations/20261229090000_tool_records`, then
`supabase/migrations/20261229090100_tool_records_server_only.sql`. Both only add.
Apply them before deploying code that uses them.

## Calculator

`src/lib/tools/calculator` has no browser code. `syntax.ts` is the only parser, for
the keypads, the graphs and the programmer calculator; text is never run as code.
`number.ts` keeps exact fractions and falls back to 60 digits. `keypad.ts` decides
what every key does, so the page, the keyboard and the floating window agree.
`regressions.test.ts` has one test for each bug of the old Calc.mini.

`src/components/tools/calculator/state.tsx` holds the one line, memory, history and
names that every mode, the palette and the floating window use. `keys.ts` lists
every key once; keypads are only lists of its names, which is why members can make
their own. The programmer calculator has a line of its own, because its numbers
are whole words of bits. Modes and panels load on demand and are fetched while idle
so they also work offline. Saved kinds: `history`, `definition` and `memory`.

`src/lib/tools/paths.ts` names the pages the app never refreshes by itself: without
a connection a refresh becomes a reload and what is on screen would be lost.

## Tests

- `pnpm exec vitest run src/lib/tools`
- `TOOLS_TEST_DATABASE_URL=… pnpm exec vitest run -c vitest.integration.config.ts src/integration/tool-sync.test.ts`
  against a throwaway Postgres with the Prisma migrations. Skipped without the variable.
- `e2e-auth/tools.spec.ts` and `e2e-auth/calculator.spec.ts`. The offline tests skip
  themselves on a development server. Both change the member's settings, so run them
  one after the other or with different members.
