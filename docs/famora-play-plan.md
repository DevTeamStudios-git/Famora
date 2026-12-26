# Famora Play: implementation plan

Source spec: `Famora - Quizora.md` (sections 1–23), plus the host-settings mockups
and the "Re-roll names" addition. Names, domains and people in the mockups are
placeholders. Use real Famora members, avatars and the deployment origin.

The work is split into **8 prompts**. Each prompt ends with a green
`pnpm lint && pnpm typecheck && pnpm test` and leaves the app working. Start each
prompt with: *"Continue Famora Play: Prompt N from docs/famora-play-plan.md"*.

---

## Audit findings (repo state on 2026-12-18)

| Area | What exists | Consequence for Famora Play |
|---|---|---|
| Permissions | `src/lib/authorization/permissions.ts`: `PERMISSIONS`, `PERMISSION_GROUPS`, role default arrays, merged with `FamilyGrant` | Add `games.*` keys + a "Games" group, then add them to the member and co-chief arrays. Chief and Hidden Admin get them automatically. |
| Feature flags | `FEATURE_KEYS` in `src/lib/realtime/registry.ts`; Admin toggles in `components/core/admin-page.tsx` + `server/actions/admin.ts`; seeded in `prisma/seed.ts` | Add `GAMES: "games"`; seed the row; check that the admin toggle picks it up from `FEATURE_KEYS_LIST`. |
| Notifications / activity | `NOTIFICATION_TYPES`, `NOTIFICATION_CATEGORIES`, `ACTIVITY_TYPES`, `server/notifications.ts` | Add 3 notification types (new "Games" category) and 3 activity types. |
| Realtime | `channels.ts` naming; private broadcast authorized by RLS on `realtime.messages` (`0007`); DB-trigger "change" broadcasts on `family:{id}:activity` (`20261215120000`) | Add `quiz:{sessionId}` channel. Use the same pattern: a trigger calls `realtime.send` with a **payload-free** event; clients re-fetch a safe projection. |
| Migrations | DDL in `prisma/migrations/*/migration.sql` (verifier rejects `public.`-qualified DDL); RLS/grants/realtime policies in `supabase/migrations/*.sql` | One Prisma migration for tables, one Supabase migration for RLS + grants + realtime policies + triggers. |
| Mobile API | `src/app/api/mobile/[...path]/route.ts`: GET resources + POST `action` switch calling the web server actions | Add a `games` resource family that calls the same server functions. |
| Native app | `mobile/src/Famora.tsx` hand-rolled stack router (`route.name` switch, `BackHandler`), `client.tsx`, `resources.tsx`, `ui.tsx`, `icons.tsx` | New `mobile/src/games/*` screens + routes, same as `agenda.tsx`/`chat.tsx`. |
| UI kit | `src/components/ui/*` (Radix: dialog, sheet, alert-dialog, tabs, dropdown…); **no switch/radio/select wrappers yet** but `@radix-ui/react-switch` / `react-select` are installed; `@dnd-kit/sortable` installed | Add `switch`, `radio-group`, `select` primitives. Use dnd-kit for question reordering. |
| Tests | Vitest unit + `vitest.integration.config.ts` (live Supabase), Playwright `e2e-auth/` with 2 disposable accounts, `mobile/__tests__`, `scripts/native-e2e.mts` | Each layer gets game tests in the existing suites. |
| Polls | `Poll/PollOption/PollVote` | Leave untouched. |
| **Working tree** | Uncommitted renames/deletions under `supabase/migrations/` and other modified files on `codex/famora-material-native` | **Commit or settle these before Prompt 1**, so new migration timestamps sort after them and nothing collides. |

---

## Key design decisions (apply in every prompt)

1. **State machine:** `LOBBY → QUESTION_ACTIVE → ANSWER_REVEAL → LEADERBOARD → QUESTION_ACTIVE … → COMPLETED`; `CANCELLED` is reachable from any non-terminal state. When the leaderboard frequency setting skips the leaderboard, `ANSWER_REVEAL` goes straight to `QUESTION_ACTIVE` or `COMPLETED`. All transitions live in one pure `transition(session, event, now)` function. The database write is a conditional update `WHERE id = ? AND state = ? AND "stateVersion" = ?`, which makes transitions atomic and idempotent. `stateVersion` increments on every change.
2. **No workers:** `syncSession(sessionId)` is idempotent. If `QUESTION_ACTIVE` and `now > questionEndsAt + 1s grace`, it performs the deadline transition. Any authorized client may call it: it only does deadline-driven work, never host-only work. Clients call it when their local countdown reaches 0 and when they reconnect or resume.
3. **Server-authoritative time:** `questionStartedAt` and `questionEndsAt` are set by Postgres `now()`. Clients receive `serverNow` with every state and derive their countdown from the offset. An answer is late if `now() > questionEndsAt + grace`.
4. **Scoring:** points are computed when the answer is submitted (stored on `QuizAnswer`, inside a transaction). They are **added to participant totals only when the question is revealed**, so scores cannot leak early. Streaks are also applied at reveal, where unanswered counts as a broken streak. Formula: `base + round(base * speedWeight * remaining/limit)`, capped at `2 × base`, plus an optional capped streak bonus. Modes: Standard / Classic / Relaxed / Custom.
5. **Answer-key protection:** `QuizSessionQuestionOption.isCorrect` only ever leaves the server through a host or participant projection, and only once the question is in `ANSWER_REVEAL` or later. Participants never receive future questions. Realtime payloads carry `{ event, stateVersion }` only.
6. **Join codes:** 6 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (no 0/O/1/I/L), generated with Web Crypto `getRandomValues` (rejection sampling). Globally unique and never reused (31^6 ≈ 887M codes; a plain unique index, so no partial index drifts from Prisma). The code is looked up **within the caller's family only**, so a code from another family returns the same "not found" as a code that does not exist. Join attempts are rate-limited per member.
7. **Identity:** the participant is always the authenticated `FamilyMember`. `displayNameSnapshot`/avatar come from `toPublicMember` (Hidden Admin is shown as Member). Randomized names: `gameName` is drawn from a curated adjective + noun list, unique per session (`@@unique([sessionId, gameName])`), plus an original SVG avatar token. **Re-roll** is host-only and allowed only in `LOBBY`; names lock on `GAME_STARTED`. The mapping from real member to game name is visible only to the host and moderators. Other participants see only game names.
8. **Settings:** `QuizSession.settings` is JSON validated by a versioned Zod schema (`gameSettingsSchema`). Each key has a lock class:
   - `LOBBY_ONLY` (names mode, language, timer mode/default, scoring, shuffle, min/max players, reconnect): editable only in `LOBBY`.
   - `BETWEEN_QUESTIONS` (leaderboard frequency, reveal mode, explanations, auto-advance, pause): editable outside `QUESTION_ACTIVE`, effective from the next question.
   - `ANYTIME` (sound, transition/countdown sounds, animations, display mode): editable at any time.

   The server rejects any edit that breaks its lock class. Shuffling happens once, when the game starts, and is frozen into `QuizSessionQuestion.order` / option `order`. Original question and option IDs are kept as `sourceQuestionId`/`sourceOptionId`.
9. **Language:** `Quiz.language` is the content language and the session setting defaults to it. Quiz content is never translated. UI text follows each user's own Famora locale preference, if one exists.
10. **Snapshots:** starting a session copies the quiz into `QuizSessionQuestion` + `QuizSessionQuestionOption`. Editing or deleting the quiz later never changes a session. "Play again" creates a new session.
11. **Host recovery:** host `lastSeenAt` is updated by sync calls. A member with `games.moderate` can take over a session or cancel it. If the host has been idle for 3 minutes or more, participants with `games.host` see "Take over hosting". This is an audited transition.

### Data model (snake_case tables, camelCase columns)

`Quiz` (quizzes) · `QuizCategory` (quiz_categories: family-custom categories plus built-in keys) · `QuizQuestion` · `QuizQuestionOption` · `QuizSession` (`code`, `state`, `stateVersion`, `currentIndex`, `questionStartedAt`, `questionEndsAt`, `phaseEndsAt`, `hostMemberId`, `hostLastSeenAt`, `settings` JSON, `startedAt`, `completedAt`) · `QuizSessionQuestion` (frozen snapshot, `order`, `sourceQuestionId`) · `QuizSessionQuestionOption` · `QuizParticipant` (`@@unique([sessionId, memberId])`, `gameName`, `avatarToken`, `score`, `correctCount`, `streak`, `maxStreak`, `totalResponseMs`, `status` ACTIVE/DISCONNECTED/LEFT, `lastSeenAt`, `previousRank`) · `QuizAnswer` (`@@unique([participantId, sessionQuestionId])`, `submittedAt` = db time, `responseMs`, `isCorrect`, `points`) · `QuizAnswerSelection` (answer ↔ session option, for multiple-select). Enums: `QuizStatus`, `QuizQuestionType` (SINGLE_CHOICE, TRUE_FALSE, MULTIPLE_SELECT; can be extended), `QuizSessionState`, `QuizParticipantStatus`.

---

## Prompt 1: Database, security foundation and domain core  ✅ done 2026-12-18

> Delivered: `prisma/migrations/20261218120000_famora_play`, `supabase/migrations/20261218120100_famora_play_rls.sql`, `src/lib/games/*` (constants, random, codes, settings, scoring, leaderboard, names, snapshot, state-machine, projections), `src/lib/validation/games.ts`, registry/permission/channel/seed updates, 9 test files (61 tests). Realtime is published explicitly by the server through `private.famora_quiz_notify(sessionId, event, stateVersion)` inside the same transaction as each state change, not by table triggers. Both migrations were applied to the Supabase project on 2026-12-18 (Prisma via `migrate deploy`; RLS via the Supabase migration history as `famora_play_rls`).

**Goal:** everything below the UI that can be built and tested without screens.

- Prisma models and enums above, plus relations on `Family`/`FamilyMember`. Migration `prisma/migrations/<ts>_famora_play/migration.sql`.
- Supabase migration `<ts>_famora_play_rls.sql`: enable RLS on all new tables; deny direct client writes. SELECT policies are limited to safe tables only (or none, if everything goes through server queries, matching the existing pattern), with explicit grants. Add `realtime.messages` SELECT policy for topic `^quiz:<uuid>$` (caller is an ACTIVE member of the session's family **and** is the host or a registered participant). No client INSERT policy, because only the server broadcasts. Add a trigger on `quiz_sessions` / `quiz_participants` / `quiz_answers` that sends `{event, stateVersion}` to `quiz:{id}`. Answer inserts send only `ANSWER_RECEIVED` with a count. Add a family `activity` broadcast for `quizzes` so the library refreshes.
- `permissions.ts`: `games.read/create/play/host/moderate` with a "Games" group. Members get read/create/play/host. Co-chiefs also get moderate. Seed `0002`-style permission rows in the migration.
- `registry.ts`: `GAMES` feature key; `GAME_SESSION_INVITATION`, `GAME_SESSION_STARTED`, `GAME_RESULTS_READY` in a "Games" category. `channels.ts`: `quizSession(id)`; `QUIZ_EVENTS`; activity types `QUIZ_CREATED`, `GAME_SESSION_STARTED`, `GAME_COMPLETED`. Seed the feature row in `prisma/seed.ts`.
- `src/lib/games/` (pure, framework-free so the server and the tests can share it): `codes.ts`, `state-machine.ts`, `scoring.ts`, `leaderboard.ts` (ranking + ties: points → correct → lower total ms; dense ranks; position change), `settings.ts` (Zod schema, defaults, lock classes, `diffLockedKeys`), `names.ts` (curated list, unique draw, re-roll), `shuffle.ts` (seeded Fisher–Yates), `projection-types.ts`.
- `src/lib/validation/games.ts`: quiz + question + option schemas. Rules: 2–6 options; single choice and true/false need exactly one correct answer; multiple select needs at least one; timer 5–120 s; points 0–2000; publishing requires a title and at least one valid question.
- **Tests:** unit tests for everything listed in spec §20 "Unit tests" except the database-level duplicate checks. Run `pnpm db:validate`, `pnpm db:generate`, `pnpm db:verify-migrations`.

**Done when:** migrations replay cleanly, all pure modules have tests, and the feature flag appears in the Admin Panel tool toggles (no page yet).

## Prompt 2: Server layer (quizzes + live engine)  ✅ done 2026-12-18

> Delivered: `src/server/games/{access,db,load,views}.ts`, `src/server/queries/games.ts`, `src/server/actions/{games,game-session}.ts`, `ALL_ANSWERED` state-machine event (auto reveal once every connected player answered), `notifyFamily` `type` option, "games" notification preference. Tests: `src/server/games/views.test.ts`, `src/server/actions/{games,game-session}.test.ts` (44 tests), `src/integration/games.integration.test.ts` (live: full game, cross-family isolation on code + realtime, server timer, history, replay). Decisions: the quiz is frozen into the session at **START** (so lobby shuffle/timer changes apply); joins/settings/answers lock the session row; heartbeat writes are throttled to 15 s and "disconnected" is derived from `lastSeenAt` (45 s) rather than written. Page entry points for Prompt 3/4: `listQuizLibrary`, `getQuiz`, `listQuizCategories`, `listRecentGames`, `listMyActiveGames`, `getSessionView`, `getResults`; actions `saveQuiz`, `setQuizPublished`, `duplicateQuiz`, `deleteQuiz`, `create/deleteQuizCategory`, `createGameSession`, `joinGameSession`, `leaveGameSession`, `syncGameSession`, `updateGameSettings`, `rerollGameNamesAction`, `hostGameAction`, `takeOverGameHost`, `submitGameAnswer`.

- `src/server/games/access.ts`: `requireGameAccess(permission)`, built on `requireAccess`. Checks active membership, the `games` feature flag and the permission, all in one place.
- `src/server/queries/games.ts`: library (with creator public projection, question count, estimated duration, last played, completed sessions), quiz detail (authors and editors get the answer key; read-only previews do not), recent games, results/history, and three **session projections**: `hostView`, `participantView`, `resultsView`. Each one strips what its role must not see.
- `src/server/actions/games.ts`: quiz create/update (full upsert of questions/options in one transaction)/publish/unpublish/duplicate/delete (owner or `games.moderate`), categories CRUD.
- `src/server/actions/game-session.ts`: `createSession`, `joinSession(code)`, `leaveSession`, `heartbeat/syncSession`, `updateSettings`, `rerollNames`, `startGame` (enforces min players, freezes snapshot + shuffle + names), `revealAnswer`, `showLeaderboard`, `nextQuestion`, `pause/resume`, `endGame`, `cancelSession`, `takeOverHost`, `submitAnswer`. Each action uses Zod, authorization, family scope, the conditional state update, and returns the caller's fresh projection.
- Notifications: invitation when a session opens (opt-in through the existing preferences), started, results ready. Never one per answer. Activity events, plus audit entries for moderator actions.
- **Tests:** unit tests with mocked Prisma (pattern from `workspace.test.ts`). Security tests for cross-family codes, non-host controls, a non-participant submitting, late answers, duplicate answers (unique violation mapped to a friendly error), a forged score/points field being ignored, answer-key absence before reveal, feature disabled, and Hidden Admin projection. Add `src/integration/games.integration.test.ts` against live Supabase: create → join ×2 → realtime events received only by participants → answer → reveal → leaderboard → complete → history.

**Done when:** a full game can be driven from tests, and the security matrix passes.

## Prompt 3: Web: dashboard, library and quiz builder

- Navigation: "Playroom" entry (`Gamepad2` icon, `featureKey: "games"`) in `navigation.ts` (sidebar and mobile nav / Tools), a home dashboard shortcut, and a Tools page card.
- Play theme: scoped CSS variables under `.famora-play` (coral, teal, amber, blue, each with a dark variant) layered on the existing tokens, so the global theme is not changed. Original SVG pieces: header illustration, card covers per category, and the avatar token set (abstract animal badges, no emoji).
- New UI primitives: `switch`, `radio-group`, `select`.
- Routes: `/games` (welcome hero "Make it a game night.", 4 quick-action cards, continue playing / recent games, library preview, categories), `/games/library` (search, category chips, filters), `/games/[quizId]` (details + read-only preview), `/games/create`, `/games/[quizId]/edit`.
- Builder (`components/games/editor/*`): 3-pane desktop layout (navigator with dnd-kit reorder / editor + live preview / settings pane) that stacks vertically on mobile. Add, duplicate and delete questions; type switch; option rows with correct toggles; timer presets + custom; points; image (Supabase Storage, existing upload validation); explanation; participant-preview toggle; draft autosave; publish with an inline validation list. Unsaved-changes guard.
- Quiz card actions: preview, edit, duplicate, host, delete (confirm dialog), all permission-aware.
- **Tests:** component tests for the builder validation display. Visual check at desktop, tablet and phone widths in the preview browser.

> ✅ Prompt 3 done 2026-12-18. Delivered: `src/app/(family)/games/{layout.tsx,play.css,page.tsx,library,create,[quizId],[quizId]/edit}`, `src/components/games/{visuals,quiz-card,quiz-actions,game-history,library-filters,question-preview,format,playroom-unavailable,coming-next}.tsx`, `src/components/games/editor/{model,load,fields,question-navigator,question-panels,quiz-details,quiz-editor}`, `src/components/ui/switch.tsx`, Playroom nav item + home shortcut + Tools card. Server additions: `uploadQuizImage` (type + magic-byte check, 4 MB, `families/{familyId}/quizzes/…`), `signQuizImages` (family-prefix only), `saveQuiz` now returns `questionIds` and rejects image paths outside the family folder. Decisions: the builder uses its own accessible `Segmented` radiogroup and a native `<select>` instead of new radio-group/select wrappers; existing quizzes autosave after 2.5 s, but a published quiz only autosaves while it is valid (so it never drops out of the library). `/games/join`, `/games/host/[id]`, `/games/play/[id]`, `/games/results/[id]` are placeholder screens until Prompt 4. Tests: `src/components/games/editor/quiz-editor.test.tsx` (6).

## Prompt 4: Web: live game (join, lobby, settings, host, player, results)

- `useGameSession(sessionId, role)` hook: initial server projection, private `quiz:{id}` subscription, re-fetch on event (debounced, ignoring stale `stateVersion`), resync on reconnect, visibility change and countdown end. Server-offset countdown. Reduced-motion aware.
- `/games/join` (`GameCodeInput`: 6 segmented boxes, paste support, auto-uppercase, invalid-character filter) → "You're in!" waiting room.
- `/games/host/[sessionId]`: lobby with the large code, copy-link action, QR code (adds the small `qrcode` dependency, rendered as an SVG), live participant list with connection dots, and a header info strip with quiz language, timer and players (`n / max`). Includes the **Settings panel** (dialog on desktop, full-screen sheet on mobile) with sections Player Identity (Randomized / Family names + **Re-roll names**), Language, Gameplay, Scoring (Custom reveals base/speed/streak inputs), Participation, Presentation. Save, Reset to defaults and Cancel, an unsaved-changes prompt, and locked fields with an explanation. Start (disabled below the minimum player count) and Close session (confirm). Gameplay screen: presentation and fullscreen mode, question and image, ring timer, "x of y answered", answer tiles (letter + colour, not colour alone), controls (reveal / leaderboard / next / pause / end with a confirm). Reveal: correct answer, explanation, distribution, response summary. Live leaderboard with rank-change arrows and correct/streak columns.
- `/games/play/[sessionId]`: phone-first. Large answer cards (multi-select shows a "Select all that apply" badge + a Submit button), locked "Answer submitted" state, reveal card (your answer, correct?, points, total), leaderboard position, reconnect banner.
- `/games/results/[sessionId]`: winner spotlight (original treatment: avatar ring + ribbon, no podium), full rankings, personal recap (score, rank, correct/incorrect, accuracy, average response time, best streak), host actions (Play again → new session, Detailed results per question, Library, Close).
- Settings defaults per family (default timer, scoring mode, allow multi-select, sound, animations, display mode) as a section in `/settings`, reusing `preferences.ts`. Sounds are short original WebAudio tones, off when the setting or reduced motion says so.

> ✅ Prompt 4 done 2026-12-18.
>
> **Full-screen Quizora workspace.** A new route group, `src/app/(quizora)/games/{layout.tsx,create,[quizId]/edit,join,host/[sessionId],play/[sessionId],results/[sessionId]}`, keeps the same URLs but has no family sidebar, only a slim `StageBar` with Close. Create, Edit, Duplicate, Host, Join and the active-game links open it in a **new tab**. Plain links use `target="_blank"`. Async actions open the tab synchronously with `reserveQuizoraTab()`, so pop-up blockers allow it. `play.css` moved to `src/components/games/`.
>
> **Live game code** lives in `src/components/games/live/{use-game-session,ui,sounds,join-form,join-qr,settings-panel,question-image,host-screen,player-screen,results-screen}`.
>
> **Server additions:**
> - `signCurrentQuestionImage`: signs the current question's image only, for paths in the family's folder only, valid for 30 min.
> - Host defaults from **Settings → Playroom**: a `playroom` section in `preferences.ts`, mapped by `src/lib/games/host-defaults.ts` and applied in `createGameSession` before the per-game settings.
>
> **Sign-in return path.** Sign-in now returns to the page that was requested. The proxy sends `/login?next=…`, and the login page passes `next` on to the OAuth callback, for same-site paths only. A shared join link now survives sign-in.
>
> **Decisions:**
> - "Allow multi-select" stays a per-question setting, because the builder owns it, so it is not a family default.
> - A game where nobody scores shows "Game over" with no winner.
>
> **Testing.** Browser-tested in Edge as the host: create → host → settings → start → auto-reveal → leaderboard → final standings → results, plus join errors and Playroom settings. The test player was added to the database because the second account's sign-in needs a passkey PIN. The player's own screen (`/games/play`) was not tested in a browser.
>
> **New tests:** `src/components/games/live/join-form.test.tsx` (3), `src/lib/games/host-defaults.test.ts` (3), and a login return-path test.

## Prompt 5: Web E2E, responsiveness and polish

**Quiz ownership and sharing permissions (added 2026-12-19, at the user's request; build this first).** The member who creates a quiz is always its **owner**. Ownership never moves on its own. The owner decides what other family members may do with that quiz:

- **Per-quiz actions:**
  - **View**: see it in the library and on its details page.
  - **Preview**: play through it alone.
  - **Host**: start live games with it.
  - **Duplicate**: copy it into their own quizzes.
  - **Edit**: change questions and settings.
  - **Manage**: change these permissions. Delete stays owner-only.
  - Each action implies the ones it needs: Edit implies View and Preview, and Host implies View.
- **Audience per action:** **Everyone** in the family (default for View, Preview, Host, Duplicate), **Only me** (default for Edit), or **Custom**, a picked list of members.
- **Data model:** a `QuizPermission` table (`quizId`, `action`, `scope` EVERYONE/OWNER/CUSTOM) plus `QuizPermissionMember` (`quizPermissionId`, `memberId`). Existing quizzes get the defaults in a migration. RLS mirrors the server checks.
- **Enforcement:** one server helper, `quizCan(access, quiz, action)`, combines the member's role permission (`games.read/create/host/...`) with the quiz rule. The role permission is the ceiling: a quiz rule never grants more than the role allows. Moderators (`games.moderate`) and the Family Chief keep override access for safety, and every override is audited. It is used by the library, details page, builder, duplicate, preview, `createGameSession`, and the mobile API.
- **UI:**
  - A "Sharing & permissions" panel in the builder and on the details page, with one row per action, an Everyone / Only me / Custom selector, and a member picker for Custom. Only owners and people with Manage can open it.
  - Quiz cards and the details page hide actions the viewer can't use, and show an "Owner" chip.
- **Tests:** unit tests for `quizCan` (each scope, the role ceiling, moderator override, implied actions); action tests showing that hosting, editing and duplicating are rejected without the right permission; an E2E check in the two-account scenario below.

**Then the rest of Prompt 5:**

- `e2e-auth/games.spec.ts` with two authenticated contexts: the full 13-step scenario from spec §20, plus settings (randomized names + re-roll, lock after start), late-answer rejection, reload during a question (reconnect), cross-tab host takeover, and the feature disabled through the admin toggle.
- Update `responsive.spec.ts` for the game routes. Accessibility pass (focus order, `aria-live` for timer/results, high-contrast and large-text preferences). Run an unslop/design review pass on all game screens. Fix regressions in the existing suites.
- Run `pnpm build` and the full `test:e2e:auth`.

> ✅ Prompt 5 done 2026-12-19.
> - **Sharing:** tables `quiz_shares` + `quiz_share_members` (Prisma migration `20261219180000_quiz_sharing`, RLS `20261219180100_quiz_sharing_rls.sql`, both applied). A missing row means the default, so no backfill was needed. Pure rules in `src/lib/games/quiz-permissions.ts` (`quizCan`, `quizAbilities`); server side in `src/server/games/quiz-access.ts` (`assertQuizCan` audits moderator overrides of Edit/Manage). Enforced in library listing, details, builder, save, duplicate, delete (owner or moderator only) and `createGameSession`. Drafts stay hidden from people who can't edit them; nobody hosts a draft. The mobile API has no quiz endpoints yet, so it is covered when Prompt 6 builds them on the same helpers.
> - **UI:** `src/components/games/quiz-sharing.tsx` ("Sharing & permissions" dialog), opened from the quiz menu (cards and details) and a Share button in the builder. Menus hide Duplicate/Sharing/Delete the viewer can't use. Details say "You own this quiz" / "Owned by …" instead of a separate chip, and explain when questions are kept private.
> - **A11y:** one persistent hidden live region per host/player screen (`LiveAnnouncer` + `stageAnnouncement`) reads each question, reveal, pause and the end. Larger text now scales the full-screen Quizora workspace (`zoom`), high contrast was already covered by `play.css`.
> - **Tests:** `quiz-permissions.test.ts` (8), `live/ui.test.ts` (3), new sharing cases in `games.test.ts`; `e2e-auth/games.spec.ts` (two people: sharing rules, then host → join → answer → reload → results); a phone-width check of the game routes in `responsive.spec.ts`. `setup.ts` now also saves the Member's browser session (`e2e/.auth/member-state.json`). Also fixed the DM E2E step for the redesigned DM screen and a theme-toggle race in `responsive.spec.ts`. Late answers, settings lock and the disabled feature stay covered by the server action tests in `game-session.test.ts` rather than repeated in E2E.
> - **Not done here:** no separate unslop pass was run on the game screens.

## Prompt 6: Mobile bearer API and client model

- `route.ts`: `GET games/{library|quiz/:id|recent|session/:id|results/:id}`, `POST action` cases `game-*` (create/update/publish/duplicate/delete quiz, create/join/sync/settings/reroll/start/reveal/leaderboard/next/pause/end/cancel/takeover/submit). Each case calls the same server functions as the web app, with no logic in the route.
- `mobile/src/types.ts` / `model.ts`: game types, code validation, countdown-offset helper, question validation mirror (UX only; the server stays authoritative). `client.tsx`: game calls + private realtime subscription with the authenticated Supabase client (AppState foreground triggers a resync).
- Extend `e2e-auth/mobile-api.spec.ts` with a bearer-API game flow. Add `mobile/__tests__/games-model.test.ts`.

## Prompt 7: Custom avatars, lobby lock and native play/host  ✅ done 2026-12-20

Redefined on 2026-12-19 (the Part 2 spec): custom player characters and a host lobby lock on web and Android, plus the native **play and host** screens. The native quiz builder and full library move to Prompt 8.

> **Status (2026-12-20):**
> - **Avatar core** (`src/lib/games/avatar/`): original flat-vector characters built from option IDs only (body, skin incl. "fantasy" colours for the Buddy creature, 11 hairstyles, hair colour, headwear, eyes, expression, top, outfit colour, accessory). `validateAvatar` rejects unknown IDs, extra keys (no URLs) and clashing pairs; `withChoice` repairs clashes as you edit; `randomAvatar` only draws valid combinations; `avatarLayers` returns SVG primitives that web and Android draw identically (`full` and `bust`). `scripts/shared-mobile.mjs` (was `avatar-mobile.mjs`) copies it into `mobile/src/avatar/` (run by `android:apk`; `--check` mode).
> - **Database:** migration `20261220120000_quizora_avatars_lobby_lock`: `player_avatars` (one saved character per member, JSON object check), `quiz_participants.avatarConfig` (the session snapshot), `quiz_sessions.lobbyLocked/lobbyLockedAt`. RLS: `20261220120100_quizora_avatars_rls.sql` (server-only, like the other game tables). Applied to production 2026-12-20.
> - **Settings:** `avatarsEnabled`, `useSavedAvatars`, `autoLockOnStart` (all default on, lobby-only). Stored settings without them pick up the defaults key by key, so no version bump was needed.
> - **Server:** `checkGameCode` (open / joined / host / locked / full / started / finished / not_found; a locked game reveals nothing), `joinGameSession({ code, avatar?, saveAvatar? })` with the lock checked under the session row lock (people already in the game always get back in; new players get "Sorry, this game is no longer accepting players." with `reason: "LOCKED"`), `updateMyGameAvatar` (own row, lobby only), `getMyAvatar` / `saveMyAvatar`, `setLobbyLock` (host or games moderator, until the game ends; idempotent; audited for moderators). START locks the lobby in the same write when `autoLockOnStart` is on. Random-name games never read or save the saved character. New realtime events `LOBBY_LOCKED`, `LOBBY_UNLOCKED`, `PARTICIPANT_AVATAR_UPDATED`. Projections gain `PlayerCard.avatar`, `lobby { locked, maxPlayers, avatarsEnabled }`, `me.avatar`, `me.avatarEditable`.
> - **Mobile API:** `GET games/avatar`, `GET games/check/:code`; actions `game-avatar-save`, `game-session-avatar`, `game-lobby-lock`, `game-lobby-unlock`, and `avatar`/`saveAvatar` on `game-session-join`. Game errors now come back translated, with their `reason`.
> - **Web:** `QuizAvatar` + `AvatarEditor` (`src/components/games/avatar/`); the join page is code → "Create your character" (one-tap "Use my avatar") → lobby, or the Lobby Locked screen; player lobby shows the full character with an edit button until the start; host lobby shows a character grid with a join animation, a Locked/Open pill and a status line; settings "Players" section; characters in chips, leaderboards and on the results podium. Checked at 375, 768 and 1440 px.
> - **Android** (`mobile/src/games/`, adds `react-native-svg`): Playroom home (join, continue, host a published quiz, recent games), join (code boxes → character → lobby, or locked), player lobby/question/reveal/leaderboard, host lobby (code, share, lock, settings sheet, start/close) and host live controls, results. One column on phones, two on tablets and in landscape. Back asks before leaving a live game and never ends it. Playroom shortcut on Home and in More, gated by the `games` feature and `games.play`. Answer taps vibrate briefly (adds the VIBRATE permission).
> - **Tests:** `avatar.test.ts` (10), new avatar/lock/code-check cases in `game-session.test.ts` (45 total), `join-form.test.tsx` (8), `mobile/__tests__/games-avatar.test.tsx` (9).
> - **Side view (2026-12-21):** both editors have a Side view / Front view button. `avatarLayers(config, variant, "turned")` slides the front shapes around the head and body as if painted on a ball, so new cosmetics get a turned view without extra drawing; only the ears, near arm, glasses' arm and headphones are drawn differently. Preview only: games always show the front.
> - **E2E:** `e2e-auth/games.spec.ts` now covers characters and the lock with three people (setup adds a "Test Guest"): the member builds and saves a character, the host locks, the guest is turned away on the web and through the API (`reason: LOCKED`, nothing revealed), the member reloads back in and edits their character, unlocking lets the guest reach the character step, starting re-locks the lobby and freezes characters, and the winner's character is on the podium. Full `test:e2e:auth`: 21/21. Migrations applied to production on 2026-12-20.
> - **Not done here:** no emulator smoke test of the native game (needs a real Google sign-in).

## Prompt 8: Native quiz builder and library, Android verification, docs

> **Status (2026-12-20):**
> - **Shared builder code** (`src/lib/games/builder/`): quiz limits and choices (`limits.ts`), the publish rules (`rules.ts`: `publishIssues`, `questionIssues`, `translateIssue`) and the editing model (`model.ts`: `newQuestion`, `changeType`, `markCorrect`, `removeOption`, `moveItem`, `toDraft`…). The web builder, the server and the Android builder all use it; `constants.ts`, `validation/games.ts` and `editor/model.ts` re-export it. `scripts/shared-mobile.mjs` (was `avatar-mobile.mjs`) copies it and the avatar code into `mobile/src/` (run by `android:apk`, `--check` mode).
> - **Mobile API:** `GET games/library?search=&category=`, `games/quiz/:id` (now with signed image links), `games/edit/:id` (answers; creator or moderator only), `games/categories`, `games/sharing/:id`; `POST games-image` (multipart; PNG/JPEG/WebP/GIF checked by signature, 4 MB); actions `game-quiz-create`/`update` with `value` = `draft` | `publish` | `save` (publish problems come back as `issues`), `game-quiz-sharing-save`, `game-category-create`/`delete`. Same server actions, permission checks and validation as the web.
> - **Android** (`mobile/src/games/library.tsx`, `builder.tsx`, `icons.tsx`): quiz library (search, category chips, every quiz / mine / drafts, cards with creator, question count, duration, games played, last played; two columns on tablets), quiz page (cover, questions; answers only for editors; host, edit, publish / move to drafts, duplicate, sharing, delete) with the sharing sheet, and the builder: details (title, description, category + new category, language, accent colour, cover image), question strip on phones or a question column on tablets, each question with type, prompt, answers A–F (tick the correct one, or every correct one), add/remove answers, time-limit and points presets + custom, image, explanation; duplicate, move up/down, delete; a reorder sheet with drag handles and accessibility actions; a participant preview; a live "things to fix before publishing" list; Save draft / Publish; autosave for existing quizzes (published ones only while valid); Back asks before dropping unsaved changes. Playroom home links to the library and builder.
> - **Tests:** `src/lib/games/builder/builder.test.ts` (5), `mobile/__tests__/games-builder.test.tsx` (6: library, quiz page, refusing an incomplete quiz, building and publishing, editing an existing quiz, the reorder sheet), `e2e-auth/mobile-api.spec.ts` "builds a quiz through the bearer API" (image upload incl. a fake image refused, category, publish refused with issues, edit copy with answers, no access for others, publish, search, answers hidden on the page, sharing). Android instrumented test `authenticatedFixtureCanBuildAndPublishAQuiz` (signs in with the disposable test account, builds, previews and publishes a quiz through the real UI, checks it through the API, finds it in the library; screenshots in `test-results/android-*.png`). `scripts/android-test.mjs` runs both signed-in tests and allows slow installs on a cold emulator.
> - **Checks (2026-12-20):** web tsc, eslint, vitest 257/257, `pnpm build`, `i18n-missing` 0, `shared-mobile --check`; app tsc and jest 31/31; `test:e2e:auth` 22/22; `test:android:auth` on the Pixel 7 emulator (portrait, x86_64 build): both signed-in tests pass.
> - **Builder behaviour:** the "things to fix" counter is always visible; red field errors appear only after a publish attempt or once the list is opened, so a new quiz doesn't open covered in errors.
> - **Release APK:** built on 2026-12-20 with Famora's private signing key (see mobile/README.md).
> - **Editor follow-up (2026-12-21):** brought the Android builder level with the web: remove a custom category (from its filter in the library), sharing and "Move to drafts" inside the builder, the category's colour as the default accent (`quizAccent`, now shared), the right answer ticked in the preview, and no "Save and leave" for a published quiz that can't be saved. Reordering now commits when the finger lifts (moving native rows mid-drag can cancel the touch). On short screens (a phone on its side) Save and Publish sit in the header instead of a bottom bar. The device test drags a question down and up, and locks portrait itself.
> - **Android editor layout (2026-12-21):** the native builder is now two full screens without the app's own bars, replacing the strip + form described above. **Overview** (`builder.tsx`, opens first): close and Save, a "things to fix" bar whose Fix button jumps to the first problem, cover, title with a settings button (description, category, language, sharing), accent colour, status with Publish / Move to drafts, the question list with the estimated time, and Add question pinned at the bottom. **Question editor** (`builder-question.tsx`): type, estimated time, a menu (points, explanation, preview, reorder, duplicate, delete), a large image area, the time limit, the question text, answers as a two-column grid of coloured tiles A–F (a tile opens a sheet for its text and "Correct answer"; its corner mark ticks it directly) and a strip of question thumbnails. Back goes from a question to the overview. Landscape puts the image beside the question, tablets move the strip to the side. Shared controls are in `builder-parts.tsx`, the type, preview and reorder sheets in `builder-sheets.tsx`. Answers after the second are optional: `dropBlankOptions` (shared builder code) leaves blank ones out when the app checks and saves, keeping at least two and any blank one marked correct. The web builder and the server's publish rules are unchanged.

- Native unit and component tests. Extend `scripts/native-e2e.mts` with a game played between the bearer API and a web account. `pnpm test:android`, `pnpm android:apk`, plus a device or emulator smoke test of the full game.
- Full matrix: `pnpm lint`, `typecheck`, `test`, `test:integration`, `db:validate`, `db:verify-migrations`, `build`, `test:e2e:auth`.
- Update `docs/feature-status.md`, `docs/architecture.md` (games module, realtime topic, lock classes) and README. Write the final summary required by spec §22: what was implemented, files, migrations, permissions/flags, test results, limitations.

---

## Slides (Prompt 8 of 2026-12-21)

A quiz is an ordered list of **slides**: Title, Single choice, Multiple select, True or false, Puzzle, Poll, Image, Video and Final leaderboard. A slide is a `QuizQuestion` row (and a `QuizSessionQuestion` in a game), so snapshots, scoring, ranking, reconnection and realtime are the ones questions already used.

- **One table of facts:** `src/lib/games/builder/slides.ts` says for each type whether it is scored, answered or presented, and defines its `content` with defaults. Shared with the app. `src/lib/validation/slides.ts` checks `content` strictly before it is stored.
- **Migration:** `20261222120000_quizora_slides` (additive; applied to production 2026-12-21). New enum values, `content`/`description` on slides, `imagePath`/`description` on options, `correctPosition` and selection `position` for puzzles, `slideState` on sessions, nullable `QuizAnswer.isCorrect` for votes. No new tables, RLS unchanged.
- **Flow** (`state-machine.ts`, `slide-state.ts`): title, image and video use the new `PRESENTING` state. Polls are closed and revealed by the host only, and never touch scores. The final leaderboard is always last and is revealed place by place; places not shown yet never leave the server. New host actions: `CLOSE`, `PREVIOUS` (presentation slides only) and `hostSlideAction` (video, caption, countdown, podium).
- **Rules decided here:** puzzles are all or nothing, with 2 to 6 items; polls are anonymous unless the author changes it, and then only the host sees names; ties keep the existing ranking; "Question 3 of 10" and the leaderboard frequency count scored slides; shuffling only mixes neighbouring questions.
- **Video:** a link is reduced to a provider and an id, and we build the embed address. Uploads (MP4/WebM, 50 MB) go straight to Storage through a one-time address, then `confirmQuizVideo` checks size and signature and deletes a bad file. Players follow the host's position on the server clock: together, not frame-exact.
- **Older apps:** the app sends `X-Famora-Slides`. Without it, hosting, joining or editing a quiz with new slide types answers `UPDATE_APP` instead of opening a screen it can't draw.
- **Map pin (2026-12-25):** players tap a picture. `content` holds the right spot, a radius (a share of the picture's width) and the picture's shape; answers store `pinX`/`pinY`. Inside the circle is correct: full points in its middle quarter, falling to half at the edge, then the usual speed bonus. The right spot leaves the server only at the reveal, on the host's screen too. Migration `20270101090000_quizora_map_pin` (additive, RLS unchanged; **not yet applied to production**). The app now sends `X-Famora-Slides: 2`; level 1 apps are told to update for quizzes with a map pin.
- **Screens:** web `components/games/live/slides/*` (host, player and the editor's preview share them); Android `mobile/src/games/{slides,puzzle,video,builder-slides}.tsx`. Android plays video in `react-native-webview`, on a page we write ourselves.
- **Deviations:** Quizora keeps its coral/teal/amber/navy palette (decided with the user) instead of the prompt's purple and blue. The podium's ledges are an original drawing.
- **Limits:** uploaded videos aren't converted; some YouTube/Vimeo videos refuse embedding and show the fallback; unused uploads are deleted after 30 days, when someone in the family next uploads quiz media (`src/lib/storage/quiz-media.ts`).

---

## Naming (decided 2026-12-18)

- Navigation entry, page titles and breadcrumbs: **Playroom**.
- Product wordmark shown inside Playroom (hero, lobby, host screen, results, Android screens): **Quizora**, drawn as an original SVG/CSS wordmark (no copied logo art).
- "Famora Play" stays the internal/engineering name (docs, code module `games`, feature key `games`).

## Deviations from the mockups (intentional)

- **Join code:** the spec requires 6 alphanumeric characters (`7KQ9MP`), not the 6-digit `827 461` in two of the mockups.
- **Avatars:** the cartoon animal portraits become original flat-vector characters players build themselves (no emoji, no third-party art). Players without a character (older games, or characters turned off) keep the SVG badge or their member photo.
- **"Join at …":** shows the real deployment origin (`/games/join?code=…`), never `app.quizora.com`.
- **Leaderboard and winner styling** stay original: the final leaderboard slide has its own three-ledge drawing, and answer symbols are letters (A–F) rather than shape icons.
