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
| Android auto-updater | Complete: GitHub Releases checks, download, verification and installer |
| Release APK | **Out of date.** The last one (2026-12-20) has neither the new builder layout nor slides |
| Desktop/PC client | Not in this repository yet; the updater covers the Android app |
| CI (GitHub Actions) | Lint, types, unit tests, build and smoke tests on `main` and pull requests; `v*` tags publish signed Android releases |

### Most recent work

- **Slides:** quizzes are ordered slides: single choice, multiple select, true
  or false, puzzle, poll, title, image, video and final leaderboard.
- **Android builder:** a quiz overview plus a full-screen slide editor.
- **Characters:** a side view in the character editor.
- **Changing hosts:** open web screens used to crash when hosting changed hands.
  They now move to the right screen by themselves.
- **Unused quiz media:** each upload also deletes the family's quiz images and
  videos that are over 30 days old and that no quiz or played game uses
  (`src/lib/storage/quiz-media.ts`).
- **Android auto-updater:** the app reads the latest GitHub Release of
  `DevTeamStudios-git/Famora`, downloads `Famora.apk`, verifies checksum,
  package, signer and version, and installs it through Android's installer.
  Automatic checks run whenever the app is opened, on return after 15 minutes
  and every six hours in the background; they are on by default and
  can be turned off in Settings; the manual "Download and Install app update(s)"
  button still works. A cancelled install is not offered again automatically for
  that version, and interrupted checks restart on the next launch. Pushing a `v*`
  tag publishes a signed APK and checksum through
  `.github/workflows/android-release.yml` (see `mobile/README.md`). Version is
  now `1.2` (`versionCode` 3).
- **Android podium:** confetti, unless the slide, the game or the phone's
  reduced-motion setting turns it off.

### Last test results (2026-12-22)

| Check | Result |
| --- | --- |
| Web unit tests | 352 passed |
| App unit tests | 71 passed |
| Live integration tests | 19 passed |
| Signed-in end-to-end tests | All 26 passed, across more than one run (see below) |
| Emulator tests | 3 passed (workspace, quiz builder, all slides as host and player) |
| Android debug APK build | Passed (x86_64) |
| Lint, types, build, translations | Clean |

The last full end-to-end run passed all 24 older tests in one go; the 2 new ones
(taking over as host, re-rolling names) failed on a mistake in the tests. After
that and the host-change fix, the games and slides files passed (7 of 7).

## Remaining work

### 1. Before relying on the Android app

- [ ] Build a new release APK (`pnpm android:apk`) and install it on the phones.
      It needs the private signing key; see "Android release" below.
- [ ] Play a full game on real phones. Nothing has been tried on one yet.
- [ ] On a phone, upload a cover image, a slide image and a video.
- [ ] On a phone, play a Vimeo slide. YouTube plays on the emulator; Vimeo's
      controls were only confirmed in a desktop browser.
- [x] `versionCode` and `versionName` are now 3 and 1.2. Raise them for every release.
- [ ] Add the four `FAMORA_RELEASE_*` repository secrets, then push a `v1.2`
      tag so the release workflow builds the next `artifacts/Famora.apk`.

Phones with an older app are told to update when a quiz uses the new slide types.

### 2. Known gaps in Quizora

- [ ] The Android app has no buttons to take over as host or re-roll random names,
      though its API supports both. Use the web for now.
- [ ] Media of deleted quizzes is kept, because deleting a quiz only hides it.
- [ ] Uploaded videos are not converted, so an unusual format may not play everywhere.
- [ ] Video playback is close across devices, not frame-exact. Some YouTube and
      Vimeo videos refuse embedding; players then see an explanation.
- [ ] Puzzles are all or nothing; partial credit was left out.

### 3. Rest of Famora

From `docs/feature-status.md`, last reviewed 2026-10-26:

- [ ] Timed reminders are saved but never delivered; that needs a scheduler.
- [ ] No browser push or email notifications.
- [ ] Calendar: per-calendar sharing, editing one occurrence of a series,
      import/export, and birthday/task/holiday feeds.
- [ ] Notebooks are plain text, without collaborative editing.
- [ ] No recycle bin, bulk operations or ownership transfer.

### 4. Housekeeping

- [x] `npm run lint` in `mobile/` works (`mobile/eslint.config.js`), with no errors.
      CI does not run the app's lint or tests yet.
- [ ] Vercel preview builds fail on every branch: the Preview environment has no
      `DIRECT_URL`, which `prisma generate` needs. Production is unaffected. Do not
      simply copy the production values: previews would then use the live database.
- [x] Security advisors reviewed on 2026-12-22; check again after schema changes.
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
- **Chat previews, order of release:** apply `20261223180000_chat_previews`
  (new, optional columns), deploy the app, and only then apply
  `supabase/migrations/20261223180100_chat_files_server_only.sql`, which the
  previous version of the site can't upload with.
- **Member status, order of release:** apply `20261225090000_member_status` and
  `supabase/migrations/20261225090100_member_status_server_only.sql`, then
  deploy. The app can follow later: an older one simply shows no statuses.
- **Game names and blocks, order of release:** apply
  `20261226090000_game_names_and_blocks` and
  `supabase/migrations/20261226090100_game_blocks_server_only.sql`, then deploy.
  Without them every game page fails. The app can follow later.
- **Map pin slides, order of release:** apply `20270101090000_quizora_map_pin`,
  then deploy. Without it every live game fails, since answers are read with the
  new pin columns. The app can follow later: an older one is told to update only
  for a quiz that has a map pin.
- **Who is behind a game name:** only the host gets `identities`. A chosen or
  random name comes without photo or saved character, and its results stay off
  the family leaderboard, since either would give the player away.
- **Reading a status:** only through `src/server/status.ts`. Members who are
  offline, stopped sharing or must stay hidden are left out of the answer, so
  the reasons look the same. Never send the reason, and never use Realtime
  presence. The rules and names are in `src/lib/status/status.ts`, copied to the
  Android app.
- **Files in messages:** types and limits are in `src/lib/chat/files.ts`, copied
  to the Android app by `node scripts/shared-mobile.mjs`. Both apps upload
  straight to storage with a signed address; `finalizeChatMessage()` then checks
  the real type and size.
- **Shared code:** edit `src/lib/games/avatar`, `src/lib/games/builder` and
  `src/lib/shared` (`config.ts`, `markdown.ts`), then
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
backed up. For automatic releases, store the same key base64-encoded in
`FAMORA_RELEASE_STORE_BASE64` plus the other three as GitHub Actions secrets;
the `Android Release` workflow checks the `v<versionName>` tag, builds the APK,
writes `Famora.apk.sha256` and creates the GitHub Release the Android updater
reads.

### Emulator tips

- Build with `FAMORA_ANDROID_ARCHS=x86_64 node scripts/android-apk.mjs --debug --instrumentation`.
- Right after starting, the emulator may kill the app for memory. Wait, then rerun. If it
  keeps happening, close Chrome there: `adb shell am force-stop com.android.chrome`.
- If the install fails for lack of storage, uninstall `com.famora.mobile` first.
- `FAMORA_ANDROID_TEST=<test name>` runs a single test.
