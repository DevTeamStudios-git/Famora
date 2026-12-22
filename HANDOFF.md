# Famora handoff

Last updated: 2026-12-22. This repository is public: keep credentials, project
IDs, personal details and security findings out of this file.

## What Famora is

A private family app: a Next.js web app and a native Android app (React Native
CLI, no Expo) sharing one Supabase project. **Playroom** is the section for
family games; **Quizora** is the live quiz game inside it. "Famora Play" is the
internal name for the same work.

| Where to look | What it covers |
| --- | --- |
| `README.md`, `mobile/README.md` | Setup, running, Android builds and signing |
| `docs/architecture.md` | Modules, data access, realtime |
| `docs/feature-status.md` | Every feature and its general limits |
| `docs/famora-play-plan.md` | Quizora design, decisions and per-prompt status |
| `AGENTS.md` | Rules for coding agents (this Next.js version differs from older ones) |

## Status

| Area | State |
| --- | --- |
| Web app | On `main`; Vercel deploys every push to `main` to production |
| Database | All migrations applied to production, up to `20261222120000_quizora_slides` |
| Quizora on the web | Complete: library, slide editor, sharing, live games, results |
| Quizora on Android | Complete in the code, tested on an emulator only |
| Release APK | **Out of date.** The last one (2026-12-20) has neither the new builder layout nor slides |
| CI (GitHub Actions) | Lint, types, unit tests, build and smoke tests on `main` and pull requests |

### Most recent work

- **Slides:** quizzes are ordered slides: single choice, multiple select, true
  or false, puzzle, poll, title, image, video and final leaderboard.
- **Android builder:** a quiz overview plus a full-screen slide editor.
- **Characters:** a side view in the character editor.

### Last test results (2026-12-22)

| Check | Result |
| --- | --- |
| Web unit tests | 345 passed |
| App unit tests | 61 passed |
| Live integration tests | 18 passed |
| Signed-in end-to-end tests | Every test passed, across more than one run (see below) |
| Emulator tests | 3 passed (workspace, quiz builder, all slides as host and player) |
| Lint, types, build, translations | Clean |

The last full end-to-end run had 20 passes and 2 failures. One test used a
1-pixel image, now refused on purpose, and was corrected. The other (search)
was a timing failure. Both files passed when rerun, but the whole suite has not
been run again in one go. The join-code field was changed after the emulator
found it unreachable, and passed there afterwards.

## Remaining work

### 1. Before relying on the Android app

- [ ] Build a new release APK (`pnpm android:apk`) and install it on the phones.
      It needs the private signing key; see "Android release" below.
- [ ] Play a full game on real phones. Nothing has been tried on one yet.
- [ ] On a phone, upload a cover image, a slide image and a video.
- [ ] On a phone, play a Vimeo slide. YouTube plays on the emulator; Vimeo's
      controls were only confirmed in a desktop browser.
- [ ] Raise `versionCode` and `versionName` in `mobile/android/app/build.gradle`;
      they are still 1 and 1.0.

Phones with an older app are told to update when a quiz uses the new slide types.

### 2. Known gaps in Quizora

- [ ] Images and videos uploaded but never used, or removed from a quiz, stay in
      Storage. There is no cleanup job.
- [ ] Uploaded videos are not converted, so an unusual format may not play everywhere.
- [ ] Video playback is close across devices, not frame-exact. Some YouTube and
      Vimeo videos refuse embedding; players then see an explanation.
- [ ] Puzzles are all or nothing; partial credit was left out.
- [ ] Taking over as host from another device and re-rolling random names have no
      end-to-end test.
- [ ] Confetti appears on the web podium only, although the Android builder has the switch.

### 3. Rest of Famora

From `docs/feature-status.md`, last reviewed 2026-10-26:

- [ ] Timed reminders are saved but never delivered; that needs a scheduler.
- [ ] No browser push or email notifications.
- [ ] Calendar: per-calendar sharing, editing one occurrence of a series,
      import/export, and birthday/task/holiday feeds.
- [ ] Notebooks are plain text, without collaborative editing.
- [ ] No recycle bin, bulk operations or ownership transfer.

### 4. Housekeeping

- [ ] `npm run lint` in `mobile/` fails: it picks up the root ESLint config, which
      ignores that folder. `ESLINT_USE_FLAT_CONFIG=false npx eslint --ext .ts,.tsx src`
      works, and reports one older hook warning in `mobile/src/Famora.tsx`.
- [ ] Vercel preview builds fail on every branch: the Preview environment has no
      `DIRECT_URL`, which `prisma generate` needs. Production is unaffected. Do not
      simply copy the production values: previews would then use the live database.
- [ ] Review the security advisors in the Supabase dashboard.
- [ ] Delete merged branches (`codex/famora-material-native`,
      `claude/android-editor-layout-633292`, `claude/quizora-slides`) and the
      leftover worktree in `.claude/worktrees`.

## Working on the project

```
pnpm install                 # web; run npm install in mobile/ for the app
pnpm dev                     # needs .env (names in .env.example)
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:integration        # live database, disposable families
pnpm test:e2e:auth           # same, in a browser; needs port 3100
pnpm test:android:auth       # needs a debug build and a running emulator
```

### Rules that prevent accidents

- **The local `.env` points at the production database.** The live tests create
  disposable families and delete them. Never run `db:push` or `db:seed` casually.
- **Pushing to `main` deploys to production.** Work on a branch.
- **Migrations:** add a file under `prisma/migrations`, run
  `pnpm db:verify-migrations` (a rolled-back rehearsal), then
  `prisma migrate deploy`. Row-level security lives in `supabase/migrations`.
  Apply a migration before deploying code that needs it.
- **Shared code:** edit `src/lib/games/avatar` and `src/lib/games/builder`, then
  run `node scripts/shared-mobile.mjs`. Never edit the copies in `mobile/src`.
- **Text:** every string goes in all six files in `src/lib/i18n/messages`, then
  run `node scripts/i18n-mobile.mjs`. `node scripts/i18n-missing.mjs src` lists gaps.
- **Quizora stays original:** no Kahoot branding, artwork, colours or layouts.

### Quizora in one minute

- A slide is a `QuizQuestion` row. `src/lib/games/builder/slides.ts` defines what
  each type does; `src/lib/validation/slides.ts` checks its content strictly.
- Starting a game copies the quiz, so later edits never change a running game.
- `src/lib/games/state-machine.ts` decides every step, on the server. Answers,
  scores and unrevealed podium places leave only through `src/server/games/views.ts`.
- Realtime messages say only that something changed; screens then fetch their view.
- The app's API (`src/app/api/mobile`) calls the same server functions as the web.

### Android release

The signing key is kept outside the repository. Set these in the same terminal
before `pnpm android:apk`: `FAMORA_RELEASE_STORE_FILE`,
`FAMORA_RELEASE_STORE_PASSWORD`, `FAMORA_RELEASE_KEY_ALIAS` and
`FAMORA_RELEASE_KEY_PASSWORD`. The result is `artifacts/Famora.apk`. **Losing the
key or its password means no installed app can be updated again**, so keep both
backed up.

### Emulator tips

- Build with `FAMORA_ANDROID_ARCHS=x86_64 node scripts/android-apk.mjs --debug --instrumentation`.
- Right after starting, the emulator may kill the app for memory. Wait, then rerun.
- If the install fails for lack of storage, uninstall `com.famora.mobile` first.
- `FAMORA_ANDROID_TEST=<test name>` runs a single test.
